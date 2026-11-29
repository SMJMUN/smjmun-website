import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { forbidden, notFound, route } from "@/lib/live-command/http";
import { canSeeRoom, normCode, requireOrganizer } from "@/lib/dais/server";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ code: string }> };

/**
 * Organizer listen-in: the room mic's audio segments after `after` (an id).
 * With after=0 only the newest segment is returned, so listening starts live.
 */
export const GET = route<Ctx>(async (request, ctx) => {
  const { code } = await ctx.params;
  const a = await requireOrganizer();
  const rooms = await db.$queryRaw<{ id: string; ownerEmail: string; conferenceId: string | null; lcCommitteeId: string | null; on: string | null; by: string | null }[]>`
    SELECT id, "ownerEmail", "conferenceId", "lcCommitteeId", state->'mic'->>'on' AS on, state->'mic'->>'by' AS by
    FROM "DaisRoom" WHERE code = ${normCode(code)} LIMIT 1`;
  const room = rooms[0];
  if (!room) throw notFound("Session");
  if (!canSeeRoom(a, room)) throw forbidden("You don't oversee this committee.");
  const after = Math.max(0, Number(new URL(request.url).searchParams.get("after")) || 0);
  const segs = after
    ? await db.$queryRaw<{ id: number; mime: string; bytes: Buffer; at: Date }[]>`
        SELECT id, mime, bytes, "createdAt" AS at FROM "DaisAudio" WHERE "roomId" = ${room.id} AND id > ${after} ORDER BY id ASC LIMIT 12`
    : await db.$queryRaw<{ id: number; mime: string; bytes: Buffer; at: Date }[]>`
        SELECT id, mime, bytes, "createdAt" AS at FROM "DaisAudio" WHERE "roomId" = ${room.id} AND "createdAt" > now() - interval '15 seconds' ORDER BY id DESC LIMIT 1`;
  return NextResponse.json(
    {
      on: room.on === "true",
      by: room.by ?? "",
      segments: segs.map((s) => ({ id: s.id, mime: s.mime, at: new Date(s.at).getTime(), data: Buffer.from(s.bytes).toString("base64") })),
      now: Date.now(),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
});
