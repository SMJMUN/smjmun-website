import { db } from "@/lib/db";
import { matchPreference } from "./organizer";

/** Full organizer dashboard payload for one conference. */
export async function getOrganizerDashboard(conferenceId: string) {
  // Everything in ONE parallel batch (one network round trip on warm connections).
  const [conference, committees, participants, staff, issues, activity, regGroups] = await Promise.all([
    db.lcConference.findUniqueOrThrow({ where: { id: conferenceId } }),
    db.lcCommittee.findMany({
      where: { conferenceId },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    }),
    db.lcParticipant.findMany({
      where: { conferenceId },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    }),
    db.lcStaffAssignment.findMany({
      where: { conferenceId },
      orderBy: [{ role: "asc" }, { email: "asc" }],
    }),
    db.lcIssue.findMany({
      where: { conferenceId },
      orderBy: { createdAt: "desc" },
      take: 200,
    }),
    db.lcActivity.findMany({
      where: { conferenceId },
      orderBy: { createdAt: "desc" },
      take: 150,
    }),
    db.$queryRaw<{ status: string; n: number }[]>`
      SELECT r.status::text AS status, count(*)::int AS n
        FROM "Registration" r
        JOIN "LcConference" c ON c."sanityConferenceId" = r."conferenceId"
       WHERE c.id = ${conferenceId}
       GROUP BY r.status`,
  ]);

  const registrationsByStatus: Record<string, number> = {};
  for (const g of regGroups) registrationsByStatus[g.status] = g.n;

  // ── Demand: preference vs capacity ──
  const pool = participants.filter((p) => p.eligibility !== "EXCLUDED" && p.category !== "PRESS");
  const demand = committees.map((c) => ({
    committeeId: c.id,
    name: c.name,
    capacity: c.capacity,
    preferred: 0,
    allocated: participants.filter((p) => p.committeeId === c.id).length,
    withPortfolio: participants.filter((p) => p.committeeId === c.id && p.portfolio).length,
    portfolioCount: c.portfolios.length,
  }));
  const demandIndex = new Map(demand.map((d) => [d.committeeId, d]));
  const unmatched = new Map<string, number>();
  let noPreference = 0;
  for (const p of pool) {
    if (!p.committeePreference?.trim()) {
      noPreference++;
      continue;
    }
    const c = matchPreference(p.committeePreference, committees);
    if (c) demandIndex.get(c.id)!.preferred++;
    else {
      const key = p.committeePreference.trim();
      unmatched.set(key, (unmatched.get(key) ?? 0) + 1);
    }
  }
  const demandRows = demand.map((d) => ({
    ...d,
    state:
      d.preferred > d.capacity
        ? ("OVERSUBSCRIBED" as const)
        : d.preferred < Math.ceil(d.capacity * 0.5)
          ? ("UNDERFILLED" as const)
          : ("BALANCED" as const),
  }));

  // ── Summary ──
  const eligible = participants.filter((p) => p.eligibility === "ELIGIBLE");
  const summary = {
    imported: participants.filter((p) => p.registrationId).length,
    total: participants.length,
    eligible: eligible.length,
    review: participants.filter((p) => p.eligibility === "REVIEW").length,
    excluded: participants.filter((p) => p.eligibility === "EXCLUDED").length,
    allocated: participants.filter((p) => p.committeeId).length,
    unassigned: eligible.filter((p) => !p.committeeId && p.category !== "PRESS").length,
    missingPortfolio: participants.filter((p) => p.committeeId && !p.portfolio).length,
    vip: participants.filter((p) => p.category === "VIP").length,
    complimentary: participants.filter((p) => p.category === "COMPLIMENTARY").length,
    press: participants.filter((p) => p.category === "PRESS").length,
    capacity: committees.reduce((a, c) => a + c.capacity, 0),
    committees: committees.length,
    committeesWithoutChair: committees.filter(
      (c) => !staff.some((s) => s.role === "CHAIRPERSON" && s.committeeId === c.id)
    ).length,
    committeesWithoutHead: committees.filter(
      (c) => !staff.some((s) => s.role === "COMMITTEE_HEAD" && s.committeeId === c.id)
    ).length,
    openIssues: issues.filter((i) => !i.resolvedAt).length,
    registrationsByStatus,
    noPreference,
    unmatchedPreferences: [...unmatched.entries()].map(([preference, count]) => ({ preference, count })),
  };

  return {
    conference,
    committees,
    participants,
    staff,
    issues,
    activity,
    demand: demandRows,
    summary,
  };
}

export type OrganizerDashboard = Awaited<ReturnType<typeof getOrganizerDashboard>>;
