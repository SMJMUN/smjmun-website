import { db } from "@/lib/db";
import { route } from "@/lib/live-command/http";
import { liveSummary } from "@/lib/dais/report";
import { migrate } from "@/lib/dais/defaults";
import { canApproveAwards, canBroadcast, requireOrganizer, roomsWhere } from "@/lib/dais/server";
import type { RoomState } from "@/lib/dais/types";

export const dynamic = "force-dynamic";

/**
 * Live overview of every committee room the signed-in organizer / Committee
 * Head can oversee: what is on the floor, who is speaking, days, awards.
 */
export const GET = route(async () => {
  const a = await requireOrganizer();
  const rows = await db.daisRoom.findMany({
    where: roomsWhere(a),
    orderBy: { updatedAt: "desc" },
    take: 200,
    select: { id: true, code: true, title: true, phase: true, ownerEmail: true, conferenceId: true, lcCommitteeId: true, updatedAt: true, state: true },
  });
  const confIds = [...new Set(rows.map((r) => r.conferenceId).filter(Boolean))] as string[];
  const confs = confIds.length ? await db.lcConference.findMany({ where: { id: { in: confIds } }, select: { id: true, title: true } }) : [];
  const confName = new Map(confs.map((c) => [c.id, c.title]));
  // newest organizer-desk message per room (to flag chairs waiting on a reply)
  const ids = rows.map((r) => r.id);
  const lastOrg = ids.length
    ? await db.$queryRaw<{ roomId: string; fromKey: string; fromName: string; body: string; at: Date }[]>`
        SELECT DISTINCT ON ("roomId") "roomId", "fromKey", "fromName", body, "createdAt" AS at
        FROM "DaisMessage" WHERE thread = 'org' AND "roomId" = ANY(${ids}) ORDER BY "roomId", id DESC`
    : [];
  const orgBy = new Map(lastOrg.map((m) => [m.roomId, m]));
  const now = Date.now();
  const rooms = rows.map((r) => {
    const s = migrate(r.state as unknown as RoomState);
    return {
      code: r.code,
      committee: s.committee,
      event: s.event,
      lastOrg: orgBy.has(r.id) ? { fromChair: orgBy.get(r.id)!.fromKey.startsWith("c:"), from: orgBy.get(r.id)!.fromName, body: orgBy.get(r.id)!.body.slice(0, 140), at: orgBy.get(r.id)!.at.getTime() } : null,
      chairs: s.chairs.map((c) => c.name),
      conference: r.conferenceId ? confName.get(r.conferenceId) ?? null : null,
      updatedAt: r.updatedAt.getTime(),
      live: liveSummary(s, now),
      awardNoms: s.awards.status === "submitted" || s.awards.status === "approved" ? s.awards.noms.length : 0,
      canApprove: canApproveAwards(a, r),
      canBroadcast: canBroadcast(a, r),
    };
  });
  return { rooms, now, email: a.user.email, isAdmin: a.isAdmin };
});
