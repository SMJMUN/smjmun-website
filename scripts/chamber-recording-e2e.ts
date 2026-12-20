/**
 * SMJMUN Chamber — what people see about session recording while Google Drive is
 * NOT connected: a quiet chair console, the delegates' REC badge + notice, the desk's Recordings list.
 * Needs a dev server on BASE (same setup as chamber-e2e.mjs), Chrome and
 * playwright-core (set PW to its folder). Uses its own room and deletes it.
 *   BASE=http://localhost:3100 PW=<dir>/node_modules/playwright-core npx tsx --env-file=.env scripts/chamber-recording-e2e.ts
 */
import path from "path";
import { createRequire } from "module";
import { db } from "../lib/db";
import { syncRoomRec } from "../lib/dais/drive-save";

const BASE = process.env.BASE || "http://localhost:3000";
const SHOTS = process.env.SHOTS || "";
const { chromium } = createRequire(__filename)(process.env.PW || "playwright-core");
let failed = 0;
const ok = (c: unknown, l: string) => { if (!c) failed++; console.log(c ? "ok  " : "FAIL", l); };

(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
  const desk = await b.newContext({ viewport: { width: 1440, height: 900 } });
  const chairCtx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  const phone = await b.newContext({ viewport: { width: 390, height: 800 } });
  const errors: string[] = [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const post = async (c: any, url: string, data: unknown, token?: string) => {
    const r = await c.request.post(BASE + url, { data, headers: token ? { "x-dais-token": token } : {} });
    const j = await r.json();
    if (!r.ok()) throw new Error(`${url} ${r.status()} ${j.error ?? ""}`);
    return j;
  };
  let id = "";
  try {
    const email = process.env.LIVE_COMMAND_ADMIN_EMAILS!.split(",")[0].trim();
    const rc = await post(desk, "/api/session/auth/request-code", { email });
    await post(desk, "/api/session/auth/verify", { email, code: rc.devCode });
    const { code, token } = await post(desk, "/api/dais/rooms", {});
    const row = await db.daisRoom.findUniqueOrThrow({ where: { code }, select: { id: true, chairPassword: true } });
    id = row.id;
    const R = `/api/dais/r/${code}`;
    await post(desk, `${R}/act`, { actions: [
      { type: "committee.set", short: "UNSC", full: "Security Council", icon: "un", topic: "Recording screens test" },
      { type: "chairs.set", chairs: [{ id: "c_a", name: "Asha" }] },
      { type: "seats.add", seats: [{ id: "s_India", name: "India" }, { id: "s_Egypt", name: "Egypt" }] },
    ] }, token);
    const chair = await post(chairCtx, `${R}/join`, { kind: "chair", password: row.chairPassword, chairId: "c_a", mode: "moderator" });
    const del = await post(phone, `${R}/join`, { kind: "delegate", seat: "s_India" });
    await post(desk, `${R}/act`, { actions: [{ type: "session.start" }, { type: "att.all", v: "P" }, { type: "session.begin" }] }, token);
    if ((await (await chairCtx.request.get(`${BASE}${R}/recording`, { headers: { "x-dais-token": chair.token } })).json()).enabled) throw new Error("Google Drive is connected: this test is for the not-connected screens");

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const open = async (c: any, seat: object) => {
      const p = await c.newPage();
      p.on("pageerror", (e: Error) => errors.push(e.message));
      await p.goto(`${BASE}/chamber`);
      await p.evaluate(([k, v]: string[]) => { localStorage.setItem(k, v); localStorage.setItem("smj-dais:tutorial", "1"); }, [`smj-dais:${code}`, JSON.stringify(seat)]);
      await p.goto(`${BASE}/chamber/r/${code}`);
      return p;
    };
    const cp = await open(chairCtx, chair), dp = await open(phone, del);
    await cp.getByText("General Speakers' List").first().waitFor({ timeout: 60000 });
    await cp.waitForTimeout(5000);
    ok(!/not recording|google drive/i.test(await cp.locator("body").innerText()), "chair's console stays quiet when Drive is off");
    ok((await dp.getByTestId("rec-badge").count()) === 0, "delegate sees no REC badge while nothing is recorded");
    if (SHOTS) await cp.screenshot({ path: path.join(SHOTS, "chair-off.png") });

    const rec = await db.daisRecording.create({ data: { roomId: id, day: 1, mime: "audio/webm" } });
    await syncRoomRec(id);
    await dp.getByTestId("rec-notice").waitFor({ timeout: 20000 });
    ok(await dp.getByTestId("rec-badge").isVisible(), "delegate sees the REC badge and the notice");
    ok((await cp.getByTestId("rec-badge").count()) === 0, "no REC badge on the chair's console");
    if (SHOTS) { await dp.screenshot({ path: path.join(SHOTS, "delegate-rec.png") }); await cp.screenshot({ path: path.join(SHOTS, "chair-rec.png") }); }
    await dp.getByTestId("rec-notice").getByRole("button").click();
    await dp.reload();
    await dp.getByTestId("rec-badge").waitFor({ timeout: 30000 });
    ok((await dp.getByTestId("rec-notice").count()) === 0, "the notice stays dismissed, the badge stays");

    await db.daisRecChunk.create({ data: { recordingId: rec.id, seq: 0, bytes: Buffer.from("x") } });
    await db.daisRecording.update({ where: { id: rec.id }, data: { status: "failed", error: "Drive 503: test.", lastChunkAt: new Date() } });
    await syncRoomRec(id);
    await db.daisRecording.create({ data: { roomId: id, day: 1, mime: "audio/webm", status: "saved", driveUrl: "https://drive.google.com/file/d/test/view" } });
    const sg = await desk.newPage();
    sg.on("pageerror", (e: Error) => errors.push(e.message));
    await sg.goto(`${BASE}/chamber/org#recordings`);
    const list = sg.getByTestId("recordings");
    await list.locator("li").first().waitFor({ timeout: 60000 });
    ok((await list.locator("li").count()) >= 2, "desk lists the recordings");
    ok(await list.getByRole("link", { name: "Open" }).first().isVisible(), "a saved one links to Drive");
    ok(await sg.getByTestId("drive-off").isVisible(), "desk says Drive is not connected");
    if (SHOTS) await sg.screenshot({ path: path.join(SHOTS, "desk.png") });
    await sg.getByTestId("rec-retry").first().click();
    await sg.getByText("Google Drive is not connected yet").waitFor({ timeout: 20000 });
    ok(true, "Retry answers clearly while Drive is off");
    await sg.goto(`${BASE}/chamber/org/${code}`);
    await sg.getByTestId("recordings").locator("li").first().waitFor({ timeout: 60000 });
    ok(true, "the committee's monitor shows its recordings");
    ok((await phone.request.get(`${BASE}/api/dais/org/recordings`)).status() === 401, "not signed in: no access to the list");
    await dp.getByTestId("rec-badge").waitFor({ state: "detached", timeout: 20000 });
    ok(true, "the badge goes away when recording ends");
    ok(!errors.length, "no page errors " + errors.slice(0, 3));
  } catch (e) {
    failed++; console.error("FAIL", (e as Error).message);
    let n = 0;
    if (SHOTS) for (const c of [chairCtx, phone, desk]) for (const p of c.pages()) await p.screenshot({ path: path.join(SHOTS, `fail-${n++}.png`) }).catch(() => {});
  } finally {
    if (id) await db.daisRoom.delete({ where: { id } });
    await b.close();
  }
  console.log(failed ? `${failed} FAILED` : "all passed");
  process.exit(failed ? 1 : 0);
})();
