/**
 * SMJMUN Chamber — founder review round 2, step 3 in a real browser: GSL yields
 * (next speaker with "+m:ss", questions with askers and remarks), marks after
 * each speech, Points (POI source pending → overdue pop-up → deduct, PPI +1),
 * proposer first/last in a moderated caucus, remarks in an unmoderated caucus.
 *
 *   node scripts/chamber-review2-step3-e2e.mjs     (BASE=http://localhost:3100)
 * Needs playwright-core and Chrome. Run with cwd = repo (reads .env).
 */
import fs from "fs";
import path from "path";
import { chromium } from "playwright-core";

const BASE = process.env.BASE || "http://localhost:3000";
const CHROME = process.env.CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const SHOTS = process.env.SHOTS || "";

let passed = 0;
let failed = 0;
const ok = (c, l) => (c ? (passed++, console.log("  ✓", l)) : (failed++, console.log("  ✗", l)));
const step = (t) => console.log(`\n▸ ${t}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = async (p, n) => SHOTS && p.screenshot({ path: path.join(SHOTS, `step3-${n}.png`) });
async function until(fn, label, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      if (await fn()) return ok(true, label);
    } catch {
      /* retry */
    }
    await sleep(250);
  }
  ok(false, label);
}
const adminEmail = () => process.env.ADMIN_EMAIL || fs.readFileSync(path.join(process.cwd(), ".env"), "utf8").match(/^LIVE_COMMAND_ADMIN_EMAILS=(.*)$/m)[1].replace(/["']/g, "").split(",")[0].trim();

const b = await chromium.launch({ executablePath: CHROME, headless: process.env.HEADED !== "1" });
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("dialog", (d) => d.accept());
let code = "";
let token = "";
const S = async () => (await (await ctx.request.get(`${BASE}/api/dais/r/${code}/state?v=-1`, { headers: { "x-dais-token": token } })).json()).state;
const act = async (actions) => {
  const r = await ctx.request.post(`${BASE}/api/dais/r/${code}/act`, { headers: { "x-dais-token": token }, data: { actions } });
  const j = await r.json();
  if (j.error) throw new Error(j.error.message ?? JSON.stringify(j.error));
  return j;
};
const btn = (name, o = {}) => page.getByRole("button", { name, ...o });
const body = async () => page.locator("body").innerText();
const pick = async (scope, text) => {
  const input = scope.locator("input").first();
  await input.fill(text);
  await input.press("Enter");
};

try {
  step("Room live on the GSL");
  const email = adminEmail();
  const rc = await (await ctx.request.post(`${BASE}/api/session/auth/request-code`, { data: { email } })).json();
  await ctx.request.post(`${BASE}/api/session/auth/verify`, { data: { email, code: rc.devCode } });
  const created = await (await ctx.request.post(`${BASE}/api/dais/rooms`, { data: {} })).json();
  code = created.code;
  token = created.token;
  await act([
    { type: "committee.set", short: "DISEC", full: "Disarmament and International Security", icon: "un", topic: "Step 3 test" },
    { type: "chairs.set", chairs: [{ id: "c1", name: "Aarush" }] },
    { type: "seats.add", seats: ["India", "Bhutan", "Japan", "Argentina"].map((n, i) => ({ id: `s${i}`, name: n })) },
    { type: "session.start" },
    { type: "att.all", v: "PV" },
    { type: "session.begin" },
    { type: "q.add", list: "gsl", seat: "s0" },
    { type: "q.add", list: "gsl", seat: "s1" },
    { type: "q.add", list: "gsl", seat: "s2" },
    { type: "q.add", list: "gsl", seat: "s3" },
  ]);
  await page.goto(`${BASE}/chamber`);
  await page.evaluate(([c, t]) => {
    localStorage.setItem(`smj-dais:${c}`, JSON.stringify({ token: t, kind: "chair", name: "Aarush", chairId: "c1" }));
    localStorage.setItem("smj-dais:tutorial", "1");
  }, [code, token]);
  await page.goto(`${BASE}/chamber/r/${code}`);
  await btn(/^Start$/).first().waitFor({ timeout: 30000 });
  ok(true, "console open");

  step("Yield to the next speaker shows +time on their clock");
  await btn(/^Start$/).first().click();
  await until(async () => (await S()).gsl.cur?.timer.at != null, "India speaking");
  await sleep(1500);
  await btn("Yield", { exact: true }).click();
  await page.getByTestId("yield-next").click();
  await until(async () => (await S()).gsl.cur?.seat === "s1", "Bhutan now has the floor");
  await until(async () => /^\+\d:\d\d$/.test((await page.getByTestId("yield-plus").innerText()).trim()), "Bhutan's clock shows “+m:ss” yielded");
  ok(/yielded by india/i.test(await page.getByTestId("yielded-by").innerText()), "“Yielded by India” under the name");
  await shot(page, "01-yield-next");

  step("Marks for the speech that just ended");
  await page.getByTestId("speech-marks").waitFor({ timeout: 10000 });
  ok(/Marks for India/.test(await page.getByTestId("speech-marks").innerText()), "marks card asks about India's speech");
  await page.getByTestId("mark-diplomacy-7").click();
  await page.getByTestId("speech-marks-text").fill("Clear opening");
  await shot(page, "02-marks-card");
  await page.getByTestId("speech-marks-save").click();
  await until(async () => {
    const s = await S();
    const sp = s.log.find((e) => e.t === "speech" && e.seat === "s0");
    const n = sp && Object.values(s.notes[sp.id] ?? {})[0];
    return n?.r?.diplomacy === 7 && n.text === "Clear opening";
  }, "marks and remark saved on India's speech");
  ok((await page.getByTestId("speech-marks").count()) === 0, "card closes after saving");

  step("Yield to questions: askers, then remarks for both sides");
  await btn(/^Start$/).first().click();
  await sleep(1200);
  await btn("Yield", { exact: true }).click();
  await page.getByTestId("yield-questions").click();
  await pick(page.getByTestId("yield-who"), "Jap");
  await page.getByTestId("yield-confirm").click();
  await until(async () => {
    const s = await S();
    return s.gsl.cur?.seat === "s1" && s.gsl.cur.yieldTo?.kind === "questions" && s.log.some((e) => e.t === "yield" && e.kind === "questions" && e.to.includes("s2"));
  }, "Bhutan stays on the floor; Japan recorded as asking");
  await until(async () => /Yielded to questions/i.test(await page.getByTestId("yield-chip").innerText()), "stage shows “Yielded to questions · Japan”");
  ok(await btn("Yield", { exact: true }).isDisabled(), "cannot yield twice");
  await page.getByTestId("yield-remarks").click();
  await page.getByTestId("remark-modal").waitFor();
  ok((await page.getByTestId("remark-row-Bhutan").count()) === 1 && (await page.getByTestId("remark-row-Japan").count()) === 1, "remark rows for Bhutan (answered) and Japan (asked)");
  await page.getByTestId("remark-row-Japan").locator("textarea").fill("Good follow-up question");
  await page.getByTestId("remark-row-Japan").getByRole("button", { name: "+2" }).click();
  await shot(page, "03-yield-remarks");
  await page.getByTestId("remark-modal-save").click();
  await until(async () => {
    const s = await S();
    return s.log.some((e) => e.t === "remark" && e.seat === "s2" && e.pts === 2 && /asked/.test(e.ctx)) && s.adj.some((a) => a.seat === "s2" && a.pts === 2);
  }, "Japan's remark and +2 saved");
  await shot(page, "04-yield-chip");

  step("Points: POI without a source → pending → overdue pop-up → deduct");
  await btn(/^Points/).first().click();
  await page.getByTestId("point-poi").click();
  await pick(page.getByTestId("point-by"), "Ind");
  ok(/Bhutan/.test(await page.getByTestId("point-on").innerText()), "raised on the current speaker by default");
  await page.getByTestId("source-no").click();
  await shot(page, "05-point-poi");
  await page.getByTestId("point-save").click();
  await until(async () => (await S()).log.some((e) => e.t === "point" && e.kind === "poi" && e.status === "pending" && e.on === "s1" && e.by === "s0"), "POI recorded, source pending from Bhutan");
  await until(async () => (await page.getByTestId("pending-sources").count()) > 0, "“Sources still to collect” shows in Points");

  step("PPI: ask the EB for +1 (ROP)");
  await page.getByTestId("point-ppi").click();
  await pick(page.getByTestId("point-by"), "Jap");
  await page.getByTestId("point-save").click();
  await page.getByTestId("point-marks-ask").waitFor();
  await btn(/^Yes, \+1$/).click();
  await until(async () => (await S()).adj.some((a) => a.seat === "s2" && a.pts === 1 && /Parliamentary Inquiry/.test(a.reason)), "Japan +1 for the Parliamentary Inquiry");
  await page.keyboard.press("Escape");

  // make the source overdue (the EB gave a time that has passed)
  let s = await S();
  const poi = s.log.find((e) => e.t === "point" && e.kind === "poi");
  await act([{ type: "point.due", id: poi.id, due: { at: Date.now() - 60_000 } }]);
  await page.getByTestId("overdue-sources").waitFor({ timeout: 15000 });
  ok(/Bhutan had to give the source/.test(await page.getByTestId("overdue-sources").innerText()), "pop-up: Bhutan had to give the source, not submitted");
  await shot(page, "06-overdue");
  await page.getByTestId("overdue-sources").getByRole("button", { name: "Deduct marks" }).click();
  await page.getByTestId("overdue-sources").getByLabel("Remark").fill("No source by the deadline");
  await page.getByTestId("source-save").click();
  await until(async () => {
    const x = await S();
    return x.log.some((e) => e.t === "point" && e.id === poi.id && e.status === "deducted") && x.adj.some((a) => a.seat === "s1" && a.pts === -1);
  }, "Bhutan −1 for the missing source; pop-up gone");

  step("Moderated caucus: proposer first or last; no yield");
  await act([{ type: "motion.raise", motion: { id: "mc1", type: "mod", topic: "Funding", by: "s3", total: 300, per: 60 } }]);
  await until(async () => /Motions\s*1/i.test(await body()), "console shows the motion");
  await btn(/^Motions/).first().click();
  await btn(/Accept/).first().click();
  await page.getByTestId("proposer-pin").waitFor();
  ok(/Would Argentina like to speak first or last/.test(await page.getByTestId("proposer-pin").innerText()), "asks whether Argentina speaks first or last");
  await shot(page, "07-proposer-pin");
  await btn(/^First$/).click();
  await until(async () => {
    const x = await S();
    return x.floor.k === "mod" && x.floor.list.cur?.seat === "s3";
  }, "Argentina speaks first");
  ok((await btn("Yield", { exact: true }).count()) === 0, "no Yield button in a moderated caucus");
  await btn(/End caucus/i).first().click();
  await until(async () => (await S()).floor.k === "gsl", "caucus ended");

  step("Unmoderated caucus: remark on a delegate");
  await act([{ type: "motion.raise", motion: { id: "uc1", type: "unmod", by: "s0", total: 600 } }, { type: "motion.accept", id: "uc1" }]);
  await page.getByTestId("unmod-remark").click();
  await page.getByPlaceholder("Remark on… (type a country)").fill("Arg");
  await page.getByPlaceholder("Remark on… (type a country)").press("Enter");
  await page.getByTestId("remark-row-Argentina").locator("textarea").fill("Led the bloc on funding");
  await page.getByTestId("remark-modal-save").click();
  await until(async () => (await S()).log.some((e) => e.t === "remark" && e.seat === "s3" && /Unmoderated caucus/.test(e.ctx)), "unmod remark saved for Argentina");
  await shot(page, "08-unmod");
} catch (e) {
  ok(false, `crashed: ${e.message}`);
  await shot(page, "zz-crash").catch(() => {});
} finally {
  ok(errors.length === 0, `no page errors${errors.length ? `: ${errors.slice(0, 3).join(" | ")}` : ""}`);
  if (code) await ctx.request.delete(`${BASE}/api/dais/org/rooms/${code}`).catch(() => {});
  await b.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
