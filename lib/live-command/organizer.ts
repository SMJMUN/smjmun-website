import type { LcCommittee, LcParticipant, Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { logActivity } from "./activity";
import { normalizeEmail } from "./auth";
import { badRequest, conflict, isUniqueViolation, notFound } from "./http";
import { findCountry } from "@/lib/dais/countries";

type Tx = Prisma.TransactionClient;

export const fullName = (p: { firstName: string; lastName: string }) =>
  `${p.firstName} ${p.lastName}`.trim();

export function portfolioKeyFor(committee: Pick<LcCommittee, "id" | "uniquePortfolios">, portfolio: string | null | undefined) {
  if (!portfolio || !committee.uniquePortfolios) return null;
  return `${committee.id}::${portfolio.trim().toLowerCase()}`;
}

const normalizePref = (s: string) =>
  s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Match a free-text committee preference to a committee. */
export function matchPreference(pref: string | null | undefined, committees: LcCommittee[]) {
  if (!pref) return null;
  const p = normalizePref(pref);
  if (!p) return null;
  let best: LcCommittee | null = null;
  for (const c of committees) {
    const n = normalizePref(c.name);
    const a = c.abbreviation ? normalizePref(c.abbreviation) : null;
    if (n === p || a === p) return c;
    if (!best) {
      const words = p.split(" ");
      if (
        (n && (n.includes(p) || p.includes(n))) ||
        (a && a.length >= 2 && words.includes(a))
      ) {
        best = c;
      }
    }
  }
  return best;
}


/** Remove queued / requested speaker entries when a delegate leaves a committee. */
async function clearOpenQueueEntries(tx: Tx, participantId: string, committeeId: string) {
  await tx.lcSpeakerEntry.updateMany({
    where: { participantId, committeeId, status: { in: ["QUEUED", "REQUESTED"] } },
    data: { status: "REMOVED" },
  });
}

/** Lock committee row(s) and bump their live version in ONE statement. */
async function lockAndBump(tx: Tx, conferenceId: string, committeeIds: string[]) {
  if (!committeeIds.length) return [] as { id: string; name: string; capacity: number }[];
  return tx.$queryRaw<{ id: string; name: string; capacity: number }[]>`
    UPDATE "LcCommittee" SET "liveVersion" = "liveVersion" + 1, "updatedAt" = now()
     WHERE id = ANY(${committeeIds}::text[]) AND "conferenceId" = ${conferenceId}
     RETURNING id, name, capacity`;
}

/** Seats used per committee + whether any of `emails` is staff of it: one round trip. */
async function seatState(tx: Tx, committeeIds: string[], emails: string[] = []) {
  const rows = await tx.$queryRaw<{ id: string; used: number; clash: string | null }[]>`
    SELECT c.id,
           (SELECT count(*) FROM "LcParticipant" p WHERE p."committeeId" = c.id)::int AS used,
           (SELECT s.email FROM "LcStaffAssignment" s
             WHERE s."committeeId" = c.id AND s.email = ANY(${emails}::text[]) LIMIT 1) AS clash
      FROM unnest(${committeeIds}::text[]) AS c(id)`;
  return new Map(rows.map((r) => [r.id, r]));
}

/**
 * Assign (or unassign with committeeId = null) participants to a committee.
 * Enforces eligibility and capacity under a row lock, using a constant,
 * small number of statements (each statement is a network round trip).
 */
export async function allocateToCommittee(input: {
  conferenceId: string;
  participantIds: string[];
  committeeId: string | null;
  actor: string;
}) {
  const { conferenceId, participantIds, committeeId, actor } = input;
  if (!participantIds.length) throw badRequest("Select at least one participant.");

  return db.$transaction(async (tx) => {
    let committee: { id: string; name: string; capacity: number } | null = null;
    if (committeeId) {
      [committee] = await lockAndBump(tx, conferenceId, [committeeId]);
      if (!committee) throw notFound("Committee");
    }
    const participants = await tx.lcParticipant.findMany({
      where: { id: { in: participantIds }, conferenceId },
    });
    if (participants.length !== new Set(participantIds).size) {
      throw notFound("One or more participants");
    }
    const movers = participants.filter((p) => p.committeeId !== committeeId);

    if (committee) {
      const blocked = movers.filter((p) => p.eligibility !== "ELIGIBLE");
      if (blocked.length) {
        throw badRequest(
          `${blocked.map(fullName).join(", ")} ${blocked.length === 1 ? "is" : "are"} not eligible for allocation (status: under review or excluded). Resolve the review first.`
        );
      }
      const state = (await seatState(tx, [committee.id], movers.map((p) => p.email))).get(committee.id)!;
      if (state.clash) {
        throw conflict(`${state.clash} is staff of ${committee.name} and cannot be allocated as its delegate.`);
      }
      if (state.used + movers.length > committee.capacity) {
        throw conflict(
          `${committee.name} has ${committee.capacity - state.used} seat(s) left; cannot allocate ${movers.length}. Increase capacity or choose fewer delegates.`
        );
      }
    }

    const changed = movers.length;
    if (changed) {
      const ids = movers.map((p) => p.id);
      // Only delegates leaving a committee can have open speaker entries.
      if (movers.some((p) => p.committeeId)) {
        await tx.lcSpeakerEntry.updateMany({
          where: { participantId: { in: ids }, status: { in: ["QUEUED", "REQUESTED"] } },
          data: { status: "REMOVED" },
        });
      }
      await tx.lcParticipant.updateMany({
        where: { id: { in: ids } },
        data: {
          committeeId,
          portfolio: null,
          portfolioKey: null,
          allocatedAt: committeeId ? new Date() : null,
          allocatedBy: committeeId ? actor : null,
        },
      });
      // Committees they left also need their live views refreshed.
      const sources = [...new Set(movers.map((p) => p.committeeId).filter(Boolean) as string[])];
      if (sources.length) {
        await tx.lcCommittee.updateMany({ where: { id: { in: sources } }, data: { liveVersion: { increment: 1 } } });
      }
      await logActivity(
        {
          conferenceId,
          committeeId,
          actor,
          type: committeeId ? "ALLOCATED" : "UNASSIGNED",
          message: committeeId
            ? `Allocated ${changed} participant(s) to ${committee!.name}: ${movers.map(fullName).join(", ").slice(0, 600)}`
            : `Removed ${changed} participant(s) from their committee: ${movers.map(fullName).join(", ").slice(0, 600)}`,
        },
        tx
      );
    }
    return { changed };
  });
}

/** Assign a country / portfolio to an allocated participant. */
export async function assignPortfolio(input: {
  conferenceId: string;
  participantId: string;
  portfolio: string | null;
  actor: string;
}) {
  const p = await db.lcParticipant.findFirst({
    where: { id: input.participantId, conferenceId: input.conferenceId },
    include: { committee: true },
  });
  if (!p) throw notFound("Participant");
  if (!p.committee) throw badRequest("Allocate the participant to a committee before assigning a country/portfolio.");
  const committee = p.committee;
  const portfolio = input.portfolio?.trim() || null;

  // Any country may be given in any committee (the committee's list is only
  // the suggested set). Use the list's spelling when it has the country,
  // else the standard name, so "Russia" and "Russian Federation" are one seat.
  const canonical = portfolio
    ? committee.portfolios.find((x) => normCountry(x) === normCountry(portfolio)) ?? findCountry(portfolio)?.name ?? portfolio
    : null;
  if (canonical && committee.uniquePortfolios) {
    const others = await db.lcParticipant.findMany({
      where: { committeeId: committee.id, id: { not: p.id }, portfolio: { not: null } },
    });
    const holder = others.find((o) => normCountry(o.portfolio!) === normCountry(canonical));
    if (holder) throw conflict(`${canonical} is already allocated in ${committee.name} to ${fullName(holder)}.`);
  }

  try {
    await db.lcParticipant.update({
      where: { id: p.id },
      data: { portfolio: canonical, portfolioKey: portfolioKeyFor(committee, canonical) },
    });
  } catch (error) {
    if (isUniqueViolation(error, "portfolioKey")) {
      const holder = await db.lcParticipant.findFirst({
        where: { portfolioKey: portfolioKeyFor(committee, canonical) },
      });
      throw conflict(
        `${canonical} is already allocated in ${committee.name}${holder ? ` to ${fullName(holder)}` : ""}.`
      );
    }
    throw error;
  }
  await db.lcCommittee.update({ where: { id: committee.id }, data: { liveVersion: { increment: 1 } } });
  await logActivity({
    conferenceId: input.conferenceId,
    committeeId: committee.id,
    actor: input.actor,
    type: "PORTFOLIO_ASSIGNED",
    message: canonical
      ? `${fullName(p)} assigned ${canonical} in ${committee.name}`
      : `${fullName(p)}'s country/portfolio cleared in ${committee.name}`,
  });
  return { portfolio: canonical };
}

/** Allocate all unassigned eligible participants whose preference matches a committee with space. */
export async function autoAllocateByPreference(conferenceId: string, actor: string) {
  const [committees, queue] = await Promise.all([
    db.lcCommittee.findMany({ where: { conferenceId } }),
    db.lcParticipant.findMany({
      where: { conferenceId, committeeId: null, eligibility: "ELIGIBLE", category: { not: "PRESS" } },
      orderBy: { createdAt: "asc" }, // first registered, first allocated
    }),
  ]);
  if (!committees.length) throw badRequest("Create committees before allocating.");

  // Which committee each queued participant asked for.
  const wanted = new Map<string, string[]>();
  let noMatch = 0;
  for (const p of queue) {
    const c = matchPreference(p.committeePreference, committees);
    if (!c) noMatch++;
    else wanted.set(c.id, [...(wanted.get(c.id) ?? []), p.id]);
  }
  if (!wanted.size) return { allocated: 0, noMatch, full: 0, remaining: queue.length };

  // ONE transaction for every committee: lock, recount seats under the lock, write.
  const result = await db.$transaction(async (tx) => {
    const locked = await lockAndBump(tx, conferenceId, [...wanted.keys()]);
    const seats = await seatState(tx, locked.map((c) => c.id));
    let allocated = 0;
    let full = 0;
    const lines: string[] = [];
    const now = new Date();
    for (const c of locked) {
      const ids = wanted.get(c.id) ?? [];
      const free = Math.max(0, c.capacity - (seats.get(c.id)?.used ?? 0));
      const take = ids.slice(0, free);
      full += ids.length - take.length;
      if (!take.length) continue;
      const r = await tx.lcParticipant.updateMany({
        // Re-checked under the lock: still unassigned and eligible.
        where: { id: { in: take }, committeeId: null, eligibility: "ELIGIBLE" },
        data: { committeeId: c.id, allocatedAt: now, allocatedBy: actor, portfolio: null, portfolioKey: null },
      });
      allocated += r.count;
      lines.push(`${c.name}: ${r.count}`);
    }
    if (allocated) {
      await logActivity(
        { conferenceId, actor, type: "AUTO_ALLOCATED", message: `Auto-allocated ${allocated} participant(s) by preference: ${lines.join(", ")}` },
        tx
      );
    }
    return { allocated, full };
  });
  return { ...result, noMatch, remaining: queue.length - result.allocated };
}

/** Fill missing countries/portfolios in a committee from its unused permitted list. */
export async function autoAssignPortfolios(conferenceId: string, committeeId: string, actor: string) {
  const committee = await db.lcCommittee.findFirst({ where: { id: committeeId, conferenceId } });
  if (!committee) throw notFound("Committee");
  if (!committee.portfolios.length) throw badRequest("Add a permitted country/portfolio list to this committee first.");
  const members = await db.lcParticipant.findMany({
    where: { committeeId },
    orderBy: { allocatedAt: "asc" },
  });
  const used = new Set(members.map((m) => m.portfolio?.toLowerCase()).filter(Boolean) as string[]);
  const pool = committee.uniquePortfolios
    ? committee.portfolios.filter((p) => !used.has(p.toLowerCase()))
    : [...committee.portfolios];
  const plan: { id: string; portfolio: string; key: string | null }[] = [];
  let i = 0;
  for (const m of members) {
    if (m.portfolio) continue;
    const next = committee.uniquePortfolios ? pool.shift() : pool[i++ % pool.length];
    if (!next) break;
    plan.push({ id: m.id, portfolio: next, key: portfolioKeyFor(committee, next) });
  }
  let assigned = 0;
  if (plan.length) {
    try {
      // One statement for the whole committee instead of one per delegate.
      assigned = await db.$executeRaw`
        UPDATE "LcParticipant" AS p
           SET portfolio = v.portfolio, "portfolioKey" = v.key, "updatedAt" = now()
          FROM unnest(${plan.map((x) => x.id)}::text[], ${plan.map((x) => x.portfolio)}::text[], ${plan.map((x) => x.key)}::text[])
               AS v(id, portfolio, key)
         WHERE p.id = v.id AND p.portfolio IS NULL AND p."committeeId" = ${committeeId}`;
    } catch (error) {
      // A concurrent manual assignment took one of the countries: fall back row by row.
      if (!isUniqueViolation(error)) throw error;
      for (const x of plan) {
        try {
          await db.lcParticipant.update({ where: { id: x.id }, data: { portfolio: x.portfolio, portfolioKey: x.key } });
          assigned++;
        } catch (e) {
          if (!isUniqueViolation(e)) throw e;
        }
      }
    }
  }
  const unassigned = members.filter((m) => !m.portfolio).length - assigned;
  if (assigned) {
    await db.lcCommittee.update({ where: { id: committeeId }, data: { liveVersion: { increment: 1 } } });
    await logActivity({
      conferenceId,
      committeeId,
      actor,
      type: "PORTFOLIO_AUTO",
      message: `Auto-assigned ${assigned} country/portfolio allocation(s) in ${committee.name}`,
    });
  }
  return { assigned, unassigned };
}

// ─── Committees ────────────────────────────────────────────────────

export interface CommitteeInput {
  name: string;
  abbreviation?: string | null;
  agenda?: string | null;
  capacity: number;
  portfolios: string[];
  uniquePortfolios: boolean;
  vetoPortfolios: string[];
  defaultSpeakingTimeSec: number;
  substantiveAbstain: boolean;
  status?: "SETUP" | "READY" | "ADJOURNED";
}

export function cleanList(list: string[]) {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of list) {
    const v = raw.trim().replace(/\s+/g, " ");
    if (!v || seen.has(v.toLowerCase())) continue;
    seen.add(v.toLowerCase());
    out.push(v.slice(0, 120));
  }
  return out;
}

export async function saveCommittee(
  conferenceId: string,
  committeeId: string | null,
  input: CommitteeInput,
  actor: string
) {
  const data = {
    name: input.name.trim(),
    abbreviation: input.abbreviation?.trim() || null,
    agenda: input.agenda?.trim() || null,
    capacity: input.capacity,
    portfolios: cleanList(input.portfolios),
    uniquePortfolios: input.uniquePortfolios,
    vetoPortfolios: cleanList(input.vetoPortfolios),
    defaultSpeakingTimeSec: input.defaultSpeakingTimeSec,
    substantiveAbstain: input.substantiveAbstain,
  };
  const portfolioSet = new Set(data.portfolios.map((p) => p.toLowerCase()));
  const badVeto = data.vetoPortfolios.filter((v) => data.portfolios.length && !portfolioSet.has(v.toLowerCase()));
  if (badVeto.length) throw badRequest(`Veto portfolios must be in the permitted list: ${badVeto.join(", ")}`);

  const dupName = await db.lcCommittee.findFirst({
    where: {
      conferenceId,
      name: { equals: data.name, mode: "insensitive" },
      ...(committeeId ? { id: { not: committeeId } } : {}),
    },
  });
  if (dupName) throw conflict(`A committee named "${data.name}" already exists.`);

  if (!committeeId) {
    const count = await db.lcCommittee.count({ where: { conferenceId } });
    const c = await db.lcCommittee.create({ data: { ...data, conferenceId, sortOrder: count } });
    await logActivity({ conferenceId, committeeId: c.id, actor, type: "COMMITTEE_CREATED", message: `Committee created: ${c.name}` });
    return { committee: c, warnings: [] as string[] };
  }

  const existing = await db.lcCommittee.findFirst({ where: { id: committeeId, conferenceId } });
  if (!existing) throw notFound("Committee");
  const members = await db.lcParticipant.findMany({ where: { committeeId } });
  if (data.capacity < members.length) {
    throw conflict(
      `${members.length} delegates are already allocated; capacity cannot be lower than that. Reassign delegates first.`
    );
  }
  if (data.uniquePortfolios) {
    const seen = new Map<string, string>();
    const clashes: string[] = [];
    for (const m of members) {
      if (!m.portfolio) continue;
      const k = m.portfolio.toLowerCase();
      if (seen.has(k)) clashes.push(m.portfolio);
      seen.set(k, m.id);
    }
    if (clashes.length) {
      throw conflict(`Cannot require unique countries: duplicates already allocated (${[...new Set(clashes)].join(", ")}).`);
    }
  }
  const warnings: string[] = [];
  if (data.portfolios.length) {
    const orphaned = members.filter((m) => m.portfolio && !portfolioSet.has(m.portfolio.toLowerCase()));
    if (orphaned.length) {
      warnings.push(
        `${orphaned.length} delegate(s) hold a country no longer in the permitted list: ${orphaned.map((m) => `${fullName(m)} (${m.portfolio})`).join(", ")}. Their allocation was kept — review it in Allocation.`
      );
    }
  }
  if (input.status) (data as Record<string, unknown>).status = input.status;
  if (input.status && existing.status === "IN_SESSION") {
    throw conflict("End the live session from the committee workspace before changing status.");
  }

  const updated = await db.$transaction(async (tx) => {
    const c = await tx.lcCommittee.update({
      where: { id: committeeId },
      data: { ...data, liveVersion: { increment: 1 } },
    });
    // Recompute uniqueness keys if the rule changed.
    if (existing.uniquePortfolios !== data.uniquePortfolios) {
      for (const m of members) {
        await tx.lcParticipant.update({
          where: { id: m.id },
          data: { portfolioKey: portfolioKeyFor(c, m.portfolio) },
        });
      }
    }
    return c;
  });
  await logActivity({ conferenceId, committeeId, actor, type: "COMMITTEE_UPDATED", message: `Committee updated: ${updated.name}` });
  return { committee: updated, warnings };
}

export async function deleteCommittee(conferenceId: string, committeeId: string, actor: string) {
  const c = await db.lcCommittee.findFirst({
    where: { id: committeeId, conferenceId },
    include: { _count: { select: { participants: true, sessions: true, documents: true } } },
  });
  if (!c) throw notFound("Committee");
  if (c._count.participants) throw conflict(`Unassign the ${c._count.participants} allocated delegate(s) before deleting ${c.name}.`);
  if (c._count.sessions || c._count.documents) {
    throw conflict(`${c.name} already has session records or documents and cannot be deleted. Mark it adjourned instead.`);
  }
  await db.lcCommittee.delete({ where: { id: c.id } });
  await logActivity({ conferenceId, actor, type: "COMMITTEE_DELETED", message: `Committee deleted: ${c.name}` });
}

// ─── Staff ─────────────────────────────────────────────────────────

export async function addStaff(input: {
  conferenceId: string;
  email: string;
  name?: string | null;
  role: "ORGANIZER" | "COMMITTEE_HEAD" | "CHAIRPERSON";
  committeeIds: string[];
  actor: string;
}) {
  const email = normalizeEmail(input.email);
  const targets: (string | null)[] = input.role === "ORGANIZER" ? [null] : input.committeeIds;
  if (input.role !== "ORGANIZER" && !targets.length) {
    throw badRequest("Select at least one committee for this role.");
  }
  const committees = targets.filter(Boolean).length
    ? await db.lcCommittee.findMany({ where: { id: { in: targets as string[] }, conferenceId: input.conferenceId } })
    : [];
  if (committees.length !== targets.filter(Boolean).length) throw notFound("Committee");

  // Staff should not simultaneously be a delegate of the same committee.
  const asDelegate = await db.lcParticipant.findFirst({
    where: { conferenceId: input.conferenceId, email, committeeId: { in: committees.map((c) => c.id) } },
  });
  if (asDelegate) {
    throw conflict(`${email} is allocated as a delegate in that committee and cannot also be its staff.`);
  }

  let created = 0;
  for (const committeeId of targets) {
    const uniqueKey = `${input.role}:${committeeId ?? "conference"}:${email}`;
    const existing = await db.lcStaffAssignment.findUnique({
      where: { conferenceId_uniqueKey: { conferenceId: input.conferenceId, uniqueKey } },
    });
    if (existing) continue;
    await db.lcStaffAssignment.create({
      data: {
        conferenceId: input.conferenceId,
        email,
        name: input.name?.trim() || null,
        role: input.role,
        committeeId,
        uniqueKey,
        invitedBy: input.actor,
      },
    });
    created++;
  }
  if (created) {
    const where = committees.length ? ` for ${committees.map((c) => c.name).join(", ")}` : "";
    await logActivity({
      conferenceId: input.conferenceId,
      actor: input.actor,
      type: "STAFF_ASSIGNED",
      message: `${email} assigned as ${input.role.replace("_", " ").toLowerCase()}${where}`,
    });
  }
  return { created };
}

export async function removeStaff(conferenceId: string, assignmentId: string, actor: string) {
  const a = await db.lcStaffAssignment.findFirst({
    where: { id: assignmentId, conferenceId },
    include: { committee: true },
  });
  if (!a) throw notFound("Staff assignment");
  if (a.role === "ORGANIZER" && normalizeEmail(a.email) === normalizeEmail(actor)) {
    const others = await db.lcStaffAssignment.count({
      where: { conferenceId, role: "ORGANIZER", id: { not: a.id } },
    });
    if (!others) throw conflict("You are the only Organizer; add another Organizer before removing yourself.");
  }
  await db.lcStaffAssignment.delete({ where: { id: a.id } });
  await logActivity({
    conferenceId,
    committeeId: a.committeeId,
    actor,
    type: "STAFF_REMOVED",
    message: `${a.email} removed as ${a.role.replace("_", " ").toLowerCase()}${a.committee ? ` of ${a.committee.name}` : ""}`,
  });
}

// ─── Participants ──────────────────────────────────────────────────

export type ManualCategory = "DELEGATE" | "VIP" | "COMPLIMENTARY" | "PRESS";

export async function addManualParticipant(input: {
  conferenceId: string;
  category: ManualCategory;
  firstName: string;
  lastName: string;
  email: string;
  phone?: string | null;
  institution?: string | null;
  committeePreference?: string | null;
  approvalNote: string;
  actor: string;
}) {
  const email = normalizeEmail(input.email);
  const dup = await db.lcParticipant.findFirst({ where: { conferenceId: input.conferenceId, email } });
  if (dup) {
    throw conflict(
      `${email} is already a participant in this conference (${dup.category.toLowerCase()}: ${fullName(dup)}).`
    );
  }
  const p = await db.lcParticipant.create({
    data: {
      conferenceId: input.conferenceId,
      category: input.category,
      eligibility: "ELIGIBLE",
      firstName: input.firstName.trim(),
      lastName: input.lastName.trim(),
      email,
      phone: input.phone?.trim() || null,
      institution: input.institution?.trim() || null,
      committeePreference: input.committeePreference?.trim() || null,
      registrationStatus: null, // never a PAID record
      approvedBy: input.actor,
      approvalNote: input.approvalNote.trim(),
    },
  });
  await logActivity({
    conferenceId: input.conferenceId,
    actor: input.actor,
    type: "MANUAL_PARTICIPANT",
    message: `${input.category} participant added: ${fullName(p)} <${email}> — approval note: ${input.approvalNote.trim()}`,
  });
  return p;
}

export interface BulkParticipantRow {
  firstName: string;
  lastName: string;
  email: string;
  phone?: string | null;
  institution?: string | null;
  city?: string | null;
  committeePreference?: string | null;
  /** Allotment straight from the sheet (optional) */
  committee?: string | null;
  portfolio?: string | null;
  /** Sheet row number, for the report */
  row?: number | null;
}

export interface SheetIssue {
  row: number | null;
  name: string;
  why: string;
}

/**
 * Add many manual participants at once (an organizer's own sheet: offline
 * payments, school lists). Emails already in the conference are skipped, not
 * overwritten, so a re-upload is harmless. One audit note covers the batch.
 */
export async function bulkAddParticipants(input: {
  conferenceId: string;
  category: ManualCategory;
  rows: BulkParticipantRow[];
  approvalNote: string;
  actor: string;
}) {
  const existing = new Set(
    (await db.lcParticipant.findMany({ where: { conferenceId: input.conferenceId }, select: { email: true } })).map((p) => p.email)
  );
  const skipped: { email: string; why: string }[] = [];
  const data: Prisma.LcParticipantCreateManyInput[] = [];
  for (const r of input.rows) {
    const email = normalizeEmail(r.email);
    if (existing.has(email)) {
      skipped.push({ email, why: "already in this conference" });
      continue;
    }
    existing.add(email);
    data.push({
      conferenceId: input.conferenceId,
      category: input.category,
      eligibility: "ELIGIBLE",
      firstName: r.firstName.trim(),
      lastName: r.lastName.trim(),
      email,
      phone: r.phone?.trim() || null,
      institution: r.institution?.trim() || null,
      city: r.city?.trim() || null,
      committeePreference: r.committeePreference?.trim() || null,
      registrationStatus: null,
      approvedBy: input.actor,
      approvalNote: input.approvalNote.trim(),
    });
  }
  if (data.length) await db.lcParticipant.createMany({ data });
  const allot = await allotFromSheet(input.conferenceId, input.rows, input.actor);
  await logActivity({
    conferenceId: input.conferenceId,
    actor: input.actor,
    type: "MANUAL_PARTICIPANT",
    message: `${data.length} ${input.category} participant(s) added from a sheet${skipped.length ? `, ${skipped.length} skipped (duplicate email)` : ""} — approval note: ${input.approvalNote.trim()}`,
  });
  return { created: data.length, skipped, ...allot };
}

const normCountry = (s: string) => (findCountry(s)?.name ?? s).trim().toLowerCase();

/**
 * Apply the Committee / Country columns of an uploaded sheet. Never moves
 * someone the organizer already allotted elsewhere; every row that can't be
 * applied as written comes back as an issue for the organizer to review.
 */
async function allotFromSheet(conferenceId: string, rows: BulkParticipantRow[], actor: string) {
  const issues: SheetIssue[] = [];
  const wanted = rows.filter((r) => r.committee?.trim());
  if (!wanted.length) return { allotted: 0, countries: 0, issues };

  const [committees, people] = await Promise.all([
    db.lcCommittee.findMany({ where: { conferenceId } }),
    db.lcParticipant.findMany({ where: { conferenceId, email: { in: wanted.map((r) => normalizeEmail(r.email)) } } }),
  ]);
  const byEmail = new Map(people.map((p) => [p.email, p]));
  const used = new Map<string, number>();
  for (const c of committees) used.set(c.id, 0);
  const counts = await db.lcParticipant.groupBy({ by: ["committeeId"], where: { conferenceId, committeeId: { not: null } }, _count: { _all: true } });
  for (const c of counts) used.set(c.committeeId!, c._count._all);
  // Countries already held, per committee (DB + earlier rows of this sheet)
  const taken = new Map<string, string>(); // committeeId::country → holder
  const held = await db.lcParticipant.findMany({ where: { conferenceId, portfolio: { not: null }, committeeId: { not: null } }, select: { committeeId: true, portfolio: true, firstName: true, lastName: true } });
  for (const h of held) taken.set(`${h.committeeId}::${normCountry(h.portfolio!)}`, fullName(h));

  const joins = new Map<string, string[]>(); // committeeId → participant ids to allocate
  const sets: { id: string; committee: LcCommittee; portfolio: string; row: number | null; name: string }[] = [];

  for (const r of wanted) {
    const p = byEmail.get(normalizeEmail(r.email));
    const name = `${r.firstName} ${r.lastName}`.trim();
    const issue = (why: string) => issues.push({ row: r.row ?? null, name, why });
    if (!p) continue;
    const c = matchPreference(r.committee!, committees);
    if (!c) {
      issue(`Committee “${r.committee}” isn't set up in this conference. Not allotted.`);
      continue;
    }
    if (p.eligibility !== "ELIGIBLE") {
      issue(`Under review or removed, so not allotted to ${c.abbreviation || c.name}.`);
      continue;
    }
    if (p.committeeId && p.committeeId !== c.id) {
      const cur = committees.find((x) => x.id === p.committeeId);
      issue(`Already in ${cur?.abbreviation || cur?.name}. Left there, not moved to ${c.abbreviation || c.name}.`);
      continue;
    }
    if (!p.committeeId) {
      if ((used.get(c.id) ?? 0) >= c.capacity) {
        issue(`${c.abbreviation || c.name} is full (${c.capacity} seats). Not allotted.`);
        continue;
      }
      used.set(c.id, (used.get(c.id) ?? 0) + 1);
      joins.set(c.id, [...(joins.get(c.id) ?? []), p.id]);
    }
    const want = r.portfolio?.trim();
    if (!want) continue;
    if (p.portfolio) {
      if (normCountry(p.portfolio) !== normCountry(want)) issue(`Already has ${p.portfolio}. Left as is, not changed to ${want}.`);
      continue;
    }
    let country = findCountry(want)?.name ?? want;
    // Any country is allowed; prefer the committee list's spelling.
    const match = c.portfolios.find((x) => normCountry(x) === normCountry(want));
    if (match) country = match;
    const key = `${c.id}::${normCountry(country)}`;
    if (c.uniquePortfolios && taken.has(key)) {
      issue(`${country} in ${c.abbreviation || c.name} is already taken by ${taken.get(key)}. Allotted the committee, country left empty.`);
      continue;
    }
    taken.set(key, name);
    sets.push({ id: p.id, committee: c, portfolio: country, row: r.row ?? null, name });
  }

  let allotted = 0;
  const now = new Date();
  for (const [committeeId, ids] of joins) {
    const r = await db.lcParticipant.updateMany({ where: { id: { in: ids }, committeeId: null }, data: { committeeId, portfolio: null, portfolioKey: null, allocatedAt: now, allocatedBy: actor } });
    allotted += r.count;
  }
  let countries = 0;
  for (const s of sets) {
    try {
      await db.lcParticipant.update({ where: { id: s.id }, data: { portfolio: s.portfolio, portfolioKey: portfolioKeyFor(s.committee, s.portfolio) } });
      countries++;
    } catch (error) {
      if (!isUniqueViolation(error, "portfolioKey")) throw error;
      issues.push({ row: s.row, name: s.name, why: `${s.portfolio} in ${s.committee.abbreviation || s.committee.name} was just taken by someone else. Country left empty.` });
    }
  }
  const touched = [...new Set([...joins.keys(), ...sets.map((s) => s.committee.id)])];
  if (touched.length) await db.lcCommittee.updateMany({ where: { id: { in: touched } }, data: { liveVersion: { increment: 1 } } });
  if (allotted || countries) {
    await logActivity({ conferenceId, actor, type: "ALLOCATED", message: `Sheet allotment: ${allotted} placed in a committee, ${countries} given a country${issues.length ? `, ${issues.length} row(s) need review` : ""}.` });
  }
  return { allotted, countries, issues };
}

export async function resolveParticipantReview(input: {
  conferenceId: string;
  participantId: string;
  action: "KEEP" | "EXCLUDE" | "RESTORE";
  note?: string | null;
  actor: string;
}) {
  const p = await db.lcParticipant.findFirst({
    where: { id: input.participantId, conferenceId: input.conferenceId },
    include: { committee: true },
  });
  if (!p) throw notFound("Participant");
  const note = input.note?.trim();

  if (input.action === "KEEP") {
    if (p.eligibility !== "REVIEW") throw badRequest("This participant is not under review.");
    await db.lcParticipant.update({
      where: { id: p.id },
      data: { eligibility: "ELIGIBLE", syncIssue: null, syncFlaggedAt: null },
    });
  } else if (input.action === "EXCLUDE") {
    if (p.eligibility === "EXCLUDED") throw badRequest("Already excluded.");
    await db.$transaction(async (tx) => {
      if (p.committeeId) await clearOpenQueueEntries(tx, p.id, p.committeeId);
      await tx.lcParticipant.update({
        where: { id: p.id },
        data: {
          eligibility: "EXCLUDED",
          committeeId: null,
          portfolio: null,
          portfolioKey: null,
          allocatedAt: null,
          allocatedBy: null,
        },
      });
      if (p.committeeId) {
        await tx.lcCommittee.update({ where: { id: p.committeeId }, data: { liveVersion: { increment: 1 } } });
      }
    });
  } else {
    if (p.eligibility !== "EXCLUDED") throw badRequest("Only excluded participants can be restored.");
    const stillBad = p.registrationId && p.registrationStatus !== "PAID";
    await db.lcParticipant.update({
      where: { id: p.id },
      data: {
        eligibility: stillBad ? "REVIEW" : "ELIGIBLE",
        syncIssue: stillBad ? `Registration status is ${p.registrationStatus}.` : null,
      },
    });
  }
  const verb = { KEEP: "kept as eligible", EXCLUDE: "excluded from the active pool", RESTORE: "restored" }[input.action];
  await logActivity({
    conferenceId: input.conferenceId,
    committeeId: p.committeeId,
    actor: input.actor,
    type: `REVIEW_${input.action}`,
    message: `${fullName(p)} ${verb}${p.committee && input.action === "EXCLUDE" ? ` (removed from ${p.committee.name}${p.portfolio ? `, ${p.portfolio}` : ""})` : ""}${note ? ` — ${note}` : ""}`,
  });
}

export type ParticipantRow = LcParticipant & { committeeName: string | null };
