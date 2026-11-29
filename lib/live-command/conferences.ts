import { RegistrationStatus, type Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ConferenceService } from "@/lib/sanity/conference/service";
import type { Conference } from "@/lib/sanity/conference/types";
import { logActivity } from "./activity";
import { normalizeEmail } from "./auth";
import { badRequest } from "./http";

export interface ConferenceSource {
  sanityConferenceId: string;
  title: string;
  slug: string | null;
  date: string | null;
  venue: string | null;
  status: string | null;
  committeeCount: number;
  registrationCount: number;
  paidCount: number;
  workspaceId: string | null;
  inSanity: boolean;
}

async function safeSanityConferences(): Promise<Conference[] | null> {
  try {
    return await ConferenceService.getConferences();
  } catch (error) {
    console.error("[live-command] Sanity conference fetch failed", error);
    return null;
  }
}

/**
 * Existing SMJMUN conferences an administrator may open a workspace for.
 * Union of Sanity conferences and any conference ids present in the
 * Registration table (covers conferences later removed from Sanity).
 */
export async function listConferenceSources(): Promise<{
  sources: ConferenceSource[];
  sanityAvailable: boolean;
}> {
  const [sanity, regGroups, workspaces] = await Promise.all([
    safeSanityConferences(),
    db.registration.groupBy({
      by: ["conferenceId", "status"],
      _count: { _all: true },
    }),
    db.lcConference.findMany(),
  ]);

  const map = new Map<string, ConferenceSource>();
  for (const c of sanity ?? []) {
    map.set(c._id, {
      sanityConferenceId: c._id,
      title: c.title,
      slug: c.slug?.current ?? null,
      date: c.date ?? null,
      venue: c.venue ?? null,
      status: c.status ?? null,
      committeeCount: c.committees?.length ?? 0,
      registrationCount: 0,
      paidCount: 0,
      workspaceId: null,
      inSanity: true,
    });
  }

  const missingTitles: string[] = [];
  for (const g of regGroups) {
    let s = map.get(g.conferenceId);
    if (!s) {
      s = {
        sanityConferenceId: g.conferenceId,
        title: g.conferenceId,
        slug: null,
        date: null,
        venue: null,
        status: null,
        committeeCount: 0,
        registrationCount: 0,
        paidCount: 0,
        workspaceId: null,
        inSanity: false,
      };
      map.set(g.conferenceId, s);
      missingTitles.push(g.conferenceId);
    }
    s.registrationCount += g._count._all;
    if (g.status === RegistrationStatus.PAID) s.paidCount += g._count._all;
  }

  if (missingTitles.length) {
    const titles = await db.registration.findMany({
      where: { conferenceId: { in: missingTitles } },
      distinct: ["conferenceId"],
      select: { conferenceId: true, conferenceTitle: true, conferenceDate: true },
    });
    for (const t of titles) {
      const s = map.get(t.conferenceId)!;
      s.title = t.conferenceTitle;
      s.date = t.conferenceDate?.toISOString() ?? null;
    }
  }

  for (const w of workspaces) {
    const s = map.get(w.sanityConferenceId);
    if (s) s.workspaceId = w.id;
    else
      map.set(w.sanityConferenceId, {
        sanityConferenceId: w.sanityConferenceId,
        title: w.title,
        slug: w.slug,
        date: w.date?.toISOString() ?? null,
        venue: w.venue,
        status: null,
        committeeCount: 0,
        registrationCount: 0,
        paidCount: 0,
        workspaceId: w.id,
        inSanity: false,
      });
  }

  const sources = [...map.values()].sort((a, b) =>
    (b.date ?? "").localeCompare(a.date ?? "")
  );
  return { sources, sanityAvailable: sanity !== null };
}

/** Create (or return) the operational workspace for an existing conference. */
export async function openWorkspace(sanityConferenceId: string, actor: string) {
  const existing = await db.lcConference.findUnique({ where: { sanityConferenceId } });
  if (existing) return existing;

  const sanity = await ConferenceService.getConferenceById(sanityConferenceId).catch(
    () => null
  );
  let title: string;
  let date: Date | null = null;
  if (sanity) {
    title = sanity.title;
    date = sanity.date ? new Date(sanity.date) : null;
  } else {
    const reg = await db.registration.findFirst({
      where: { conferenceId: sanityConferenceId },
      select: { conferenceTitle: true, conferenceDate: true },
    });
    if (!reg) throw badRequest("No existing SMJMUN conference matches this ID.");
    title = reg.conferenceTitle;
    date = reg.conferenceDate;
  }

  try {
    const conference = await db.lcConference.create({
      data: {
        sanityConferenceId,
        title,
        slug: sanity?.slug?.current ?? null,
        date,
        venue: sanity?.venue ?? null,
      },
    });
    await logActivity({
      conferenceId: conference.id,
      actor,
      type: "WORKSPACE_OPENED",
      message: `Operations workspace opened for ${title}`,
    });
    if (sanity?.committees?.length) {
      await syncCommitteesFromSanity(conference.id, actor, sanity);
    }
    return conference;
  } catch (error) {
    // Concurrent creation: return the winner.
    const again = await db.lcConference.findUnique({ where: { sanityConferenceId } });
    if (again) return again;
    throw error;
  }
}

/**
 * Prefill committees from the published Sanity committee list. Only adds
 * committees that do not yet exist (matched case-insensitively by name);
 * never overwrites operational configuration.
 */
export async function syncCommitteesFromSanity(
  conferenceId: string,
  actor: string,
  preloaded?: Conference | null
) {
  const conference = await db.lcConference.findUniqueOrThrow({ where: { id: conferenceId } });
  const sanity =
    preloaded ??
    (await ConferenceService.getConferenceById(conference.sanityConferenceId).catch(() => null));
  if (!sanity) throw badRequest("Conference information could not be loaded from the website CMS.");

  const existing = await db.lcCommittee.findMany({ where: { conferenceId } });
  const names = new Set(existing.map((c) => c.name.trim().toLowerCase()));
  let order = existing.length;
  const added: string[] = [];
  for (const c of sanity.committees ?? []) {
    const name = c.name?.trim();
    if (!name || names.has(name.toLowerCase())) continue;
    names.add(name.toLowerCase());
    await db.lcCommittee.create({
      data: {
        conferenceId,
        name: name.slice(0, 120),
        agenda: c.agenda?.slice(0, 2000) ?? null,
        sortOrder: order++,
      },
    });
    added.push(name);
  }
  // Refresh conference identity fields from CMS.
  await db.lcConference.update({
    where: { id: conferenceId },
    data: {
      title: sanity.title,
      slug: sanity.slug?.current ?? conference.slug,
      date: sanity.date ? new Date(sanity.date) : conference.date,
      venue: sanity.venue ?? conference.venue,
    },
  });
  if (added.length) {
    await logActivity({
      conferenceId,
      actor,
      type: "COMMITTEES_PREFILLED",
      message: `Prefilled ${added.length} committee(s) from website: ${added.join(", ")}`,
    });
  }
  return { added };
}

export interface ImportSummary {
  totalRegistrations: number;
  created: number;
  updated: number;
  unchanged: number;
  flagged: number;
  restored: number;
  heldByStatus: Record<string, number>;
  duplicateEmails: number;
}

const ELIGIBLE_STATUS = RegistrationStatus.PAID;

/**
 * Idempotent import of registrations for a conference. Registration.id is
 * the integration key. Never deletes or silently unassigns participants;
 * status changes are flagged for Organizer review.
 */
export async function importRegistrations(
  conferenceId: string,
  actor: string
): Promise<ImportSummary> {
  const conference = await db.lcConference.findUniqueOrThrow({ where: { id: conferenceId } });
  const registrations = await db.registration.findMany({
    where: { conferenceId: conference.sanityConferenceId },
    orderBy: { createdAt: "asc" },
  });
  const participants = await db.lcParticipant.findMany({ where: { conferenceId } });
  const byRegistration = new Map(
    participants.filter((p) => p.registrationId).map((p) => [p.registrationId!, p])
  );
  const manualByEmail = new Map(
    participants.filter((p) => !p.registrationId).map((p) => [p.email, p])
  );

  const summary: ImportSummary = {
    totalRegistrations: registrations.length,
    created: 0,
    updated: 0,
    unchanged: 0,
    flagged: 0,
    restored: 0,
    heldByStatus: {},
    duplicateEmails: 0,
  };
  const now = new Date();
  const seen = new Set<string>();
  const toCreate: Prisma.LcParticipantCreateManyInput[] = [];

  for (const r of registrations) {
    seen.add(r.id);
    const email = normalizeEmail(r.email);
    const snapshot = {
      firstName: r.firstName.trim(),
      lastName: r.lastName.trim(),
      email,
      phone: r.phone,
      institution: r.institution,
      city: r.city,
      committeePreference: r.committeePreference,
      registrationStatus: r.status,
    };
    const existing = byRegistration.get(r.id);

    if (!existing) {
      if (r.status !== ELIGIBLE_STATUS) {
        summary.heldByStatus[r.status] = (summary.heldByStatus[r.status] ?? 0) + 1;
        continue;
      }
      const dupe = manualByEmail.get(email);
      toCreate.push({
        conferenceId,
        registrationId: r.id,
        category: "DELEGATE",
        ...snapshot,
        eligibility: dupe ? "REVIEW" : "ELIGIBLE",
        syncIssue: dupe
          ? `Same email as an existing ${dupe.category.toLowerCase()} entry (${dupe.firstName} ${dupe.lastName}). Confirm which record to keep.`
          : null,
        syncFlaggedAt: dupe ? now : null,
      });
      summary.created++;
      if (dupe) {
        summary.duplicateEmails++;
        summary.flagged++;
      }
      continue;
    }

    const statusChanged = existing.registrationStatus !== r.status;
    const dataChanged =
      existing.firstName !== snapshot.firstName ||
      existing.lastName !== snapshot.lastName ||
      existing.email !== snapshot.email ||
      existing.phone !== snapshot.phone ||
      existing.institution !== snapshot.institution ||
      existing.city !== snapshot.city ||
      existing.committeePreference !== snapshot.committeePreference;

    if (!statusChanged && !dataChanged) {
      summary.unchanged++;
      continue;
    }

    const update: Record<string, unknown> = { ...snapshot };
    if (statusChanged) {
      if (r.status !== ELIGIBLE_STATUS) {
        // Lost eligibility: flag for review, keep any allocation intact.
        if (existing.eligibility !== "EXCLUDED") update.eligibility = "REVIEW";
        update.syncIssue = `Registration status changed from ${existing.registrationStatus ?? "unknown"} to ${r.status}.`;
        update.syncFlaggedAt = now;
        summary.flagged++;
      } else if (existing.eligibility === "REVIEW") {
        // Back to PAID: clear the flag automatically.
        update.eligibility = "ELIGIBLE";
        update.syncIssue = null;
        update.syncFlaggedAt = null;
        summary.restored++;
      }
    }
    await db.lcParticipant.update({ where: { id: existing.id }, data: update });
    summary.updated++;
  }

  // One INSERT for every new participant (skipDuplicates makes a concurrent
  // second import harmless: registrationId is unique).
  if (toCreate.length) {
    await db.lcParticipant.createMany({ data: toCreate, skipDuplicates: true });
  }

  // Registrations that disappeared from the source.
  for (const p of participants) {
    if (!p.registrationId || seen.has(p.registrationId)) continue;
    if (p.registrationStatus === "MISSING") continue;
    await db.lcParticipant.update({
      where: { id: p.id },
      data: {
        registrationStatus: "MISSING",
        eligibility: p.eligibility === "EXCLUDED" ? "EXCLUDED" : "REVIEW",
        syncIssue: "The source registration record can no longer be found.",
        syncFlaggedAt: now,
      },
    });
    summary.flagged++;
  }

  await db.lcConference.update({
    where: { id: conferenceId },
    data: { lastImportedAt: now },
  });
  const held = Object.values(summary.heldByStatus).reduce((a, b) => a + b, 0);
  await logActivity({
    conferenceId,
    actor,
    type: "IMPORT",
    message: `Imported registrations: ${summary.created} new, ${summary.updated} updated, ${summary.flagged} flagged for review, ${held} not eligible (held).`,
  });
  return summary;
}
