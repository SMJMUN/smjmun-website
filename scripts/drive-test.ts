// Run: DRIVE_MOCK_DIR=<empty folder> npx tsx --env-file=.env scripts/drive-test.ts
import { existsSync, readdirSync, readFileSync, rmSync } from "fs";
import path from "path";
import { db } from "../lib/db";
import { newRoomState } from "../lib/dais/defaults";
import { finalizeRecording, flushRecording, savePapers, sweepStale, syncRoomRec } from "../lib/dais/drive-save";
import type { RoomRow } from "../lib/dais/server";
const loadRoom = async (code: string) => ({ ...(await db.daisRoom.findUniqueOrThrow({ where: { code } })) } as unknown as RoomRow);

const dir = process.env.DRIVE_MOCK_DIR;
if (!dir) throw new Error("Set DRIVE_MOCK_DIR");
let fails = 0;
const ok = (c: unknown, m: string) => { console.log(c ? "ok  " : "FAIL", m); if (!c) fails++; };

(async () => {
  const conf = await db.lcConference.create({ data: { sanityConferenceId: "drive-test-" + Date.now(), title: "Delhi Test: MUN/2027" } });
  const st = newRoomState();
  st.committee.short = "UNSC"; st.day = 2;
  const file = await db.daisRoom.create({ data: { code: "DRVTST", chairPassword: "0000", ownerEmail: "t@x", conferenceId: conf.id, state: st as never } });
  const f = await db.daisFile.create({ data: { roomId: file.id, name: "dr.pdf", mime: "application/pdf", size: 4, bytes: Buffer.from("%PDF") } });
  st.docs.push({ id: "d1", kind: "dr", code: "DR 1.1", title: "On water", sponsors: [], link: null, file: { id: f.id, name: "dr.pdf", size: 4 }, status: "submitted", by: null, at: 1 } as never);
  st.docs.push({ id: "d2", kind: "wp", code: "WP 1", title: "Link paper", sponsors: [], link: "https://example.com/x", file: null, status: "submitted", by: null, at: 2 } as never);
  await db.daisRoom.update({ where: { id: file.id }, data: { state: st as never } });
  try {
    const rec = await db.daisRecording.create({ data: { roomId: file.id, day: 2, mime: "audio/webm" } });
    for (let i = 0; i < 3; i++) await db.daisRecChunk.create({ data: { recordingId: rec.id, seq: i, bytes: Buffer.from("chunk" + i) } });
    const r = await finalizeRecording(rec.id);
    ok(r.ok, "finalize ok " + (r.error ?? ""));
    const day = path.join(dir, "smjmun", "Delhi Test MUN 2027", "UNSC", "Day 2");
    ok(existsSync(day), "folder smjmun/<conference>/<committee>/Day 2 exists: " + day);
    const rf = existsSync(day) ? readdirSync(day).filter((n) => n.startsWith("Recording")) : [];
    ok(rf.length === 1 && rf[0].endsWith(".webm"), "one recording file: " + rf);
    ok(rf[0] && readFileSync(path.join(day, rf[0]), "utf8") === "chunk0chunk1chunk2", "chunks joined in order");
    ok((await db.daisRecChunk.count({ where: { recordingId: rec.id } })) === 0, "chunks deleted after save");
    ok((await db.daisRecording.findUnique({ where: { id: rec.id } }))?.status === "saved", "status saved");
    ok((await finalizeRecording(rec.id)).ok, "second finalize is a no-op");

    const p1 = await savePapers(await loadRoom("DRVTST"));
    ok(p1.saved === 2 && !p1.failed.length, `papers saved 2 (${JSON.stringify(p1)})`);
    const papers = path.join(day, "Papers");
    ok(existsSync(papers) && readdirSync(papers).length === 2, "Papers folder has 2 files: " + (existsSync(papers) ? readdirSync(papers) : ""));
    const p2 = await savePapers(await loadRoom("DRVTST"));
    ok(p2.saved === 0 && p2.already === 2, "second sync uploads nothing new");
    const cf = await db.daisFile.create({ data: { roomId: file.id, name: "map.png", mime: "image/png", size: 3, bytes: Buffer.from("PNG") } });
    await db.daisMessage.create({ data: { roomId: file.id, thread: "all", fromKey: "s:x", fromName: "India", body: "", fileId: cf.id, fileName: "map.png" } });
    const p3 = await savePapers(await loadRoom("DRVTST"));
    const chatDir = path.join(day, "Chat files");
    const cfs = existsSync(chatDir) ? readdirSync(chatDir) : [];
    ok(p3.saved === 1 && cfs.length === 1 && cfs[0].includes("India (Everyone)") && cfs[0].endsWith("map.png"), "chat file saved in Chat files: " + cfs);
    ok(cfs[0] && readFileSync(path.join(chatDir, cfs[0]), "utf8") === "PNG", "chat file bytes intact");

    const stale = await db.daisRecording.create({ data: { roomId: file.id, day: 2, mime: "audio/webm", lastChunkAt: new Date(Date.now() - 10 * 60_000) } });
    await db.daisRecChunk.create({ data: { recordingId: stale.id, seq: 0, bytes: Buffer.from("zz") } });
    await sweepStale();
    ok((await db.daisRecording.findUnique({ where: { id: stale.id } }))?.status === "saved", "abandoned recording auto-saved");
    const old = await db.daisRecording.create({ data: { roomId: file.id, day: 2, mime: "audio/webm", startedAt: new Date(Date.now() - 5 * 3600_000) } });
    await db.daisRecChunk.create({ data: { recordingId: old.id, seq: 0, bytes: Buffer.from("yy") } });
    await sweepStale();
    ok((await db.daisRecording.findUnique({ where: { id: old.id } }))?.status === "saved", "recording running past the time limit is closed and saved");
    // progressive upload: the file grows in Drive while recording, and ends up byte-exact
    const { randomBytes } = await import("crypto");
    const live = await db.daisRecording.create({ data: { roomId: file.id, day: 2, mime: "audio/webm" } });
    const parts: Buffer[] = [];
    for (let i = 0; i < 13; i++) { const b = randomBytes(100_000); parts.push(b); await db.daisRecChunk.create({ data: { recordingId: live.id, seq: i, bytes: b } }); }
    await flushRecording(live.id);
    const mid = await db.daisRecording.findUnique({ where: { id: live.id } });
    ok(mid?.status === "recording" && (mid.driveSent ?? 0) > 0 && mid.driveSent % (256 * 1024) === 0, "mid-recording flush sent whole 256 KB blocks: " + mid?.driveSent);
    const dayDir = path.join(dir, "smjmun", "Delhi Test MUN 2027", "UNSC", "Day 2");
    const partial = readdirSync(dayDir).filter((n) => n.startsWith("Recording") && n.includes("Day 2")).map((n) => ({ n, size: readFileSync(path.join(dayDir, n)).length })).find((x) => x.size === mid?.driveSent);
    ok(!!partial, "the file already exists in Drive with the sent part, before stop");
    for (let i = 13; i < 15; i++) { const b = randomBytes(50_000); parts.push(b); await db.daisRecChunk.create({ data: { recordingId: live.id, seq: i, bytes: b } }); }
    const fin = await finalizeRecording(live.id);
    ok(fin.ok, "final piece ok " + (fin.error ?? ""));
    ok(partial && Buffer.compare(readFileSync(path.join(dayDir, partial.n)), Buffer.concat(parts)) === 0, "finished file equals everything recorded, in order");
    ok((await db.daisRecChunk.count({ where: { recordingId: live.id } })) === 0, "nothing left waiting");

    // a lost reply: Drive already has the last piece we think is unsent
    const { appendFileSync, statSync } = await import("fs");
    const lost = await db.daisRecording.create({ data: { roomId: file.id, day: 3, mime: "audio/webm" } });
    const big = randomBytes(1_100_000), tail = randomBytes(40_000);
    await db.daisRecChunk.create({ data: { recordingId: lost.id, seq: 0, bytes: big } });
    await flushRecording(lost.id);
    const l1 = await db.daisRecording.findUniqueOrThrow({ where: { id: lost.id } });
    await db.daisRecChunk.create({ data: { recordingId: lost.id, seq: 1, bytes: tail } });
    appendFileSync(l1.driveSession!, big.subarray(l1.driveSent));
    ok((await finalizeRecording(lost.id)).ok && Buffer.compare(readFileSync(l1.driveSession!), Buffer.concat([big, tail])) === 0, "bytes Drive already had are not sent twice");

    // everyone in the room sees that it is recorded
    const flag = async () => (await loadRoom("DRVTST")).state.rec?.on ?? false;
    const v0 = (await loadRoom("DRVTST")).version;
    const shown = await db.daisRecording.create({ data: { roomId: file.id, day: 2, mime: "audio/webm" } });
    await syncRoomRec(file.id);
    ok((await flag()) && (await loadRoom("DRVTST")).version === v0 + 1, "room shows REC while recording");
    await syncRoomRec(file.id);
    ok((await loadRoom("DRVTST")).version === v0 + 1, "no needless room update");
    // Drive refuses: the session file is gone
    await db.daisRecChunk.create({ data: { recordingId: shown.id, seq: 0, bytes: Buffer.from("keep me") } });
    await db.daisRecording.update({ where: { id: shown.id }, data: { driveSession: path.join(dir, "missing", "x") } });
    const bad = await finalizeRecording(shown.id);
    ok(!bad.ok && (await db.daisRecChunk.count({ where: { recordingId: shown.id } })) === 1, "a refused save is reported and keeps the audio");
    ok(!(await flag()), "REC goes off when the recording ends");
    await db.daisRecording.update({ where: { id: shown.id }, data: { driveSession: null } });
    await sweepStale();
    ok((await db.daisRecording.findUniqueOrThrow({ where: { id: shown.id } })).status === "failed", "not retried straight away");
    await db.daisRecording.update({ where: { id: shown.id }, data: { lastChunkAt: new Date(Date.now() - 11 * 60_000) } });
    await sweepStale();
    ok((await db.daisRecording.findUniqueOrThrow({ where: { id: shown.id } })).status === "saved", "retried by itself after 10 minutes");
    const stuck = await db.daisRecording.create({ data: { roomId: file.id, day: 2, mime: "audio/webm", status: "saving", lastChunkAt: new Date(Date.now() - 11 * 60_000) } });
    await db.daisRecChunk.create({ data: { recordingId: stuck.id, seq: 0, bytes: Buffer.from("half") } });
    await sweepStale();
    ok((await db.daisRecording.findUniqueOrThrow({ where: { id: stuck.id } })).status === "saved", "a save the server never finished is picked up");
    // the session ended but the recording did not
    const over = await db.daisRecording.create({ data: { roomId: file.id, day: 2, mime: "audio/webm" } });
    await db.daisRecChunk.create({ data: { recordingId: over.id, seq: 0, bytes: Buffer.from("end") } });
    const isSaved = async () => (await db.daisRecording.findUniqueOrThrow({ where: { id: over.id } })).status === "saved";
    await db.daisRoom.update({ where: { id: file.id }, data: { phase: "ended" } });
    await sweepStale();
    ok(!(await isSaved()), "a session that just ended gets time for its last piece");
    await db.$executeRaw`UPDATE "DaisRoom" SET "updatedAt" = now() - interval '1 minute' WHERE id = ${file.id}`;
    await sweepStale();
    ok(await isSaved(), "then its recording is closed and saved");
    ok(statSync(dir).isDirectory(), "mock folder intact");
  } finally {
    await db.daisRoom.delete({ where: { id: file.id } });
    await db.lcConference.delete({ where: { id: conf.id } });
    await db.daisDriveItem.deleteMany({ where: { OR: [{ key: { startsWith: "paper:" + file.id } }, { key: { startsWith: "chat:" + file.id } }] } });
    rmSync(dir, { recursive: true, force: true });
  }
  console.log(fails ? `${fails} FAILED` : "all passed");
  process.exit(fails ? 1 : 0);
})();
