import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { forbidden, notFound, route } from "@/lib/live-command/http";
import { canReadChats, normCode, requireOrganizer } from "@/lib/dais/server";
import type { ChatMsg } from "@/lib/dais/chat";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ code: string }> };

const PAGE = 500;

/**
 * Every conversation in the room, oldest first, for the Secretariat General.
 * Read-only. Committee heads and chairs can open the monitor but not this:
 * it includes direct messages they are not part of.
 */
export const GET = route<Ctx>(async (request, ctx) => {
  const { code } = await ctx.params;
  const a = await requireOrganizer();
  const room = await db.daisRoom.findUnique({ where: { code: normCode(code) }, select: { id: true, conferenceId: true } });
  if (!room) throw notFound("Session");
  if (!canReadChats(a, room)) throw forbidden("Only the Secretariat General can read the committee's chats.");
  const after = Math.max(0, Math.floor(Number(new URL(request.url).searchParams.get("after"))) || 0);
  const rows = await db.daisMessage.findMany({ where: { roomId: room.id, id: { gt: after } }, orderBy: { id: "asc" }, take: PAGE });
  const msgs: ChatMsg[] = rows.map((r) => ({
    id: r.id, thread: r.thread, fromKey: r.fromKey, fromName: r.fromName, body: r.body, gif: r.gif, fileId: r.fileId, fileName: r.fileName, at: r.createdAt.getTime(),
  }));
  return NextResponse.json({ msgs, more: rows.length === PAGE }, { headers: { "Cache-Control": "no-store" } });
});
