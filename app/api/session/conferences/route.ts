import { z } from "zod";
import { db } from "@/lib/db";
import {
  decodeChamberEventId,
  encodeChamberEventId,
  ensureChamberConferenceForEvent,
  listStandaloneChamberEvents,
} from "@/lib/dais/chamber-conferences";
import { organizerAccess, requireOrganizer as requireDaisOrganizer } from "@/lib/dais/server";
import { invalidateAccessCache, requireAccess, requireAdmin } from "@/lib/live-command/access";
import { listConferenceSources, openWorkspace, type ConferenceSource } from "@/lib/live-command/conferences";
import { forbidden, parseBody, route } from "@/lib/live-command/http";

function mergeChamberEvents(sources: ConferenceSource[], events: Awaited<ReturnType<typeof listStandaloneChamberEvents>>) {
  const seenTitles = new Set(sources.map((s) => s.title.trim().toLowerCase()));
  const out = [...sources];
  for (const e of events) {
    if (seenTitles.has(e.eventTitle.trim().toLowerCase())) continue;
    seenTitles.add(e.eventTitle.trim().toLowerCase());
    out.push({
      sanityConferenceId: encodeChamberEventId(e.eventTitle),
      title: e.eventTitle,
      slug: null,
      date: e.createdAt.toISOString(),
      venue: null,
      status: null,
      committeeCount: e.committeeCount,
      registrationCount: 0,
      paidCount: 0,
      workspaceId: null,
      inSanity: false,
    });
  }
  return out.sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
}

/** Conferences available to the signed-in user (including Chamber Set up conferences). */
export const GET = route(async () => {
  const access = await requireAccess();
  const daisAccess = await organizerAccess();
  const standalone = daisAccess ? await listStandaloneChamberEvents(daisAccess) : [];

  if (access.isAdmin) {
    const base = await listConferenceSources();
    return {
      isAdmin: true,
      sanityAvailable: base.sanityAvailable,
      sources: mergeChamberEvents(base.sources, standalone),
    };
  }

  const workspaces = await db.lcConference.findMany({
    where: { id: { in: [...access.organizerOf] } },
    orderBy: { date: "desc" },
  });
  const wsSources: ConferenceSource[] = workspaces.map((w) => ({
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
    inSanity: !w.sanityConferenceId.startsWith("chamber:"),
  }));
  const sources = mergeChamberEvents(wsSources, standalone);
  return { isAdmin: false, workspaces, sources };
});

const openSchema = z.object({ sanityConferenceId: z.string().trim().min(1).max(200) });

/** Open (or materialize) the operational workspace for an existing conference or Chamber Set up event. */
export const POST = route(async (request) => {
  const { sanityConferenceId } = await parseBody(request, openSchema);
  const eventTitle = decodeChamberEventId(sanityConferenceId);
  if (eventTitle) {
    const a = await requireDaisOrganizer();
    const available = await listStandaloneChamberEvents(a);
    const hit = available.find((e) => e.eventTitle.toLowerCase() === eventTitle.toLowerCase());
    if (!hit) throw forbidden("You do not have access to this conference setup.");
    const conference = await ensureChamberConferenceForEvent({
      event: hit.eventTitle,
      ownerEmail: a.user.email,
      access: a,
    });
    invalidateAccessCache();
    return { conference };
  }

  const access = await requireAdmin();
  const conference = await openWorkspace(sanityConferenceId, access.user.email);
  return { conference };
});
