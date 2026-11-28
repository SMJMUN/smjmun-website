import { NextResponse } from "next/server";
import { z } from "zod";
import { createHash } from "crypto";
import { db } from "@/lib/db";
import { forbidden, notFound, parseBody, route } from "@/lib/live-command/http";
import { canSeeRoom, normCode, requireOrganizer } from "@/lib/dais/server";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ code: string }> };

async function roomFor(code: string) {
  const row = await db.daisRoom.findUnique({
    where: { code: normCode(code) },
    select: { id: true, ownerEmail: true, conferenceId: true, lcCommitteeId: true },
  });
  if (!row) throw notFound("Session");
  return row;
}

/** The organizer desk thread with this committee's chairs (+ room-wide announcements). */
export const GET = route<Ctx>(async (request, ctx) => {
  const { code } = await ctx.params;
  const a = await requireOrganizer();
  const room = await roomFor(code);
  if (!canSeeRoom(a, room)) throw forbidden("You don't oversee this committee.");
  const after = Math.max(0, Number(new URL(request.url).searchParams.get("after")) || 0);
  const rows = await db.daisMessage.findMany({
    where: { roomId: room.id, thread: { in: ["org", "all"] }, id: { gt: after } },
    orderBy: { id: "desc" },
    take: 200,
    select: { id: true, thread: true, fromKey: true, fromName: true, body: true, createdAt: true },
  });
  return NextResponse.json(
    { msgs: rows.reverse().map((r) => ({ id: r.id, thread: r.thread, fromKey: r.fromKey, fromName: r.fromName, body: r.body, at: r.createdAt.getTime() })) },
    { headers: { "Cache-Control": "no-store" } }
  );
});

const schema = z.object({ body: z.string().trim().min(1).max(2000) });

/** Organizer → chairs. Shows up in the chairs' "Organizer desk" chat with an unread badge. */
export const POST = route<Ctx>(async (request, ctx) => {
  const { code } = await ctx.params;
  const a = await requireOrganizer();
  const body = await parseBody(request, schema);
  const room = await roomFor(code);
  if (!canSeeRoom(a, room)) throw forbidden("You don't oversee this committee.");
  const key = "o:" + createHash("sha256").update(a.user.email.toLowerCase()).digest("hex").slice(0, 12);
  const msg = await db.daisMessage.create({
    data: { roomId: room.id, thread: "org", fromKey: key, fromName: a.user.name ? `${a.user.name} · Organizer` : "Organizer", body: body.body },
    select: { id: true },
  });
  return { id: msg.id, me: key };
});
