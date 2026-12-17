import "server-only";
import { randomBytes } from "crypto";
import { db } from "@/lib/db";
import { P5, findCommittee, findCountry } from "./countries";
import { migrate } from "./defaults";
import { roomsWhere, type organizerAccess } from "./server";
import type { RoomState } from "./types";

type Access = NonNullable<Awaited<ReturnType<typeof organizerAccess>>>;

export const CHAMBER_EVENT_PREFIX = "chamber-event:";

export function encodeChamberEventId(eventTitle: string): string {
  return `${CHAMBER_EVENT_PREFIX}${encodeURIComponent(eventTitle.trim())}`;
}

export function decodeChamberEventId(id: string): string | null {
  if (!id.startsWith(CHAMBER_EVENT_PREFIX)) return null;
  try {
    const raw = decodeURIComponent(id.slice(CHAMBER_EVENT_PREFIX.length)).trim();
    return raw || null;
  } catch {
    return null;
  }
}

export interface StandaloneChamberEvent {
  eventTitle: string;
  committeeCount: number;
  createdAt: Date;
}

/**
 * Find standalone Chamber events (rooms created via Set up that have an event
 * name in state.event, not yet linked to an LcConference workspace).
 */
export async function listStandaloneChamberEvents(a: Access): Promise<StandaloneChamberEvent[]> {
  const rows = await db.daisRoom.findMany({
    where: { AND: [roomsWhere(a), { conferenceId: null }] },
    orderBy: { createdAt: "desc" },
    select: { id: true, createdAt: true, state: true },
  });
  const byKey = new Map<string, StandaloneChamberEvent>();
  for (const r of rows) {
    const s = r.state as unknown as Partial<RoomState> | null;
    const ev = (s?.event ?? "").trim();
    if (!ev) continue;
    const k = ev.toLowerCase();
    const hit = byKey.get(k);
    if (hit) {
      hit.committeeCount++;
      if (r.createdAt > hit.createdAt) hit.createdAt = r.createdAt;
    } else {
      byKey.set(k, { eventTitle: ev, committeeCount: 1, createdAt: r.createdAt });
    }
  }
  return [...byKey.values()];
}

function splitPerson(name: string): { firstName: string; lastName: string } {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: "Delegate", lastName: "" };
  if (parts.length === 1) return { firstName: parts[0].slice(0, 80), lastName: "" };
  return { firstName: parts[0].slice(0, 80), lastName: parts.slice(1).join(" ").slice(0, 80) };
}

function syntheticSeatEmail(roomCode: string, idx: number): string {
  return `seat.${roomCode.toLowerCase()}.${idx + 1}@chamber.local`;
}

/**
 * Ensure an LcConference workspace exists for a Chamber Set up event, create
 * matching LcCommittee (+ allotted LcParticipant) rows for its rooms, grant
 * the creator ORGANIZER access, and link DaisRoom.conferenceId / lcCommitteeId.
 */
export async function ensureChamberConferenceForEvent(opts: {
  event: string;
  ownerEmail: string;
  access?: Access;
  roomIds?: string[];
}) {
  const title = opts.event.trim().slice(0, 120);
  if (!title) return null;
  const email = opts.ownerEmail.trim().toLowerCase();

  let conference = await db.lcConference.findFirst({
    where: { title: { equals: title, mode: "insensitive" } },
  });
  if (!conference) {
    conference = await db.lcConference.create({
      data: {
        sanityConferenceId: `chamber:${randomBytes(6).toString("hex")}`,
        title,
      },
    });
  }

  // Ensure the creator has ORGANIZER role on this workspace (harmless for admins, required for non-admins).
  const uniqueKey = `ORGANIZER:conference:${email}`;
  const existingRole = await db.lcStaffAssignment.findUnique({
    where: { conferenceId_uniqueKey: { conferenceId: conference.id, uniqueKey } },
    select: { id: true },
  });
  if (!existingRole) {
    await db.lcStaffAssignment.create({
      data: { conferenceId: conference.id, email, role: "ORGANIZER", uniqueKey, invitedBy: email },
    });
  }

  // Load matching rooms to link into this conference.
  const candidateRooms = opts.roomIds?.length
    ? await db.daisRoom.findMany({
        where: { id: { in: opts.roomIds } },
        select: { id: true, code: true, lcCommitteeId: true, state: true },
      })
    : await db.daisRoom.findMany({
        where: {
          ...(opts.access ? roomsWhere(opts.access) : { ownerEmail: { equals: email, mode: "insensitive" } }),
          conferenceId: null,
        },
        select: { id: true, code: true, lcCommitteeId: true, state: true },
      });

  const matching = candidateRooms.filter((r) => {
    const s = r.state as unknown as Partial<RoomState> | null;
    return (s?.event ?? "").trim().toLowerCase() === title.toLowerCase();
  });

  const existingCommittees = await db.lcCommittee.findMany({
    where: { conferenceId: conference.id },
  });
  const byName = new Map(existingCommittees.map((c) => [c.name.trim().toLowerCase(), c]));
  const byAbbr = new Map(
    existingCommittees
      .filter((c) => c.abbreviation?.trim())
      .map((c) => [c.abbreviation!.trim().toLowerCase(), c])
  );
  let sortOrder = existingCommittees.length;

  for (const r of matching) {
    const s = migrate(r.state as unknown as RoomState);
    const short = (s.committee.short || "Committee").trim().slice(0, 60);
    const preset = findCommittee(short);
    const fullName = (s.committee.full || preset?.full || short).trim().slice(0, 120);

    let lcComm =
      (r.lcCommitteeId ? existingCommittees.find((c) => c.id === r.lcCommitteeId) : undefined) ??
      byName.get(fullName.toLowerCase()) ??
      byAbbr.get(short.toLowerCase()) ??
      byName.get(short.toLowerCase());

    if (!lcComm) {
      const portfolios = [...new Set(s.seats.map((x) => x.name.trim()).filter(Boolean))].slice(0, 400);
      const vetoPortfolios =
        s.settings.voting.veto === "p5" || preset?.short === "UNSC"
          ? [...P5]
          : s.settings.voting.veto === "custom"
            ? s.seats.filter((x) => s.settings.voting.vetoCustom.includes(x.id)).map((x) => x.name)
            : [];
      const createdName = byName.has(fullName.toLowerCase()) ? `${fullName} (${r.code})` : fullName;
      lcComm = await db.lcCommittee.create({
        data: {
          conferenceId: conference.id,
          name: createdName.slice(0, 120),
          abbreviation: short.slice(0, 20),
          agenda: s.committee.topic?.slice(0, 2000) || null,
          capacity: Math.max(30, portfolios.length),
          portfolios,
          vetoPortfolios,
          defaultSpeakingTimeSec: s.gsl.sec || 90,
          substantiveAbstain: s.settings.voting.abstain,
          sortOrder: sortOrder++,
        },
      });
      byName.set(lcComm.name.trim().toLowerCase(), lcComm);
      if (lcComm.abbreviation) byAbbr.set(lcComm.abbreviation.trim().toLowerCase(), lcComm);
    }

    // Materialize allotted delegates (seats that carry a student name) into LcParticipant.
    for (let i = 0; i < s.seats.length; i++) {
      const seat = s.seats[i];
      if (!seat.person?.trim()) continue;
      const portfolio = (findCountry(seat.name)?.name ?? seat.name).trim().slice(0, 120);
      const portfolioKey = `${lcComm.id}::${portfolio.toLowerCase()}`;
      const existingSeat = await db.lcParticipant.findUnique({
        where: { portfolioKey },
        select: { id: true },
      });
      if (existingSeat) continue;
      const { firstName, lastName } = splitPerson(seat.person);
      try {
        await db.lcParticipant.create({
          data: {
            conferenceId: conference.id,
            category: seat.observer ? "PRESS" : "DELEGATE",
            eligibility: "ELIGIBLE",
            firstName,
            lastName,
            email: syntheticSeatEmail(r.code, i),
            institution: seat.school?.trim().slice(0, 200) || null,
            committeePreference: short,
            committeeId: lcComm.id,
            portfolio,
            portfolioKey,
            allocatedAt: new Date(),
            allocatedBy: email,
            approvalNote: "Created via Chamber Set up",
          },
        });
      } catch (e) {
        if ((e as { code?: string }).code !== "P2002") throw e;
      }
    }

    await db.daisRoom.update({
      where: { id: r.id },
      data: { conferenceId: conference.id, lcCommitteeId: lcComm.id },
    });
  }

  return conference;
}
