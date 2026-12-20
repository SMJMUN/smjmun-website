/**
 * SMJMUN Chamber — a whole recording into the REAL Google Drive: a chair's browser
 * (Chrome's fake microphone) records a short session, the session ends, and the file
 * is fetched back from Drive and decoded. Removes its room, file and folder.
 *   BASE=http://localhost:3100 PW=<dir>/node_modules/playwright-core npx tsx --env-file=.env scripts/chamber-drive-live-e2e.ts
 */
import { createRequire } from "module";
import { db } from "../lib/db";
import { driveEnabled, driveFetch, driveMockDir } from "../lib/dais/drive";

const BASE = process.env.BASE || "http://localhost:3000";
const { chromium } = createRequire(__filename)(process.env.PW || "playwright-core");
const API = "https://www.googleapis.com/drive/v3/files/";
let failed = 0;
const ok = (c: unknown, l: string) => { if (!c) failed++; console.log(c ? "ok  " : "FAIL", l); };

(async () => {
  if (driveMockDir() || !driveEnabled()) throw new Error("Needs the real Google Drive connection");
  const event = "Mic test " + Date.now();
  const b = await chromium.launch({ executablePath: process.env.CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true, args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
  const ctx = await b.newContext({ permissions: ["microphone"], viewport: { width: 1440, height: 900 } });
  const post = async (url: string, data: unknown, token?: string) => {
    const r = await ctx.request.post(BASE + url, { data, headers: token ? { "x-dais-token": token } : {} });
    const j = await r.json();
    if (!r.ok()) throw new Error(`${url} ${r.status()} ${j.error ?? ""}`);
    return j;
  };
  let id = "";
  try {
    const email = process.env.LIVE_COMMAND_ADMIN_EMAILS!.split(",")[0].trim();
    const rc = await post("/api/session/auth/request-code", { email });
    await post("/api/session/auth/verify", { email, code: rc.devCode });
    const { code, token } = await post("/api/dais/rooms", {});
    const row = await db.daisRoom.findUniqueOrThrow({ where: { code }, select: { id: true, chairPassword: true } });
    id = row.id;
    const act = (...actions: object[]) => post(`/api/dais/r/${code}/act`, { actions }, token);
    await act({ type: "committee.set", short: "UNSC", full: "Security Council", icon: "un", topic: "Drive test" }, { type: "chairs.set", chairs: [{ id: "c_a", name: "Asha" }] }, { type: "seats.add", seats: [{ id: "s_India", name: "India" }] });
    await db.$executeRaw`UPDATE "DaisRoom" SET state = jsonb_set(state::jsonb, '{event}', to_jsonb(${event}::text)), version = version + 1 WHERE id = ${id}`;
    const chair = await post(`/api/dais/r/${code}/join`, { kind: "chair", password: row.chairPassword, chairId: "c_a", mode: "moderator" });
    await act({ type: "session.start" }, { type: "att.all", v: "P" }, { type: "session.begin" });
    const p = await ctx.newPage();
    await p.goto(`${BASE}/chamber`);
    await p.evaluate(([k, v]: string[]) => { localStorage.setItem(k, v); localStorage.setItem("smj-dais:tutorial", "1"); }, [`smj-dais:${code}`, JSON.stringify(chair)]);
    await p.goto(`${BASE}/chamber/r/${code}`);
    const until = async (f: () => Promise<unknown>, ms: number) => { for (const t = Date.now(); Date.now() - t < ms; await p.waitForTimeout(1000)) if (await f()) return true; return false; };
    ok(await until(() => db.daisRecording.count({ where: { roomId: id, status: "recording" } }), 60000), "recording starts by itself");
    await p.waitForTimeout(3000);
    const quiet = async () => !/record|google drive/i.test(await p.locator("body").innerText());
    ok(await quiet(), "the chair's console does not mention it");
    const secs = 30;
    await p.waitForTimeout(secs * 1000);
    await act({ type: "session.end" });
    ok(await until(() => db.daisRecording.count({ where: { roomId: id, status: "saved" } }), 90000), "saved by itself when the session ends");
    const rec = await db.daisRecording.findFirstOrThrow({ where: { roomId: id } });
    ok(rec.status === "saved" && rec.driveFileId && rec.driveUrl, "saved with a Drive link");
    const meta = (await (await driveFetch(`${API}${rec.driveFileId}?fields=name,size,parents`)).json()) as { name: string; size: string; parents: string[] };
    console.log("     Drive file:", meta.name, `${Math.round(Number(meta.size) / 1024)} KB`);
    const trail: string[] = [];
    let up: string | undefined = meta.parents[0];
    while (up && trail.length < 4) {
      const f = (await (await driveFetch(`${API}${up}?fields=name,parents`)).json()) as { name: string; parents?: string[] };
      trail.unshift(f.name); up = f.parents?.[0];
      if (f.name === "smjmun") break;
    }
    ok(trail.join("/") === `smjmun/${event}/UNSC/Day 1`, "folder: " + trail.join(" / "));
    const bytes = Buffer.from(await (await driveFetch(`${API}${rec.driveFileId}?alt=media`)).arrayBuffer());
    const heard = await p.evaluate(async (b64: string) => {
      const a = await new AudioContext().decodeAudioData(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer);
      return { secs: a.duration, peak: a.getChannelData(0).reduce((m, v) => Math.max(m, Math.abs(v)), 0) };
    }, bytes.toString("base64"));
    ok(heard.secs > secs - 5 && heard.peak > 0.01, `file from Drive plays: ${heard.secs.toFixed(1)} s, sound level ${heard.peak.toFixed(2)}`);
    ok((await db.daisRecChunk.count({ where: { recordingId: rec.id } })) === 0, "nothing left waiting in the database");

    const recs = (status: string) => db.daisRecording.count({ where: { roomId: id, status } });
    await act({ type: "session.reopen" });
    ok(await until(() => recs("recording"), 60000), "reopening the session starts a new recording");
    await act({ type: "day.set", day: 2 }, { type: "att.all", v: "P" }, { type: "session.begin" });
    ok(await until(async () => (await recs("saved")) === 2 && (await db.daisRecording.count({ where: { roomId: id, day: 2, status: "recording" } })), 90000), "a new day saves the file and starts another");
    await p.waitForTimeout(9000);
    await p.evaluate(() => (window as unknown as { next: { router: { push: (u: string) => void } } }).next.router.push("/chamber"));
    await p.waitForURL(`${BASE}/chamber`);
    await act({ type: "session.end" });
    ok(await until(async () => (await recs("saved")) === 3, 90000), "saved even when the chair had left the console");
    let puts = 0;
    p.on("request", (r: { method: () => string; url: () => string }) => { if (r.method() === "PUT" && r.url().includes("/recording")) puts++; });
    await p.waitForTimeout(12000);
    ok(puts === 0, "the microphone stopped sending");
  } catch (e) {
    failed++; console.error("FAIL", (e as Error).message);
  } finally {
    if (id) await db.daisRoom.delete({ where: { id } });
    const folder = `folder:smjmun/${event}`.toLowerCase();
    const hit = await db.daisDriveItem.findUnique({ where: { key: folder } });
    if (hit) await driveFetch(API + hit.driveId, { method: "DELETE" }).then(() => console.log("     test folder removed from Drive"), (e) => console.log("     could not remove test folder:", e.message));
    await db.daisDriveItem.deleteMany({ where: { key: { startsWith: folder } } });
    await b.close();
  }
  console.log(failed ? `${failed} FAILED` : "all passed");
  process.exit(failed ? 1 : 0);
})();
