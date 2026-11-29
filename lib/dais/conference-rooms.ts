import "server-only";
import type { LcCommittee, LcParticipant, Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { committeeIconFor, findCommittee, findCountry } from "./countries";
import { newRoomState } from "./defaults";
import { uid } from "./engine";
import { applyActions, loadRoom, newChairPassword, newRoomCode } from "./server";
import type { RoomState } from "./types";

/**
 * Conference → Chamber rooms. One room per Live Command committee, filled from
 * the allotment: a seat per allotted country carrying the delegate's name and
 * school, the committee's chairs, agenda, speaking time and veto holders.
 *
 * Running it again on a committee that already has a room UPDATES that room:
 * newly allotted countries are added and names/schools refreshed. Seats are
 * never removed (a session may be running); seats no longer in the allotment
 * are reported so the organizer can decide.
 */

type Member = Pick<LcParticipant, "firstName" | "lastName" | "institution" | "portfolio" | "category">;
type CommitteeRow = LcCommittee & { participants: Member[]; staff: { name: string | null; email: string }[] };

export interface RoomOutcome {
  committeeId: string;
  short: string;
  code: string;
  chairPassword: string;
  created: boolean;
  seats: number;
  added: string[];
  updated: number;
  /** seats in the room that no delegate in the allotment holds */
  stale: string[];
  /** placed in the committee but with no country yet: no seat for them */
  noCountry: string[];
}

const key = (s: string) => (findCountry(s)?.name ?? s).trim().toLowerCase();
const person = (p: Member) => `${p.firstName} ${p.lastName}`.trim();

function wantedSeats(c: CommitteeRow) {
  const allotted = c.participants.filter((p) => p.portfolio);
  const seats = allotted.map((p) => ({
    name: findCountry(p.portfolio!)?.name ?? p.portfolio!,
    person: person(p).slice(0, 80) || undefined,
    school: p.institution?.slice(0, 120) || undefined,
    observer: p.category === "PRESS",
  }));
  // Nobody placed in the committee at all: start from its country list.
  if (!c.participants.length) for (const n of c.portfolios) seats.push({ name: findCountry(n)?.name ?? n, person: undefined, school: undefined, observer: false });
  return seats;
}

export async function loadConferenceCommittees(conferenceId: string, committeeIds?: string[]) {
  return db.lcCommittee.findMany({
    where: { conferenceId, ...(committeeIds?.length ? { id: { in: committeeIds } } : {}) },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    include: {
      participants: { where: { eligibility: { not: "EXCLUDED" } }, select: { firstName: true, lastName: true, institution: true, portfolio: true, category: true } },
      staff: { where: { role: "CHAIRPERSON" }, select: { name: true, email: true } },
    },
  });
}

function buildState(c: CommitteeRow, event: string): RoomState {
  const state = newRoomState();
  const short = c.abbreviation || c.name;
  const preset = findCommittee(short) ?? findCommittee(c.name);
  state.committee = { short: short.slice(0, 60), full: (c.abbreviation ? c.name : preset?.full ?? "").slice(0, 120), icon: committeeIconFor(preset?.icon ?? "un", short), topic: (c.agenda ?? "").slice(0, 200) };
  state.event = event.slice(0, 80);
  for (const x of wantedSeats(c).slice(0, 400)) {
    const seat: RoomState["seats"][number] = { id: uid("s"), name: x.name.slice(0, 80), iso: findCountry(x.name)?.iso ?? null, observer: x.observer };
    if (x.person) seat.person = x.person;
    if (x.school) seat.school = x.school;
    state.seats.push(seat);
  }
  state.chairs = c.staff.slice(0, 12).map((s) => ({ id: uid("c"), name: (s.name || s.email.split("@")[0]).slice(0, 60) }));
  state.gsl.sec = Math.min(600, Math.max(15, c.defaultSpeakingTimeSec || 90));
  state.settings.voting.abstain = c.substantiveAbstain;
  if (c.vetoPortfolios.length) {
    const v = new Set(c.vetoPortfolios.map(key));
    state.settings.voting.veto = "custom";
    state.settings.voting.vetoCustom = state.seats.filter((s) => v.has(key(s.name))).map((s) => s.id);
  } else if (preset?.short === "UNSC") state.settings.voting.veto = "p5";
  return state;
}

export async function createOrUpdateRooms(opts: { conferenceId: string; committeeIds?: string[]; owner: string; create: boolean; update: boolean }) {
  const conference = await db.lcConference.findUniqueOrThrow({ where: { id: opts.conferenceId }, select: { title: true } });
  const committees = await loadConferenceCommittees(opts.conferenceId, opts.committeeIds);
  const existing = await db.daisRoom.findMany({
    where: { lcCommitteeId: { in: committees.map((c) => c.id) } },
    orderBy: { createdAt: "desc" },
    select: { code: true, chairPassword: true, lcCommitteeId: true },
  });
  const roomOf = new Map<string, { code: string; chairPassword: string }>();
  for (const r of existing) if (r.lcCommitteeId && !roomOf.has(r.lcCommitteeId)) roomOf.set(r.lcCommitteeId, r);

  const out: RoomOutcome[] = [];
  for (const c of committees) {
    const short = c.abbreviation || c.name;
    const noCountry = c.participants.filter((p) => !p.portfolio && p.category !== "PRESS").map(person);
    const have = roomOf.get(c.id);

    if (!have) {
      if (!opts.create) continue;
      const state = buildState(c, conference.title);
      let made: { code: string; chairPassword: string } | null = null;
      for (let attempt = 0; attempt < 5 && !made; attempt++) {
        try {
          made = await db.daisRoom.create({
            data: {
              code: newRoomCode(),
              chairPassword: newChairPassword(),
              ownerEmail: opts.owner,
              conferenceId: opts.conferenceId,
              lcCommitteeId: c.id,
              title: [state.committee.short, state.committee.topic].filter(Boolean).join(" · ").slice(0, 200),
              state: state as unknown as Prisma.InputJsonValue,
            },
            select: { code: true, chairPassword: true },
          });
        } catch (e) {
          if ((e as { code?: string }).code !== "P2002") throw e;
        }
      }
      if (!made) throw new Error("Could not allocate a session code.");
      out.push({ committeeId: c.id, short, ...made, created: true, seats: state.seats.length, added: state.seats.map((s) => s.name), updated: 0, stale: [], noCountry });
      continue;
    }

    if (!opts.update) {
      out.push({ committeeId: c.id, short, ...have, created: false, seats: 0, added: [], updated: 0, stale: [], noCountry });
      continue;
    }
    const room = await loadRoom(have.code);
    const s = room.state;
    const want = wantedSeats(c);
    const bySeat = new Map(s.seats.map((x) => [key(x.name), x]));
    const actions: { type: string; [k: string]: unknown }[] = [];
    const add = want.filter((w) => !bySeat.has(key(w.name)));
    if (add.length) actions.push({ type: "seats.add", seats: add.map((w) => ({ id: uid("s"), ...w })) });
    let updated = 0;
    for (const w of want) {
      const seat = bySeat.get(key(w.name));
      if (!seat || !w.person) continue;
      if ((seat.person ?? "") !== w.person || (seat.school ?? "") !== (w.school ?? "")) {
        actions.push({ type: "seat.person", id: seat.id, person: w.person, school: w.school ?? "" });
        updated++;
      }
    }
    const allotted = new Set(c.participants.filter((p) => p.portfolio).map((p) => key(p.portfolio!)));
    const stale = allotted.size ? s.seats.filter((x) => !allotted.has(key(x.name))).map((x) => x.name) : [];
    let seats = s.seats.length;
    if (actions.length) {
      const res = await applyActions(have.code, null, actions as never, { system: true });
      if (res.error) throw new Error(`${short}: ${res.error.message}`);
      seats = res.state.seats.length;
    }
    // keep the link to the conference even for rooms imported one by one earlier
    await db.daisRoom.updateMany({ where: { code: have.code, conferenceId: null }, data: { conferenceId: opts.conferenceId } });
    out.push({ committeeId: c.id, short, ...have, created: false, seats, added: add.map((a) => a.name), updated, stale, noCountry });
  }
  return out;
}

/** Rooms already made for a conference's committees (newest per committee). */
export async function conferenceRooms(conferenceId: string) {
  const committees = await db.lcCommittee.findMany({ where: { conferenceId }, select: { id: true } });
  const rooms = await db.daisRoom.findMany({
    where: { lcCommitteeId: { in: committees.map((c) => c.id) } },
    orderBy: { createdAt: "desc" },
    select: { code: true, chairPassword: true, lcCommitteeId: true, phase: true, updatedAt: true },
  });
  const seen = new Set<string>();
  const ids = rooms.map((r) => r.code);
  const extra = ids.length
    ? await db.$queryRaw<{ code: string; seats: number; named: number }[]>`
        SELECT code, COALESCE(jsonb_array_length(state->'seats'), 0)::int AS seats,
               (SELECT count(*) FROM jsonb_array_elements(state->'seats') e WHERE e ? 'person')::int AS named
          FROM "DaisRoom" WHERE code = ANY(${ids})`
    : [];
  const by = new Map(extra.map((x) => [x.code, x]));
  return rooms
    .filter((r) => r.lcCommitteeId && !seen.has(r.lcCommitteeId) && seen.add(r.lcCommitteeId))
    .map((r) => ({ committeeId: r.lcCommitteeId!, code: r.code, chairPassword: r.chairPassword, phase: r.phase, seats: by.get(r.code)?.seats ?? 0, named: by.get(r.code)?.named ?? 0 }));
}
