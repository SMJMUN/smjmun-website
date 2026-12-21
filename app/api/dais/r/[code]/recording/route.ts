import { after } from "next/server";
import { db } from "@/lib/db";
import { badRequest, route } from "@/lib/live-command/http";
import { chairRoom } from "@/lib/dais/chair-auth";
import { driveEnabled } from "@/lib/dais/drive";
import { savePapers, endedRoom, finalizeRecording, flushRecording, maxRecordingMs, sweepNowAndThen, syncRoomRec } from "@/lib/dais/drive-save";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
type Ctx = { params: Promise<{ code: string }> };

const MAX_CHUNK = 2 * 1024 * 1024; // ~10 s of 32 kbps Opus is ~40 KB
const MAX_CHUNKS = 12 * 3600 / 4; // far above any allowed recording length

/** The room's recordings (newest first), for the console's status chip. */
export const GET = route<Ctx>(async (request, ctx) => {
  const room = await chairRoom(request, (await ctx.params).code);
  const rows = await db.daisRecording.findMany({ where: { roomId: room.id }, orderBy: { startedAt: "desc" }, take: 20, select: { id: true, day: true, status: true, startedAt: true, driveUrl: true, error: true } });
  const active = await db.daisRecording.count({ where: { roomId: room.id, status: "recording", lastChunkAt: { gt: new Date(Date.now() - 20_000) } } });
  return { enabled: driveEnabled(), active: active > 0, recordings: rows };
});

/** { action: "start", mime } → { id }   |   { action: "stop", id } → saves to Drive. */
export const POST = route<Ctx>(async (request, ctx) => {
  const room = await chairRoom(request, (await ctx.params).code);
  if (!driveEnabled()) throw badRequest("Google Drive is not connected yet, so recordings cannot be saved. Ask the site admin to set it up.");
  const body = (await request.json().catch(() => ({}))) as { action?: string; mime?: string; id?: string };
  if (body.action === "start") {
    if (room.state.phase === "ended") throw badRequest("This session has ended.");
    const mime = String(body.mime ?? "").split(";")[0].trim().toLowerCase();
    if (!/^audio\/(webm|ogg|mp4|aac)$/.test(mime)) throw badRequest("Send audio (WebM, Ogg or MP4).");
    const rec = await db.daisRecording.create({ data: { roomId: room.id, day: room.state.day, mime } });
    await syncRoomRec(room.id);
    after(sweepNowAndThen);
    return { id: rec.id, maxSecs: Math.floor(maxRecordingMs() / 1000) };
  }
  if (body.action === "stop") {
    const rec = await db.daisRecording.findFirst({ where: { id: String(body.id ?? ""), roomId: room.id }, select: { id: true } });
    if (!rec) throw badRequest("Unknown recording.");
    const r = await finalizeRecording(rec.id);
    await savePapers(room).catch(() => {}); // catch up on any paper or chat file that did not reach Drive earlier
    return r;
  }
  throw badRequest("Unknown action.");
});

/** One chunk of the continuous recording. ?id=<recording>&seq=<n> */
export const PUT = route<Ctx>(async (request, ctx) => {
  const room = await chairRoom(request, (await ctx.params).code);
  const url = new URL(request.url);
  const seq = Number(url.searchParams.get("seq"));
  if (!Number.isInteger(seq) || seq < 0 || seq > MAX_CHUNKS) throw badRequest("Bad chunk number.");
  const rec = await db.daisRecording.findFirst({ where: { id: url.searchParams.get("id") ?? "", roomId: room.id, status: "recording" }, select: { id: true, startedAt: true, flushedSeq: true } });
  if (!rec) throw badRequest("This recording has already ended.");
  if (Date.now() - rec.startedAt.getTime() > maxRecordingMs() + 60_000) {
    await finalizeRecording(rec.id);
    throw badRequest("This recording reached its time limit and has already ended.");
  }
  after(sweepNowAndThen);
  if (seq <= rec.flushedSeq) return { ok: true }; // a retry of a piece already in Drive
  const bytes = Buffer.from(await request.arrayBuffer());
  if (!bytes.length) throw badRequest("Empty chunk.");
  if (bytes.length > MAX_CHUNK) throw badRequest("Chunk too large.");
  await db.daisRecChunk.upsert({ where: { recordingId_seq: { recordingId: rec.id, seq } }, create: { recordingId: rec.id, seq, bytes }, update: { bytes } });
  await db.daisRecording.update({ where: { id: rec.id }, data: { lastChunkAt: new Date() } });
  if (room.state.phase === "ended") {
    // The console did not stop by itself (another page was opened, say). Ask it to, so its last
    // piece still arrives; if it keeps sending past the grace period, close the recording here.
    const overdue = await db.daisRoom.count({ where: { id: room.id, ...endedRoom() } });
    if (overdue) after(() => finalizeRecording(rec.id));
    return { ok: true, stop: true };
  }
  after(() => flushRecording(rec.id));
  return { ok: true };
});
