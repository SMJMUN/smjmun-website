import { requireCommittee } from "@/lib/live-command/access";
import { forbidden, route } from "@/lib/live-command/http";
import { csvResponse, getCommitteeReport, participationRows } from "@/lib/live-command/reports";

type Ctx = { params: Promise<{ committeeId: string }> };

/** Committee report — Organizer and Committee Heads. */
export const GET = route<Ctx>(async (request, ctx) => {
  const { committeeId } = await ctx.params;
  const c = await requireCommittee(committeeId, "staff");
  if (!c.roles.has("ORGANIZER") && !c.roles.has("COMMITTEE_HEAD")) {
    throw forbidden("Committee reports are available to Organizers and Committee Heads.");
  }
  const report = await getCommitteeReport(committeeId);
  if (new URL(request.url).searchParams.get("format") === "csv") {
    return csvResponse(`${report.committee.name}-participation.csv`, participationRows(report));
  }
  return report;
});
