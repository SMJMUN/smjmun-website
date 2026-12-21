import { db } from "@/lib/db";
import type { RoomRow } from "./server";
import { DRIVE_BLOCK, cleanName, driveEnabled, ensurePath, sendRange, startResumable, uploadFile, uploadStatus, type Uploaded } from "./drive";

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

/**
 * Mirror "this room is being recorded" into the room's state, so every device
 * in the room (delegates included) shows it. Bumping `version` makes a
 * concurrent action re-apply on top, exactly like any other change.
 */
export async function syncRoomRec(roomId: string) {
  const on = (await db.daisRecording.count({ where: { roomId, status: "recording" } })) > 0;
  const rec = JSON.stringify({ on, at: Date.now() });
  await db.$executeRaw`
    UPDATE "DaisRoom" SET state = jsonb_set(state::jsonb, '{rec}', ${rec}::jsonb), version = version + 1
    WHERE id = ${roomId} AND COALESCE(state->'rec'->>'on', 'false') <> ${String(on)}`;
}

function recName(rec: { startedAt: Date; day: number; mime: string }, committee: string) {
  const when = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short", hour12: false }).format(rec.startedAt).replace(/:/g, "-");
  return `Recording - ${cleanName(committee || "Committee")} - Day ${rec.day} - ${when}.${extOf(rec.mime)}`;
}

/**
 * While a recording runs, push what has piled up to Drive in 256 KB blocks, so
 * little is left to send at the end. Called after each chunk.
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
    const has = (rec.driveSession ? await uploadStatus(session) : { received: 0 }).received - rec.driveSent;
    if (has < 0) throw new Error("Drive is missing part of this recording.");
    const sent = has < n ? await sendRange(session, buf.subarray(has, n), rec.driveSent + has, null) : { received: rec.driveSent + has };
    const took = sent.received - rec.driveSent; // Drive may keep less than we sent
    if (took <= 0 || took > buf.length) throw new Error("Drive did not accept the recording piece.");
    const last = chunks[chunks.length - 1].seq;
    const rest = buf.subarray(took);
    await db.$transaction([
      db.daisRecChunk.deleteMany({ where: { recordingId: id, seq: { lte: last } } }),
      ...(rest.length ? [db.daisRecChunk.create({ data: { recordingId: id, seq: last, bytes: rest } })] : []),
      db.daisRecording.update({ where: { id }, data: { driveSent: { increment: took }, flushedSeq: last, error: null } }),
    ]);
  } catch (e) {
    await db.daisRecording.update({ where: { id }, data: { error: (e as Error).message.slice(0, 300) } }).catch(() => {});
  } finally {
    await unlock(id);
  }
}

/** Finish a recording: send what is left and mark it saved. Chunks are kept until it works. */
export async function finalizeRecording(id: string): Promise<{ ok: boolean; error?: string }> {
  const got = await db.daisRecording.updateMany({ where: { id, status: { in: ["recording", "failed"] } }, data: { status: "saving", error: null, lastChunkAt: new Date() } });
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
    if (rec.driveSession) {
      const st = await uploadStatus(rec.driveSession);
      const has = st.received - rec.driveSent;
      if (has < 0) throw new Error("Drive is missing part of this recording.");
      up = st.file ?? (await sendRange(rec.driveSession, bytes.subarray(has), rec.driveSent + has, rec.driveSent + bytes.length)).file;
    } else {
      const folder = await ensurePath(await folderPartsFor(room, rec.day));
      up = await uploadFile(folder, recName(rec, room.state.committee.short), rec.mime.split(";")[0], bytes);
    }
    if (!up) throw new Error("Drive did not confirm the file.");
    await db.daisRecording.update({ where: { id }, data: { status: "saved", driveFileId: up.id, driveUrl: up.url } });
    await db.daisRecChunk.deleteMany({ where: { recordingId: id } });
    return { ok: true };
  } catch (e) {
    const error = (e as Error).message.slice(0, 300);
    await db.daisRecording.update({ where: { id }, data: { status: "failed", error, lastChunkAt: new Date() } }).catch(() => {});
    return { ok: false, error };
  } finally {
    if (locked) await unlock(id);
    const r = await db.daisRecording.findUnique({ where: { id }, select: { roomId: true } }).catch(() => null);
    if (r) await syncRoomRec(r.roomId).catch(() => {});
  }
}

/** A room whose session ended long enough ago that its console had time to send the last piece. */
export const endedRoom = () => ({ phase: "ended", updatedAt: { lt: new Date(Date.now() - 30_000) } });

const RETRY_MS = 10 * 60_000;
const RETRY_FOR_MS = 7 * 24 * 3600_000; // Drive keeps an unfinished upload for a week
/** A failed recording that still has audio to send. */
export const RETRYABLE = { status: "failed", OR: [{ driveSent: { gt: 0 } }, { chunks: { some: {} } }] };

/**
 * Save what nobody finished: the laptop vanished (closed lid, lost Wi-Fi), the
 * session ended but the recording did not, the server stopped halfway, or Drive refused earlier (tried again every 10 minutes).
 * `lastChunkAt` doubles as "last tried" once a recording is no longer running.
 */
export async function sweepStale(max = 2) {
  if (!driveEnabled()) return;
  const now = Date.now(), before = (ms: number) => ({ lt: new Date(now - ms) });
  await db.daisRecording.updateMany({ where: { status: "saving", lastChunkAt: before(STALE_MS) }, data: { status: "failed", error: "The save was interrupted." } });
  const stale = await db.daisRecording.findMany({
    where: { OR: [
      { status: "recording", OR: [{ lastChunkAt: before(STALE_MS) }, { startedAt: before(maxRecordingMs() + 2 * 60_000) }, { room: endedRoom() }] },
      { AND: [RETRYABLE, { lastChunkAt: before(RETRY_MS), startedAt: { gt: new Date(now - RETRY_FOR_MS) } }] },
    ] },
    orderBy: { lastChunkAt: "asc" }, select: { id: true }, take: max,
  });
  for (const s of stale) await finalizeRecording(s.id);
}

let lastSweep = 0;
/** sweepStale at most once a minute per server. Called from the screens' polling, so any open Chamber page gets recordings saved. */
export async function sweepNowAndThen() {
  if (Date.now() - lastSweep < 60_000) return;
  lastSweep = Date.now();
  await sweepStale().catch((e) => console.error("recording sweep:", (e as Error).message));
}

type SaveItem = { key: string; name: string; file: string | null; text: string | null };
type SaveResult = { saved: number; already: number; failed: string[] };

/** Upload each item once (claimed by its key in DaisDriveItem); re-running only adds new ones. */
async function uploadItems(room: RoomRow, folderParts: string[], items: SaveItem[], out: SaveResult) {
  if (!items.length) return;
  let folder: string | null = null;
  for (const it of items) {
    if (await db.daisDriveItem.findUnique({ where: { key: it.key }, select: { key: true } })) { out.already++; continue; }
    // claim the item first so two requests at once cannot upload it twice
    const claimed = await db.daisDriveItem.create({ data: { key: it.key, driveId: "pending" } }).then(() => true, () => false);
    if (!claimed) { out.already++; continue; }
    try {
      let mime = "text/plain", bytes: Buffer;
      if (it.file) {
        const f = await db.daisFile.findFirst({ where: { id: it.file, roomId: room.id } });
        if (!f) throw new Error("file missing");
        mime = f.mime; bytes = Buffer.from(f.bytes);
      } else bytes = Buffer.from(it.text!, "utf8");
      folder ??= await ensurePath(folderParts); // only make the folder when something goes in it
      const up = await uploadFile(folder, it.name, mime, bytes);
      await db.daisDriveItem.update({ where: { key: it.key }, data: { driveId: up.id, url: up.url } });
      out.saved++;
    } catch (e) {
      await db.daisDriveItem.delete({ where: { key: it.key } }).catch(() => {});
      out.failed.push(`${it.name}: ${(e as Error).message}`);
    }
  }
}

function threadLabel(room: RoomRow, thread: string) {
  if (thread === "all") return "Everyone";
  if (thread === "org") return "Organizers";
  if (thread.startsWith("dais:")) return "To the dais";
  if (thread.startsWith("g:")) return `Group ${room.state.groups.find((g) => g.id === thread.slice(2))?.name ?? ""}`.trim();
  return "Private";
}

/**
 * Put the room's papers (uploaded drafts, finals, linked documents) in
 * Day N / Papers, and files sent in chat in Day N / Chat files.
 */
export async function savePapers(room: RoomRow): Promise<SaveResult> {
  const out: SaveResult = { saved: 0, already: 0, failed: [] };
  const papers: SaveItem[] = [];
  for (const d of room.state.docs) {
    const base = cleanName(`${d.code} - ${d.title}`);
    const key = (variant: string, file: string | null) => `paper:${room.id}:${d.id}:${variant}:${file ?? "link"}`;
    if (d.file) papers.push({ key: key("orig", d.file.id), name: `${base} - ${d.file.name}`, file: d.file.id, text: null });
    else if (d.link) papers.push({ key: key("orig", null), name: `${base} (link).txt`, file: null, text: `${d.title}\n${d.link}\n` });
    if (d.final?.file) papers.push({ key: key("final", d.final.file.id), name: `${base} - FINAL - ${d.final.file.name}`, file: d.final.file.id, text: null });
    else if (d.final?.link) papers.push({ key: key("final", null), name: `${base} - FINAL (link).txt`, file: null, text: `${d.title} (final)\n${d.final.link}\n` });
  }
  await uploadItems(room, await folderPartsFor(room, room.state.day, "Papers"), papers, out);

  const msgs = await db.daisMessage.findMany({
    where: { roomId: room.id, fileId: { not: null } },
    select: { fileId: true, fileName: true, fromName: true, thread: true, createdAt: true },
    orderBy: { createdAt: "asc" },
  });
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", timeStyle: "short", hour12: false });
  const chat: SaveItem[] = msgs.map((m) => ({
    key: `chat:${room.id}:${m.fileId}`,
    // the prefix is cut to fit, never the file name, so the extension survives
    name: `${cleanName(`${time.format(m.createdAt).replace(/:/g, "-")} - ${m.fromName} (${threadLabel(room, m.thread)})`)} - ${cleanName(m.fileName ?? "", "file")}`,
    file: m.fileId,
    text: null,
  }));
  await uploadItems(room, await folderPartsFor(room, room.state.day, "Chat files"), chat, out);
  return out;
}
