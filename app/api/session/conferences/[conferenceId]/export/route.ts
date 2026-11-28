import { db } from "@/lib/db";
import { requireOrganizer } from "@/lib/live-command/access";
import { badRequest, notFound, route } from "@/lib/live-command/http";
import { allocationRows, csvResponse, getCommitteeReport, participationRows } from "@/lib/live-command/reports";

type Ctx = { params: Promise<{ conferenceId: string }> };

export const GET = route<Ctx>(async (request, ctx) => {
  const { conferenceId } = await ctx.params;
  await requireOrganizer(conferenceId);
  const conference = await db.lcConference.findUnique({ where: { id: conferenceId } });
  if (!conference) throw notFound("Conference");
  const type = new URL(request.url).searchParams.get("type");
  if (type === "allocations") {
    return csvResponse(`${conference.title}-allocations.csv`, await allocationRows(conferenceId));
  }
  if (type === "participation") {
    const committees = await db.lcCommittee.findMany({ where: { conferenceId }, orderBy: { sortOrder: "asc" } });
    const rows: unknown[][] = [];
    for (const [i, c] of committees.entries()) {
      const r = participationRows(await getCommitteeReport(c.id));
      rows.push(...(i === 0 ? r : r.slice(1)));
    }
    return csvResponse(`${conference.title}-participation.csv`, rows.length ? rows : [["No committees"]]);
  }
  if (type === "summary") {
    const committees = await db.lcCommittee.findMany({ where: { conferenceId }, orderBy: { sortOrder: "asc" } });
    const reports = await Promise.all(committees.map((c) => getCommitteeReport(c.id)));
    return {
      committees: reports.map((r) => ({ ...r.committee, totals: r.totals, sessions: r.sessions.length })),
    };
  }
  throw badRequest("Unknown export type.");
});
