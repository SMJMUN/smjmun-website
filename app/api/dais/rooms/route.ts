import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { forbidden, notFound, parseBody, route } from "@/lib/live-command/http";
import { committeeIconFor, findCommittee, findCountry } from "@/lib/dais/countries";
import { newRoomState } from "@/lib/dais/defaults";
import { uid } from "@/lib/dais/engine";
import { newChairPassword, newRoomCode, requireOrganizer, roomsWhere, signToken } from "@/lib/dais/server";

export const dynamic = "force-dynamic";

/** Rooms the signed-in organizer can manage. */
export const GET = route(async () => {
  const a = await requireOrganizer();
  const rooms = await db.daisRoom.findMany({
    where: roomsWhere(a),
    orderBy: { updatedAt: "desc" },
    take: 200,
    select: { id: true, code: true, chairPassword: true, title: true, phase: true, ownerEmail: true, lcCommitteeId: true, createdAt: true, updatedAt: true },
  });
  // light extras straight from the JSON document (no need to ship whole states)
  const ids = rooms.map((r) => r.id);
  const extra = ids.length
    ? await db.$queryRaw<{ id: string; seats: number; event: string | null; short: string | null; topic: string | null; icon: string | null; chairs: number; mic: string | null }[]>`
        SELECT id, COALESCE(jsonb_array_length(state->'seats'), 0)::int AS seats, state->>'event' AS event,
               state->'committee'->>'short' AS short, state->'committee'->>'topic' AS topic, state->'committee'->>'icon' AS icon,
               COALESCE(jsonb_array_length(state->'chairs'), 0)::int AS chairs, state->'mic'->>'on' AS mic
        FROM "DaisRoom" WHERE id = ANY(${ids})`
    : [];
  const by = new Map(extra.map((x) => [x.id, x]));
  return {
    rooms: rooms.map((r) => {
      const x = by.get(r.id);
      return { ...r, seats: x?.seats ?? 0, event: x?.event ?? "", short: x?.short ?? "", topic: x?.topic ?? "", icon: committeeIconFor(x?.icon, x?.short), chairs: x?.chairs ?? 0, mic: x?.mic === "true", canManage: a.isAdmin || r.ownerEmail.toLowerCase() === a.user.email.toLowerCase() };
    }),
    email: a.user.email,
    name: a.user.name ?? "",
    isAdmin: a.isAdmin,
  };
});

const createSchema = z.object({ lcCommitteeId: z.string().max(64).optional() });

/** Create a committee room (optionally pre-filled from an SMJ Live Command committee). */
export const POST = route(async (request) => {
  const a = await requireOrganizer();
  const body = await parseBody(request, createSchema);
  const state = newRoomState();
  let conferenceId: string | null = null;

  if (body.lcCommitteeId) {
    const c = await db.lcCommittee.findUnique({
      where: { id: body.lcCommitteeId },
      select: {
        id: true, name: true, abbreviation: true, agenda: true, conferenceId: true, portfolios: true, vetoPortfolios: true,
        defaultSpeakingTimeSec: true, substantiveAbstain: true,
        participants: { where: { portfolio: { not: null }, eligibility: { not: "EXCLUDED" } }, select: { portfolio: true, category: true } },
        staff: { where: { role: "CHAIRPERSON" }, select: { name: true, email: true } },
      },
    });
    if (!c) throw notFound("Committee");
    const allowed = a.isAdmin || a.organizerOf.has(c.conferenceId) || a.headOf.has(c.id) || a.chairOf.has(c.id);
    if (!allowed) throw forbidden("You don't have access to that committee.");
    conferenceId = c.conferenceId;
    const preset = findCommittee(c.abbreviation ?? "") ?? findCommittee(c.name);
    state.committee = {
      short: c.abbreviation || preset?.short || c.name,
      full: preset?.full ?? c.name,
      icon: preset?.icon ?? "un",
      topic: c.agenda ?? "",
    };
    // Allocated portfolios first; fall back to the committee's permitted list.
    const names = [...new Set(c.participants.map((p) => p.portfolio!).filter(Boolean))];
    const list = names.length ? names : c.portfolios;
    const observers = new Set(c.participants.filter((p) => p.category !== "DELEGATE").map((p) => p.portfolio));
    for (const n of list.slice(0, 400)) {
      const k = findCountry(n);
      state.seats.push({ id: uid("s"), name: k?.name ?? n, iso: k?.iso ?? null, observer: observers.has(n) && !c.participants.some((p) => p.portfolio === n && p.category === "DELEGATE") });
    }
    state.chairs = c.staff.slice(0, 12).map((s) => ({ id: uid("c"), name: s.name || s.email.split("@")[0] }));
    state.gsl.sec = Math.min(600, Math.max(15, c.defaultSpeakingTimeSec || 90));
    state.settings.voting.abstain = c.substantiveAbstain;
    if (c.vetoPortfolios.length) {
      const set = new Set(c.vetoPortfolios.map((n) => findCountry(n)?.name ?? n));
      state.settings.voting.veto = "custom";
      state.settings.voting.vetoCustom = state.seats.filter((x) => set.has(x.name)).map((x) => x.id);
    } else if (preset?.short === "UNSC") state.settings.voting.veto = "p5";
  }

  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const room = await db.daisRoom.create({
        data: {
          code: newRoomCode(),
          chairPassword: newChairPassword(),
          ownerEmail: a.user.email,
          conferenceId,
          lcCommitteeId: body.lcCommitteeId ?? null,
          title: state.committee.short,
          state: state as unknown as Prisma.InputJsonValue,
        },
        select: { id: true, code: true },
      });
      const member = await db.daisMember.create({ data: { roomId: room.id, kind: "chair", name: "Organizer", chairId: "org" }, select: { id: true } });
      const token = signToken({ r: room.id, m: member.id, k: "chair", c: "org", o: 1 });
      return { code: room.code, token };
    } catch (e) {
      if ((e as { code?: string }).code === "P2002") continue; // code collision, retry
      throw e;
    }
  }
  throw new Error("Could not allocate a session code.");
});
