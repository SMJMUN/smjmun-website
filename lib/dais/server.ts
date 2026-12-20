import "server-only";
import { createHash, createHmac, randomInt, timingSafeEqual } from "crypto";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { LcError, forbidden, notFound, unauthorized } from "@/lib/live-command/http";
import { apply, EngineError, type Action } from "./engine";
import { migrate, newAwards } from "./defaults";
import type { Actor, RoomState } from "./types";

// ─── Room tokens ──────────────────────────────────────────────────
// Stateless HMAC tokens so every poll/action needs no session lookup.
// Payload: room id, member id, kind, chair/seat id, organizer flag, expiry.

export interface TokenPayload {
  r: string;
  m: string;
  k: "chair" | "delegate" | "advisor";
  c?: string;
  s?: string;
  o?: 1;
  e: number;
}

const TOKEN_TTL_MS = 7 * 24 * 3600 * 1000;

function secret(): string {
  const s = process.env.DAIS_SECRET?.trim();
  if (s) return s;
  // Fallback: derive a stable server-only secret (never sent to clients).
  return createHash("sha256").update(`smj-dais:${process.env.DATABASE_URL ?? "dev"}`).digest("hex");
}

const b64 = (s: string | Buffer) => Buffer.from(s).toString("base64url");

export function signToken(p: Omit<TokenPayload, "e">): string {
  const body = b64(JSON.stringify({ ...p, e: Date.now() + TOKEN_TTL_MS }));
  const sig = createHmac("sha256", secret()).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function verifyToken(token: string | null | undefined, roomId: string): TokenPayload {
  if (!token) throw unauthorized();
  const [body, sig] = token.split(".");
  if (!body || !sig) throw unauthorized();
  const expect = createHmac("sha256", secret()).update(body).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expect);
  if (a.length !== b.length || !timingSafeEqual(a, b)) throw unauthorized();
  let p: TokenPayload;
  try {
    p = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    throw unauthorized();
  }
  if (p.r !== roomId || p.e < Date.now()) throw new LcError(401, "Your seat in this room has expired. Join again.", "EXPIRED");
  return p;
}

export function tokenFrom(request: Request): string | null {
  return request.headers.get("x-dais-token") ?? new URL(request.url).searchParams.get("t");
}

export function actorOf(p: TokenPayload): Actor {
  if (p.k === "chair") return { kind: "chair", member: p.m, chair: p.c ?? "org", organizer: p.o === 1 };
  if (p.k === "delegate") return { kind: "delegate", member: p.m, seat: p.s ?? "" };
  return { kind: "advisor", member: p.m };
}

/** A removed member's token stops working at once (status lives in the state). */
export function assertMemberActive(state: RoomState, p: TokenPayload) {
  if (p.o === 1) return;
  const m = state.members[p.m];
  if (!m || m.status === "out") throw new LcError(401, "You were removed from this room.", "REMOVED");
}

// ─── Codes ────────────────────────────────────────────────────────

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I

export function newRoomCode(): string {
  let c = "";
  for (let i = 0; i < 6; i++) c += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return c;
}
export const newChairPassword = () => String(randomInt(1000, 10000));
export const normCode = (c: string) => c.trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);

// ─── Room access ──────────────────────────────────────────────────

export interface RoomRow {
  id: string;
  code: string;
  chairPassword: string;
  ownerEmail: string;
  conferenceId: string | null;
  lcCommitteeId: string | null;
  version: number;
  state: RoomState;
  updatedAt: Date;
}

export async function loadRoom(code: string): Promise<RoomRow> {
  const row = await db.daisRoom.findUnique({
    where: { code: normCode(code) },
    select: { id: true, code: true, chairPassword: true, ownerEmail: true, conferenceId: true, lcCommitteeId: true, version: true, state: true, updatedAt: true },
  });
  if (!row) throw notFound("Session");
  return { ...row, state: migrate(row.state as unknown as RoomState) };
}

// Small per-instance cache of room id/version so frequent polls that find
// nothing new cost one tiny query instead of loading the whole document.
const verCache = new Map<string, { id: string; version: number; at: number }>();

export async function roomVersion(code: string): Promise<{ id: string; version: number }> {
  const c = normCode(code);
  const hit = verCache.get(c);
  if (hit && Date.now() - hit.at < 350) return hit;
  const row = await db.daisRoom.findUnique({ where: { code: c }, select: { id: true, version: true } });
  if (!row) throw notFound("Session");
  const v = { ...row, at: Date.now() };
  verCache.set(c, v);
  if (verCache.size > 2000) verCache.clear();
  return v;
}

/**
 * Apply actions with optimistic concurrency. Actions are intents ("next
 * speaker"), not diffs, so on a version conflict we simply re-apply them on
 * the latest state. Each attempt costs 2 round trips.
 */
export async function applyActions(code: string, token: string | null, actions: Action[], opts: { system?: boolean } = {}) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const room = await loadRoom(code);
    let actor: Actor;
    let p: TokenPayload | null = null;
    if (opts.system) actor = { kind: "system" };
    else {
      p = verifyToken(token, room.id);
      assertMemberActive(room.state, p);
      actor = actorOf(p);
    }
    const now = Date.now();
    let state = room.state;
    let error: { message: string; code: string } | null = null;
    let applied = 0;
    for (const a of actions) {
      try {
        // Honour the client's action time (when the chair clicked) within a sane
        // window: never in the future, at most 15 s in the past.
        const at = typeof a.t === "number" && Number.isFinite(a.t) ? Math.min(now, Math.max(now - 15_000, Math.round(a.t))) : now;
        state = apply(state, a, { now: at, actor });
        applied++;
      } catch (e) {
        if (e instanceof EngineError) {
          error = { message: e.message, code: e.code };
          break;
        }
        throw e;
      }
    }
    if (applied === 0) return { state: room.state, version: room.version, now, error, actor, payload: p, room };
    const res = await db.daisRoom.updateMany({
      where: { id: room.id, version: room.version },
      data: {
        state: state as unknown as Prisma.InputJsonValue,
        version: { increment: 1 },
        phase: state.phase,
        title: [state.committee.short, state.committee.topic].filter(Boolean).join(" · ").slice(0, 200),
      },
    });
    if (res.count === 1) {
      verCache.set(room.code, { id: room.id, version: room.version + 1, at: Date.now() });
      return { state, version: room.version + 1, now, error, actor, payload: p, room };
    }
  }
  throw new LcError(409, "The room is very busy — please try again.", "BUSY");
}

// ─── Per-role view ────────────────────────────────────────────────

/** Delegates and advisors never receive chair notes, score adjustments or secret ballots. */
export function viewFor(state: RoomState, p: TokenPayload): RoomState {
  if (p.k === "chair") return state;
  // Awards and amendment remarks are the chairs' private assessment.
  const s: RoomState = {
    ...state,
    notes: {},
    adj: [],
    awards: { ...newAwards(), status: state.awards.status === "approved" ? "approved" : "draft" },
    amends: state.amends.map((x) => ({ ...x, remark: "" })),
  };
  if (s.vote && !s.vote.revealed) {
    const own = p.s && s.vote.ballots[p.s];
    s.vote = { ...s.vote, ballots: own ? { [p.s!]: own } : {}, vetoes: [] };
    // keep how many have voted visible
    (s.vote as unknown as { castCount: number }).castCount = Object.keys(state.vote!.ballots).length;
  }
  return s;
}

// ─── Presence ─────────────────────────────────────────────────────

export async function touchPresence(memberId: string) {
  try {
    await db.$executeRaw`UPDATE "DaisMember" SET "lastSeenAt" = now() WHERE id = ${memberId} AND "lastSeenAt" < now() - interval '15 seconds'`;
  } catch {
    /* presence is best-effort */
  }
}

export async function presence(roomId: string) {
  const rows = await db.daisMember.findMany({
    where: { roomId },
    select: { id: true, kind: true, name: true, seatId: true, chairId: true, lastSeenAt: true },
  });
  const cutoff = Date.now() - 45_000;
  return rows.map((r) => ({ ...r, online: r.lastSeenAt.getTime() > cutoff, lastSeenAt: r.lastSeenAt.getTime() }));
}

// ─── Organizer access (SMJMUN Live Command accounts) ──────────────────

export async function organizerAccess() {
  const { currentAccess } = await import("@/lib/live-command/access");
  const a = await currentAccess();
  if (!a) return null;
  const can = a.isAdmin || a.organizerOf.size > 0 || a.headOf.size > 0 || a.chairOf.size > 0;
  return can ? a : null;
}

export async function requireOrganizer() {
  const a = await organizerAccess();
  if (!a) {
    const { currentAccess } = await import("@/lib/live-command/access");
    if (!(await currentAccess())) throw unauthorized();
    throw forbidden("Only the SMJMUN Secretariat, committee heads and chairs can set up committees.");
  }
  return a;
}

export function canManageRoom(a: { isAdmin: boolean; user: { email: string } }, ownerEmail: string) {
  return a.isAdmin || a.user.email.toLowerCase() === ownerEmail.toLowerCase();
}

// ─── Which rooms an SMJMUN Live Command account can oversee ──────────
// Admins: every room. Conference organizers: rooms of their conferences.
// Committee heads / chairs: rooms imported from their committees. Anyone: rooms they created.

type Access = NonNullable<Awaited<ReturnType<typeof organizerAccess>>>;

export function roomsWhere(a: Access): Prisma.DaisRoomWhereInput {
  if (a.isAdmin) return {};
  const committees = [...a.headOf, ...a.chairOf];
  return {
    OR: [
      { ownerEmail: { equals: a.user.email, mode: "insensitive" } },
      ...(a.organizerOf.size ? [{ conferenceId: { in: [...a.organizerOf] } }] : []),
      ...(committees.length ? [{ lcCommitteeId: { in: committees } }] : []),
    ],
  };
}

export function canSeeRoom(a: Access, r: { ownerEmail: string; conferenceId: string | null; lcCommitteeId: string | null }) {
  return (
    a.isAdmin ||
    a.user.email.toLowerCase() === r.ownerEmail.toLowerCase() ||
    (!!r.conferenceId && a.organizerOf.has(r.conferenceId)) ||
    (!!r.lcCommitteeId && (a.headOf.has(r.lcCommitteeId) || a.chairOf.has(r.lcCommitteeId)))
  );
}

/** Approving awards is the organizer's (founder's) call, not the committee's. */
export function canApproveAwards(a: Access, r: { conferenceId: string | null }) {
  return a.isAdmin || (!!r.conferenceId && a.organizerOf.has(r.conferenceId));
}

/** Reading every chat, direct messages included, is for the Secretariat General, never the committee's own chairs. */
export function canReadChats(a: Access, r: { conferenceId: string | null }) {
  return a.isAdmin || (!!r.conferenceId && a.organizerOf.has(r.conferenceId));
}

/** Broadcasts come from organizers and Committee Heads. */
export function canBroadcast(a: Access, r: { ownerEmail: string; conferenceId: string | null; lcCommitteeId: string | null }) {
  return (
    a.isAdmin ||
    a.user.email.toLowerCase() === r.ownerEmail.toLowerCase() ||
    (!!r.conferenceId && a.organizerOf.has(r.conferenceId)) ||
    (!!r.lcCommitteeId && a.headOf.has(r.lcCommitteeId))
  );
}
