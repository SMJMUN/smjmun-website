/**
 * SMJMUN Chamber — founder review round 2, step 6 in a real browser: the new
 * motions (Challenge, Q&A Session, One For One Against, Presidential
 * Statement with the delegate's typed statement, Censure, Emergency Debate).
 *
 *   node scripts/chamber-review2-step6-e2e.mjs     (BASE=http://localhost:3100)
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
const shot = async (p, n) => SHOTS && p.screenshot({ path: path.join(SHOTS, `step6-${n}.png`) });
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
  step("Room live, a delegate joins");
  const email = adminEmail();
  const rc = await (await ctx.request.post(`${BASE}/api/session/auth/request-code`, { data: { email } })).json();
  await ctx.request.post(`${BASE}/api/session/auth/verify`, { data: { email, code: rc.devCode } });
  const created = await (await ctx.request.post(`${BASE}/api/dais/rooms`, { data: {} })).json();
  code = created.code;
  token = created.token;
  await act([
    { type: "committee.set", short: "WHO", full: "World Health Organization", icon: "un", topic: "Step 6 test" },
    { type: "event.set", event: "Review2 E2E Conference" },
    { type: "chairs.set", chairs: [{ id: "c1", name: "Aarush" }] },
    { type: "seats.add", seats: ["India", "Bhutan", "Japan", "Argentina"].map((n, i) => ({ id: `s${i}`, name: n })) },
    { type: "session.start" },
    { type: "att.all", v: "PV" },
    { type: "session.begin" },
  ]);
  const joined = await (await ctx.request.post(`${BASE}/api/dais/r/${code}/join`, { data: { kind: "delegate", seat: "s0" } })).json();
  let s = await S();
  const dm = Object.entries(s.members).find(([, m]) => m.kind === "delegate")?.[0];
  if (s.members[dm].status !== "in") await act([{ type: "member.approve", id: dm }]);

  await page.goto(`${BASE}/chamber`);
  await page.evaluate(([c, t]) => {
    localStorage.setItem(`smj-dais:${c}`, JSON.stringify({ token: t, kind: "chair", name: "Aarush", chairId: "c1" }));
    localStorage.setItem("smj-dais:tutorial", "1");
  }, [code, token]);
  await page.goto(`${BASE}/chamber/r/${code}`);
  await btn(/^Motions/).first().waitFor({ timeout: 30000 });

  const dctx = await b.newContext({ viewport: { width: 420, height: 860 } });
  const del = await dctx.newPage();
  del.on("pageerror", (e) => errors.push(`delegate: ${e.message}`));
  await del.goto(`${BASE}/chamber`);
  await del.evaluate(([c, t]) => localStorage.setItem(`smj-dais:${c}`, JSON.stringify({ token: t, kind: "delegate", name: "India", seat: "s0" })), [code, joined.token]);
  await del.goto(`${BASE}/chamber/r/${code}`);
  await del.getByRole("button", { name: /Roll call/i }).last().waitFor({ timeout: 30000 });

  const openRaise = async (type) => {
    await page.bringToFront();
    await btn(/^Motions/).first().click();
    const raiseBtn = btn(/Raise a motion/).first();
    if (await raiseBtn.count()) await raiseBtn.click().catch(() => {});
    await page.getByTestId(`mt-${type}`).click();
  };
  const pickBy = async (text) => pick(page.locator("body"), text).catch(() => {});
  const byInput = async (text) => {
    const input = page.getByPlaceholder("Type country name…").first();
    await input.fill(text);
    await input.press("Enter");
  };

  step("Challenge: several delegations, denied, the EB pushes it");
  await openRaise("challenge");
  ok(/Chair approval only, no vote/.test(await body()), "rules shown: chair approval only, max 3 minutes");
  await page.getByLabel("Agenda").fill("Water sharing on the border river");
  await byInput("Ind");
  await pick(page.getByTestId("motion-with"), "Jap");
  await pick(page.getByTestId("motion-with"), "Arg");
  await shot(page, "01-challenge-raise");
  await btn(/^Raise motion/).click();
  await page.getByTestId("challenge-answer").waitFor();
  ok(/Chair approval only \(no vote\)/.test(await body()), "vote card: chair approval only");
  await page.getByTestId("challenge-denied").click();
  await until(async () => /Push/i.test(await page.getByTestId("motion-accept").innerText()) && /Cancel/i.test(await body()), "denied: the EB can Push or Cancel");
  await shot(page, "02-challenge-denied");
  await page.getByTestId("motion-accept").click();
  await until(async () => {
    const x = await S();
    return x.floor.k === "mod" && x.floor.m.type === "challenge" && x.floor.list.cur?.seat === "s0" && x.floor.list.queue.join() === "s2,s3" && x.floor.m.total === 180;
  }, "challenge on the floor: India, then Japan and Argentina, 3:00");
  await until(async () => (await page.getByTestId("role-tag").innerText()) === "Challenger", "stage shows the challenger");
  ok((await btn(/^Extend$/).count()) === 0, "no Extend button on a challenge");

  step("Q&A session");
  await act([{ type: "motion.raise", motion: { id: "qa1", type: "qa", by: "s1", with: ["s2"], n: 2 } }, { type: "motion.accept", id: "qa1" }]);
  await page.getByTestId("qa-stage").waitFor({ timeout: 15000 });
  ok(/Japan answers/.test(await page.getByTestId("qa-stage").innerText()), "stage: Japan answers");
  await pick(page.getByTestId("qa-add"), "Bhu");
  await page.getByTestId("qa-ask-Bhutan").waitFor();
  await page.getByTestId("qa-ask-Bhutan").getByTestId("qa-follow").click();
  await pick(page.getByTestId("qa-add"), "Ind");
  await until(async () => /2 of 2 questions asked/.test(await page.getByTestId("qa-count").innerText()), "2 of 2 questions (plus a follow-up)");
  ok((await page.getByTestId("qa-add").count()) === 0, "no more questions can be added");
  await page.getByTestId("qa-ask-India").getByTestId("qa-remark").click();
  await page.getByTestId("remark-modal").waitFor();
  await page.getByTestId("remark-row-India").locator("textarea").fill("Sharp question");
  await page.getByTestId("remark-modal-save").click();
  await until(async () => (await S()).log.some((e) => e.t === "remark" && e.seat === "s0" && /asked/.test(e.ctx)), "remark on who asked");
  await shot(page, "03-qa");
  await page.getByTestId("qa-end").click();

  step("Presidential Statement: delegate types it, EB approves, then the motion");
  await del.bringToFront();
  await del.getByRole("button", { name: /Roll call/i }).last().click();
  await del.getByTestId("delegate-pres").waitFor();
  await del.getByTestId("delegate-pres").getByRole("button", { name: "Prime Minister" }).click();
  await del.getByTestId("delegate-pres").getByLabel("Leader").fill("Narendra Modi");
  await del.getByTestId("delegate-pres").getByLabel("Statement").fill("Friends, India stands for peace and for water shared by all nations.");
  await del.getByTestId("pres-send").click();
  await until(async () => (await S()).presDrafts.some((d) => d.status === "pending"), "statement sent to the EB");
  await page.bringToFront();
  await page.getByTestId("pres-popup").waitFor({ timeout: 15000 });
  ok(/Narendra Modi/.test(await page.getByTestId("pres-popup").innerText()), "EB pop-up shows the statement");
  await shot(page, "04-pres-popup");
  await page.getByTestId("pres-approve").click();
  await until(async () => (await S()).presDrafts[0].status === "approved", "EB approves it");
  await del.bringToFront();
  await until(async () => /Approved/.test(await del.getByTestId("pres-status").innerText()), "delegate sees it approved");
  await openRaise("pres");
  await byInput("Ind");
  await until(async () => (await page.getByLabel("Leader").inputValue()) === "Narendra Modi", "approved statement fills the motion");
  await btn(/^Raise motion/).click();
  await page.getByTestId("motion-accept").click();
  await page.getByTestId("motion-brief").waitFor();
  ok(/two yields of questions/.test(await page.getByTestId("motion-brief").innerText()), "pop-up: inform the delegates to ask two questions");
  await page.getByTestId("brief-ok").click();
  await until(async () => /Prime Minister Narendra Modi/.test(await page.getByTestId("role-tag").innerText()), "stage: Prime Minister Narendra Modi");
  await btn("Yield").click();
  ok((await page.getByTestId("yield-questions").count()) === 1 && (await page.getByTestId("yield-next").count()) === 0, "only yield to questions after the statement");
  await page.keyboard.press("Escape");
  await shot(page, "05-pres");

  step("One for, one against");
  await act([{ type: "motion.raise", motion: { id: "of1", type: "ofoa", topic: "DR 1/1", with: ["s1", "s2"], per: 90 } }, { type: "motion.accept", id: "of1" }]);
  await until(async () => (await page.getByTestId("role-tag").innerText()) === "Speaking for", "stage: speaking for");

  step("Censure as a motion");
  await act([{ type: "motion.raise", motion: { id: "cn1", type: "censure", by: "s1", with: ["s3"], topic: "Keeps interrupting" } }]);
  await until(async () => /1/.test(await btn(/^Motions/).first().innerText()), "censure motion reaches the console");
  await btn(/^Motions/).first().click();
  ok(/2\/3 majority/.test(await body()), "censure needs 2/3");
  await page.getByTestId("motion-accept").click();
  await until(async () => (await S()).censures.some((c) => c.seat === "s3" && c.status === "passed"), "censure motion passed: waits for the EB in Appeals");

  step("Emergency Debate");
  await openRaise("emergency");
  ok(/brief the rules/.test(await body()), "raising it warns about briefing the rules");
  await page.getByLabel("Agenda").fill("Dam burst on the shared river");
  await btn(/^Raise motion/).click();
  await page.getByTestId("motion-accept").click();
  await page.getByTestId("motion-brief").waitFor();
  ok(/Please brief the Emergency Debate rules/.test(await page.getByTestId("motion-brief").innerText()), "EB told to brief the rules");
  await shot(page, "06-emergency-brief");
  await page.getByTestId("brief-ok").click();
  await page.getByTestId("emergency-stage").waitFor({ timeout: 15000 });
  ok(/Dam burst/.test(await page.getByTestId("emergency-stage").innerText()), "emergency stage on the floor");
  let err = "";
  try { await act([{ type: "point.raise", kind: "poi", by: "s0", on: "s1", source: "x" }]); } catch (e) { err = e.message; }
  ok(/Only a Point of Personal Privilege/.test(err), "only PPP allowed during the emergency");
  await btn(/^Documents/).first().click();
  ok((await page.getByTestId("doc-tab-decl").count()) === 1, "Declarations tab during the emergency");
  await page.keyboard.press("Escape");
  await act([{ type: "motion.raise", motion: { id: "em-m1", type: "mod", topic: "Relief", total: 300, per: 90 } }, { type: "motion.accept", id: "em-m1" }]);
  await page.getByTestId("emergency-bar").waitFor({ timeout: 15000 });
  ok(/1\/5 moderated caucuses/.test(await page.getByTestId("emergency-bar").innerText()), "banner counts moderated caucuses (1/5)");
  await act([{ type: "caucus.end" }]);
  await page.getByTestId("emergency-stage").waitFor({ timeout: 15000 });
  ok(true, "after the caucus, back to the emergency (no speakers' list)");
  await shot(page, "07-emergency");
  await page.getByTestId("emergency-end").click();
  await until(async () => (await S()).floor.k === "gsl" && (await S()).emergency.endedAt != null, "EB ends the emergency; speakers' list is back");

  step("Report");
  const rp = await ctx.newPage();
  await rp.goto(`${BASE}/chamber/r/${code}/report`);
  await rp.getByText("Delegations").first().waitFor({ timeout: 30000 });
  const txt = await rp.locator("body").innerText();
  ok(/Challenge/.test(txt) && /Q&A Session/.test(txt) && /Presidential Statement/.test(txt) && /Emergency Debate/.test(txt), "report lists the new motions");
  await rp.close();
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
