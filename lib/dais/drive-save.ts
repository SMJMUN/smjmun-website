import { db } from "@/lib/db";
import type { RoomRow } from "./server";
import { DRIVE_BLOCK, cleanName, driveEnabled, ensurePath, sendRange, startResumable, uploadFile, type Uploaded } from "./drive";

/** smjmun / <conference> / <committee> / Day N  (names are read at save time). */
export async function folderPartsFor(room: Pick<RoomRow, "conferenceId" | "state">, day: number, ...extra: string[]) {
  let conf = "";
  if (room.conferenceId) {
    const c = await db.lcConference.findUnique({ where: { id: room.conferenceId }, select: { title: true } });
    conf = c?.title ?? "";
  }
  conf = conf || room.state.event || "Unassigned conference";
  const committee = room.state.committee.short || room.state.committee.full || "Committee";
  return [conf, committee, `Day ${Math.max(1, day)}`, ...extra];
}

const STALE_MS = 3 * 60_000;
/** A recording nobody stopped is closed and saved after this long (DAIS_MAX_RECORDING_HOURS, default 4). */
export const maxRecordingMs = () => Math.min(12, Math.max(0.5, Number(process.env.DAIS_MAX_RECORDING_HOURS) || 4)) * 3600_000;
const extOf = (mime: string) => (/ogg/.test(mime) ? "ogg" : /mp4|aac/.test(mime) ? "m4a" : "webm");

const FLUSH_AT = 1024 * 1024; // push to Drive whenever ~1 MB (about 4 minutes) is waiting
const ROOM_SEL = { id: true, code: true, chairPassword: true, ownerEmail: true, conferenceId: true, lcCommitteeId: true, version: true, state: true, updatedAt: true } as const;

async function takeLock(id: string, wait = false) {
  for (let i = 0; i < (wait ? 40 : 1); i++) {
    const r = await db.daisRecording.updateMany({ where: { id, OR: [{ busyAt: null }, { busyAt: { lt: new Date(Date.now() - 120_000) } }] }, data: { busyAt: new Date() } });
    if (r.count === 1) return true;
    await new Promise((x) => setTimeout(x, 500));
  }
  return false;
}
const unlock = (id: string) => db.daisRecording.update({ where: { id }, data: { busyAt: null } }).catch(() => {});

function recName(rec: { startedAt: Date; day: number; mime: string }, committee: string) {
  const when = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short", hour12: false }).format(rec.startedAt).replace(/:/g, "-");
  return `Recording - ${cleanName(committee || "Committee")} - Day ${rec.day} - ${when}.${extOf(rec.mime)}`;
}

/**
 * While a recording runs, push what has piled up to Drive in 256 KB blocks, so
 * the file grows there and little is lost if the laptop dies. Called after each chunk.
 */
export async function flushRecording(id: string) {
  if (!(await takeLock(id))) return;
  try {
    const rec = await db.daisRecording.findUnique({ where: { id }, include: { room: { select: ROOM_SEL } } });
    if (!rec || rec.status !== "recording") return;
    const chunks = await db.daisRecChunk.findMany({ where: { recordingId: id }, orderBy: { seq: "asc" } });
    if (chunks.reduce((n, c) => n + c.bytes.length, 0) < FLUSH_AT) return;
    const buf = Buffer.concat(chunks.map((c) => Buffer.from(c.bytes)));
    const n = Math.floor(buf.length / DRIVE_BLOCK) * DRIVE_BLOCK;
    const room = { ...rec.room, state: rec.room.state as unknown as RoomRow["state"] };
    let session = rec.driveSession;
    if (!session) {
      const folder = await ensurePath(await folderPartsFor(room, rec.day));
      session = await startResumable(folder, recName(rec, room.state.committee.short), rec.mime.split(";")[0]);
      await db.daisRecording.update({ where: { id }, data: { driveSession: session } });
    }
    await sendRange(session, buf.subarray(0, n), rec.driveSent, null);
    const last = chunks[chunks.length - 1].seq;
    const rest = buf.subarray(n);
    await db.$transaction([
      db.daisRecChunk.deleteMany({ where: { recordingId: id, seq: { lte: last } } }),
      ...(rest.length ? [db.daisRecChunk.create({ data: { recordingId: id, seq: last, bytes: rest } })] : []),
      db.daisRecording.update({ where: { id }, data: { driveSent: { increment: n }, flushedSeq: last, error: null } }),
    ]);
  } catch (e) {
    await db.daisRecording.update({ where: { id }, data: { error: (e as Error).message.slice(0, 300) } }).catch(() => {});
  } finally {
    await unlock(id);
  }
}

/** Finish a recording: send what is left and mark it saved. Chunks are kept until it works. */
export async function finalizeRecording(id: string): Promise<{ ok: boolean; error?: string }> {
  const got = await db.daisRecording.updateMany({ where: { id, status: { in: ["recording", "failed"] } }, data: { status: "saving", error: null } });
  if (!got.count) return { ok: true };
  const locked = await takeLock(id, true);
  try {
    if (!locked) throw new Error("Another save is still running.");
    const rec = await db.daisRecording.findUniqueOrThrow({ where: { id }, include: { room: { select: ROOM_SEL } } });
    const chunks = await db.daisRecChunk.findMany({ where: { recordingId: id }, orderBy: { seq: "asc" }, select: { bytes: true } });
    if (!chunks.length && !rec.driveSent) {
      await db.daisRecording.update({ where: { id }, data: { status: "failed", error: "Nothing was recorded." } });
      return { ok: false, error: "Nothing was recorded." };
    }
    const bytes = Buffer.concat(chunks.map((c) => Buffer.from(c.bytes)));
    const room = { ...rec.room, state: rec.room.state as unknown as RoomRow["state"] };
    let up: Uploaded | null;
    if (rec.driveSession) up = await sendRange(rec.driveSession, bytes, rec.driveSent, rec.driveSent + bytes.length);
    else {
      const folder = await ensurePath(await folderPartsFor(room, rec.day));
      up = await uploadFile(folder, recName(rec, room.state.committee.short), rec.mime.split(";")[0], bytes);
    }
    if (!up) throw new Error("Drive did not confirm the file.");
    await db.daisRecording.update({ where: { id }, data: { status: "saved", driveFileId: up.id, driveUrl: up.url } });
    await db.daisRecChunk.deleteMany({ where: { recordingId: id } });
    return { ok: true };
  } catch (e) {
    const error = (e as Error).message.slice(0, 300);
    await db.daisRecording.update({ where: { id }, data: { status: "failed", error } }).catch(() => {});
    return { ok: false, error };
  } finally {
    if (locked) await unlock(id);
  }
}

/** Recordings whose laptop vanished (closed lid, lost Wi-Fi): save what we have. */
export async function sweepStale(max = 2) {
  if (!driveEnabled()) return;
  const stale = await db.daisRecording.findMany({
    where: { status: "recording", OR: [{ lastChunkAt: { lt: new Date(Date.now() - STALE_MS) } }, { startedAt: { lt: new Date(Date.now() - maxRecordingMs() - 2 * 60_000) } }] },
    select: { id: true }, take: max,
  });
  for (const s of stale) await finalizeRecording(s.id);
}

/**
 * Put the room's papers (uploaded drafts, finals, linked documents) in
 * Day N / Papers. Each one is uploaded once; re-running only adds new ones.
 */
export async function savePapers(room: RoomRow): Promise<{ saved: number; already: number; failed: string[] }> {
  const out = { saved: 0, already: 0, failed: [] as string[] };
  const folder = await ensurePath(await folderPartsFor(room, room.state.day, "Papers"));
  const items: { variant: string; docId: string; name: string; file: string | null; text: string | null }[] = [];
  for (const d of room.state.docs) {
    const base = cleanName(`${d.code} - ${d.title}`);
    if (d.file) items.push({ variant: "orig", docId: d.id, name: `${base} - ${d.file.name}`, file: d.file.id, text: null });
    else if (d.link) items.push({ variant: "orig", docId: d.id, name: `${base} (link).txt`, file: null, text: `${d.title}\n${d.link}\n` });
    if (d.final?.file) items.push({ variant: "final", docId: d.id, name: `${base} - FINAL - ${d.final.file.name}`, file: d.final.file.id, text: null });
    else if (d.final?.link) items.push({ variant: "final", docId: d.id, name: `${base} - FINAL (link).txt`, file: null, text: `${d.title} (final)\n${d.final.link}\n` });
  }
  for (const it of items) {
    const key = `paper:${room.id}:${it.docId}:${it.variant}:${it.file ?? "link"}`;
    // claim the paper first so two submissions at once cannot upload it twice
    const claimed = await db.daisDriveItem.create({ data: { key, driveId: "pending" } }).then(() => true, () => false);
    if (!claimed) { out.already++; continue; }
    try {
      let mime = "text/plain", bytes: Buffer;
      if (it.file) {
        const f = await db.daisFile.findFirst({ where: { id: it.file, roomId: room.id } });
        if (!f) throw new Error("file missing");
        mime = f.mime; bytes = Buffer.from(f.bytes);
      } else bytes = Buffer.from(it.text!, "utf8");
      const up = await uploadFile(folder, it.name, mime, bytes);
      await db.daisDriveItem.update({ where: { key }, data: { driveId: up.id, url: up.url } });
      out.saved++;
    } catch (e) {
      await db.daisDriveItem.delete({ where: { key } }).catch(() => {});
      out.failed.push(`${it.name}: ${(e as Error).message}`);
    }
  }
  return out;
}
