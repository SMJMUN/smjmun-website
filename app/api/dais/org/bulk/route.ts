import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { invalidateAccessCache } from "@/lib/live-command/access";
import { badRequest, parseBody, route } from "@/lib/live-command/http";
import { ensureChamberConferenceForEvent } from "@/lib/dais/chamber-conferences";
import { findCommittee } from "@/lib/dais/countries";
import { newRoomState } from "@/lib/dais/defaults";
import { apply, EngineError, uid } from "@/lib/dais/engine";
import { newChairPassword, newRoomCode, requireOrganizer } from "@/lib/dais/server";
import type { RoomState } from "@/lib/dais/types";

export const dynamic = "force-dynamic";

const seat = z.object({
  name: z.string().trim().min(1).max(80),
  person: z.string().trim().max(80).optional(),
  school: z.string().trim().max(120).optional(),
  observer: z.boolean().optional(),
});
const committee = z.object({
  short: z.string().trim().min(1).max(60),
  topic: z.string().trim().max(200).default(""),
  // plain names (allotment sheets, older clients) or { name, role } from the setup form
  chairs: z
    .array(z.union([z.string().trim().min(1).max(60), z.object({ name: z.string().trim().min(1).max(60), role: z.string().trim().max(40).optional() })]))
    .max(12)
    .default([]),
  seats: z.array(seat).max(400).default([]),
});
const schema = z.object({
  event: z.string().trim().max(80).default(""),
  committees: z.array(committee).min(1).max(40),
});

/**
 * Organizer setup in one go: create every committee of a conference with its
 * agenda, Executive Board and allotted delegates (country + student + school),
 * usually from an allotment spreadsheet. Returns each room's codes.
 */
export const POST = route(async (request) => {
  const a = await requireOrganizer();
  const body = await parseBody(request, schema);
  const sys = { kind: "system" as const };
  const created: { short: string; code: string; chairPassword: string; seats: number }[] = [];
  const roomIds: string[] = [];
  for (const c of body.committees) {
    let state: RoomState = newRoomState();
    const preset = findCommittee(c.short);
    const now = Date.now();
    try {
      state = apply(state, { type: "committee.set", short: preset?.short ?? c.short, full: preset?.full ?? "", icon: preset?.icon ?? "un", topic: c.topic }, { now, actor: sys });
      state = apply(state, { type: "chairs.set", chairs: c.chairs.map((x) => (typeof x === "string" ? { id: uid("c"), name: x } : { id: uid("c"), name: x.name, role: x.role })) }, { now, actor: sys });
      state = apply(state, { type: "seats.add", seats: c.seats.map((x) => ({ id: uid("s"), ...x })) }, { now, actor: sys });
      if (body.event) state = apply(state, { type: "event.set", event: body.event }, { now, actor: sys });
    } catch (e) {
      if (e instanceof EngineError) throw badRequest(`${c.short}: ${e.message}`);
      throw e;
    }
    let done = false;
    for (let attempt = 0; attempt < 5 && !done; attempt++) {
      try {
        const room = await db.daisRoom.create({
          data: {
            code: newRoomCode(),
            chairPassword: newChairPassword(),
            ownerEmail: a.user.email,
            title: [state.committee.short, state.committee.topic].filter(Boolean).join(" · ").slice(0, 200),
            state: state as unknown as Prisma.InputJsonValue,
          },
          select: { id: true, code: true, chairPassword: true },
        });
        roomIds.push(room.id);
        created.push({ short: state.committee.short, code: room.code, chairPassword: room.chairPassword, seats: state.seats.length });
        done = true;
      } catch (e) {
        if ((e as { code?: string }).code !== "P2002") throw e;
      }
    }
    if (!done) throw new Error("Could not allocate a session code.");
  }
  let conferenceId: string | null = null;
  if (body.event.trim()) {
    const conf = await ensureChamberConferenceForEvent({
      event: body.event.trim(),
      ownerEmail: a.user.email,
      roomIds,
    });
    conferenceId = conf?.id ?? null;
    invalidateAccessCache();
  }
  return { created, conferenceId };
});
