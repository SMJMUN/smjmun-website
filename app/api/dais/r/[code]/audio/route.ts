import { db } from "@/lib/db";
import { badRequest, forbidden, notFound, route, unauthorized } from "@/lib/live-command/http";
import { normCode, tokenFrom, verifyToken } from "@/lib/dais/server";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ code: string }> };

const MAX = 512 * 1024; // a few seconds of Opus is ~10–30 KB
const KEEP_SECONDS = 90;

/**
 * The chair's console uploads one short, self-contained audio segment (a
 * complete WebM/Ogg/MP4 file) every few seconds while the room mic is on.
 * Only chairs can upload, and only while the mic shows as on in the room.
 */
export const POST = route<Ctx>(async (request, ctx) => {
  const { code } = await ctx.params;
  const rows = await db.$queryRaw<{ id: string; on: string | null; status: string | null }[]>`
    SELECT id, state->'mic'->>'on' AS on, NULL AS status FROM "DaisRoom" WHERE code = ${normCode(code)} LIMIT 1`;
  const room = rows[0];
  if (!room) throw notFound("Session");
  const p = verifyToken(tokenFrom(request), room.id);
  if (p.k !== "chair") throw forbidden("Only a chair's console can share the room mic.");
  if (p.o !== 1) {
    const m = await db.$queryRaw<{ status: string | null }[]>`
      SELECT state->'members'->${p.m}->>'status' AS status FROM "DaisRoom" WHERE id = ${room.id}`;
    if (m[0]?.status === "out") throw unauthorized();
  }
  if (room.on !== "true") throw badRequest("The room mic is off.");
  const mime = (request.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (!/^audio\/(webm|ogg|mp4|aac|mpeg)$/.test(mime)) throw badRequest("Send audio (WebM, Ogg or MP4).");
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (!bytes.length) throw badRequest("Empty segment.");
  if (bytes.length > MAX) throw badRequest("Segment too large.");
  const ins = await db.$queryRaw<{ id: number }[]>`
    INSERT INTO "DaisAudio" ("roomId", mime, bytes) VALUES (${room.id}, ${mime}, ${Buffer.from(bytes)}) RETURNING id`;
  // prune old segments (cheap: indexed by room)
  await db.$executeRaw`DELETE FROM "DaisAudio" WHERE "roomId" = ${room.id} AND "createdAt" < now() - make_interval(secs => ${KEEP_SECONDS})`;
  return { id: ins[0].id };
});
