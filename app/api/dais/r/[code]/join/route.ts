import { timingSafeEqual } from "crypto";
import { z } from "zod";
import { db } from "@/lib/db";
import { badRequest, forbidden, LcError, parseBody, route } from "@/lib/live-command/http";
import { uid } from "@/lib/dais/engine";
import { emergencyOn } from "@/lib/dais/derive";
import { applyActions, canBroadcast, loadRoom, organizerAccess, signToken } from "@/lib/dais/server";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ code: string }> };

const schema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("organizer") }),
  z.object({
    kind: z.literal("chair"),
    password: z.string().max(20),
    chairId: z.string().max(40).optional(),
    chairName: z.string().trim().max(60).optional(),
    mode: z.enum(["moderator", "commenter"]),
  }),
  z.object({ kind: z.literal("delegate"), seat: z.string().max(40), name: z.string().trim().max(80).optional() }),
  z.object({ kind: z.literal("advisor"), name: z.string().trim().min(1, "Enter your name").max(80) }),
]);

// Simple per-instance throttle on chair-code guesses.
const attempts = new Map<string, { n: number; at: number }>();

function samePassword(a: string, b: string) {
  const x = Buffer.from(a.padEnd(20));
  const y = Buffer.from(b.padEnd(20));
  return x.length === y.length && timingSafeEqual(x, y) && a.length === b.length;
}

export const POST = route<Ctx>(async (request, ctx) => {
  const { code } = await ctx.params;
  const body = await parseBody(request, schema);
  const room = await loadRoom(code);
  const s = room.state;

  if (body.kind === "organizer") {
    const a = await organizerAccess();
    // the room's creator, admins, the conference's organizers and the committee's Committee Head
    if (!a || !canBroadcast(a, room)) throw forbidden("Only this conference's organizers and Committee Heads can open it from here.");
    const m = await db.daisMember.create({ data: { roomId: room.id, kind: "chair", name: "Organizer", chairId: "org" }, select: { id: true } });
    const token = signToken({ r: room.id, m: m.id, k: "chair", c: "org", o: 1 });
    return { token, kind: "chair", name: "Organizer", organizer: true };
  }

  if (body.kind === "chair") {
    const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
    const key = `${room.id}:${ip}`;
    const t = attempts.get(key);
    if (t && Date.now() - t.at < 10 * 60_000 && t.n >= 8) throw new LcError(429, "Too many wrong chair codes. Wait a few minutes.", "RATE_LIMIT");
    if (!samePassword(body.password.trim(), room.chairPassword)) {
      attempts.set(key, { n: (t && Date.now() - t.at < 10 * 60_000 ? t.n : 0) + 1, at: Date.now() });
      throw forbidden("That chair code is not right. Ask the chair who set up the committee — it's in Settings → Access.");
    }
    attempts.delete(key);
    let chairId = body.chairId && s.chairs.some((c) => c.id === body.chairId) ? body.chairId : null;
    let chairName = chairId ? s.chairs.find((c) => c.id === chairId)!.name : body.chairName?.trim() ?? "";
    const actions: { type: string; [k: string]: unknown }[] = [];
    if (!chairId) {
      if (!chairName) throw badRequest("Choose which chair you are, or enter your name.");
      const existing = s.chairs.find((c) => c.name.toLowerCase() === chairName.toLowerCase());
      if (existing) {
        chairId = existing.id;
        chairName = existing.name;
      } else {
        chairId = uid("c");
        actions.push({ type: "chair.add", id: chairId, name: chairName });
      }
    }
    const m = await db.daisMember.create({ data: { roomId: room.id, kind: "chair", name: chairName, chairId }, select: { id: true } });
    actions.push({ type: "member.add", id: m.id, member: { kind: "chair", name: chairName, chair: chairId } });
    // "One moderator at a time": choosing Moderator takes the gavel.
    if (body.mode === "moderator" || !s.moderator) actions.push({ type: "gavel.take", chair: chairId });
    await applyActions(room.code, null, actions as never, { system: true });
    const token = signToken({ r: room.id, m: m.id, k: "chair", c: chairId });
    return { token, kind: "chair", name: chairName, chairId };
  }

  if (body.kind === "delegate") {
    if (s.phase === "ended") throw badRequest("This session has ended.");
    const seat = s.seats.find((x) => x.id === body.seat);
    if (!seat) throw badRequest("Choose your delegation.");
    const name = body.name || seat.name;
    const m = await db.daisMember.create({ data: { roomId: room.id, kind: "delegate", name, seatId: seat.id }, select: { id: true } });
    const res = await applyActions(room.code, null, [{ type: "member.add", id: m.id, member: { kind: "delegate", name, seat: seat.id } }], { system: true });
    const token = signToken({ r: room.id, m: m.id, k: "delegate", s: seat.id });
    return { token, kind: "delegate", name, seat: seat.id, waiting: res.state.members[m.id]?.status === "waiting" };
  }

  // Emergency Debate: no outside observers (only the Secretariat General)
  if (emergencyOn(s)) throw forbidden("An Emergency Debate is in progress. Observers cannot join until it ends.");
  const m = await db.daisMember.create({ data: { roomId: room.id, kind: "advisor", name: body.name }, select: { id: true } });
  await applyActions(room.code, null, [{ type: "member.add", id: m.id, member: { kind: "advisor", name: body.name } }], { system: true });
  const token = signToken({ r: room.id, m: m.id, k: "advisor" });
  return { token, kind: "advisor", name: body.name };
});
