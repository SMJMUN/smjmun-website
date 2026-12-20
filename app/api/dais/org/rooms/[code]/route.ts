import { NextResponse } from "next/server";
import { forbidden, route } from "@/lib/live-command/http";
import { db } from "@/lib/db";
import { canApproveAwards, canManageRoom, canReadChats, canSeeRoom, loadRoom, presence, requireOrganizer } from "@/lib/dais/server";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ code: string }> };

/**
 * Full room state for the organizer's report and awards review (chair view).
 * ?people=1 adds the allocated delegates' names and schools from SMJ Live
 * Command (for certificates) when the room was imported from a committee.
 */
export const GET = route<Ctx>(async (request, ctx) => {
  const { code } = await ctx.params;
  const a = await requireOrganizer();
  const room = await loadRoom(code);
  if (!canSeeRoom(a, room)) throw forbidden("You don't oversee this committee.");
  let people: { portfolio: string; name: string; institution: string | null }[] | undefined;
  if (new URL(request.url).searchParams.get("people") === "1" && room.lcCommitteeId) {
    const rows = await db.lcParticipant.findMany({
      where: { committeeId: room.lcCommitteeId, portfolio: { not: null }, eligibility: { not: "EXCLUDED" } },
      select: { portfolio: true, firstName: true, lastName: true, institution: true },
      take: 500,
    });
    people = rows.map((r) => ({ portfolio: r.portfolio!, name: `${r.firstName} ${r.lastName}`.trim(), institution: r.institution }));
  }
  const online = new URL(request.url).searchParams.get("presence") === "1" ? await presence(room.id) : undefined;
  return NextResponse.json(
    { code: room.code, chairPassword: room.chairPassword, state: room.state, v: room.version, now: Date.now(), canApprove: canApproveAwards(a, room), canReadChats: canReadChats(a, room), canManage: canManageRoom(a, room.ownerEmail), viewer: a.user.name || a.user.email, people, presence: online },
    { headers: { "Cache-Control": "no-store" } }
  );
});

/** Delete a committee room (its chat, files and audio go with it). */
export const DELETE = route<Ctx>(async (_request, ctx) => {
  const { code } = await ctx.params;
  const a = await requireOrganizer();
  const room = await loadRoom(code);
  if (!canManageRoom(a, room.ownerEmail)) throw forbidden("Only the organizer who created this committee can delete it.");
  await db.daisRoom.delete({ where: { id: room.id } });
  return { ok: true };
});
