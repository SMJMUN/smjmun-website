/**
 * SMJMUN Chamber — founder review round 2, steps 1-2 (bugs, wording, motion rules) in a real
 * browser: edit the motion on the floor, extend a clipped moderated caucus,
 * custom motion time, Day 2 roll call, Secretariat General wording, labelled
 * code copy + share, Live floor shows committees that have not started.
 *
 *   node scripts/chamber-review2-e2e.mjs     (BASE=http://localhost:3100)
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
const shot = async (p, n) => SHOTS && p.screenshot({ path: path.join(SHOTS, `review2-${n}.png`) });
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
await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: BASE });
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

try {
  step("Room in session with a moderated caucus");
  const email = adminEmail();
  const rc = await (await ctx.request.post(`${BASE}/api/session/auth/request-code`, { data: { email } })).json();
  await ctx.request.post(`${BASE}/api/session/auth/verify`, { data: { email, code: rc.devCode } });
  const created = await (await ctx.request.post(`${BASE}/api/dais/rooms`, { data: {} })).json();
  code = created.code;
  token = created.token;
  await act([
    { type: "committee.set", short: "DISEC", full: "Disarmament and International Security", icon: "un", topic: "Review 2 test" },
    { type: "event.set", event: "Review2 E2E Conference" },
    { type: "chairs.set", chairs: [{ id: "c1", name: "Aarush" }] },
    { type: "seats.add", seats: ["India", "Bhutan", "Japan", "Argentina"].map((n, i) => ({ id: `s${i}`, name: n })) },
    { type: "session.start" },
    { type: "att.all", v: "PV" },
    { type: "session.begin" },
  ]);
  let s = await S();
  ok(s.phase === "live", "session is live");
  ok(s.settings.access.ownStatus === false, "new rooms: delegates cannot mark their own roll call");
  const id = (n) => s.seats.find((x) => x.name === n).id;
  await act([
    { type: "motion.raise", motion: { id: "mm1", type: "mod", topic: "Border security", by: id("Japan"), total: 60, per: 45 } },
    { type: "motion.accept", id: "mm1" },
    { type: "q.add", seat: id("India") },
  ]);

  await page.goto(`${BASE}/chamber`);
  await page.evaluate(([c, t]) => {
    localStorage.setItem(`smj-dais:${c}`, JSON.stringify({ token: t, kind: "chair", name: "Secretariat General", chairId: "org", organizer: true }));
    localStorage.setItem("smj-dais:tutorial", "1");
  }, [code, token]);
  await page.goto(`${BASE}/chamber/r/${code}`);
  await page.getByText("Border security").first().waitFor({ timeout: 30000 });
  const skip = btn(/Skip tutorial|Skip/i).first();
  if (await skip.isVisible().catch(() => false)) await skip.click();

  step("Extend reaches a speaker clipped to the caucus time");
  await btn(/^Start$/).first().click();
  await until(async () => (await S()).floor.list.cur?.timer.at != null, "India speaking");
  await sleep(1500);
  await act([{ type: "sp.pause" }]);
  // leave less than a full speech in the caucus, then call the next speaker
  await act([{ type: "caucus.edit", total: 30 }, { type: "sp.next" }]);
  s = await S();
  const clipped = s.floor.list.cur?.timer.dur ?? 0;
  ok(clipped < 45000, `Japan's slot is clipped to the caucus time left (${clipped} ms)`);
  await btn(/^Extend$/).first().click();
  await page.getByRole("button", { name: /^5m$/ }).first().click();
  await btn(/\+ Add/).click();
  await until(async () => {
    const x = await S();
    return x.floor.k === "mod" && x.floor.list.cur?.timer.dur === 45000 && x.floor.total.dur === 330000;
  }, "Extend 5m: caucus total +5 min and Japan gets the full 45 s");
  await shot(page, "01-mod-extended");

  step("Edit the motion on the floor");
  // the marks card for the speech that just ended (step 3) has its own Save
  if (await page.getByTestId("speech-marks").count()) await page.getByRole("button", { name: "Skip marks" }).click();
  await page.getByTestId("motion-edit").first().click();
  const agenda = page.locator(".d-pop input.d-input").first();
  await agenda.fill("Cyber security");
  await btn(/^Save$/).click();
  await until(async () => (await S()).floor.m?.topic === "Cyber security", "mod caucus agenda changed from the floor");
  s = await S();
  ok(s.log.filter((x) => x.t === "motion" && x.id === "mm1").length === 1, "report keeps a single entry for the motion");
  await btn(/End caucus/i).first().click();
  await until(async () => (await S()).floor.k === "gsl", "caucus ended");

  step("Only the SMJMUN motions are offered (step 6: Custom removed)");
  await btn(/Motions/i).first().click();
  await btn(/Raise|New motion|\+ Motion/i).first().click().catch(() => {});
  await until(async () => (await page.getByTestId("mt-emergency").count()) > 0 && (await btn(/^Custom$/i).count()) === 0, "motion list: Challenge … Emergency Debate, no Custom");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");

  step("Wording");
  const body = await page.locator("body").innerText();
  ok(!/Topic:/.test(body), "no “Topic:” label on the console (Agenda instead)");
  ok(/Agenda/.test(body), "Agenda label shown");

  step("Day 2 starts with a fresh roll call");
  await act([{ type: "motion.raise", motion: { id: "un1", type: "unmod", by: id("Bhutan"), total: 600 } }]);
  await page.getByRole("button", { name: /^Day 1$/ }).first().click();
  await page.getByTestId("day-2").click();
  await until(async () => (await S()).phase === "rollcall", "Day 2 → roll call screen");
  s = await S();
  ok(s.motions.length === 0 && s.log.find((x) => x.id === "un1")?.outcome === "withdrawn", "Day 1's pending motion lapsed");
  ok(Object.keys(s.att).length === 0, "attendance cleared for Day 2");
  await shot(page, "02-day2-rollcall");

  step("Step 2: motion to begin the session, repeat motions, one passes → rest fail");
  await act([{ type: "att.all", v: "P" }]);
  const begin = page.getByTestId("begin-session");
  await until(async () => await begin.isDisabled(), "Begin is locked until the opening motion is recorded");
  await page.getByTestId("opening-motion").locator("input").fill("Ind");
  await page.keyboard.press("Enter");
  await until(async () => (await S()).log.some((x) => x.id === "open-2" && x.by === id("India")), "opening motion recorded with its raiser");
  await until(async () => !(await begin.isDisabled()), "Begin unlocks after the opening motion");
  await shot(page, "05-opening-motion");
  await begin.click();
  await until(async () => (await S()).phase === "live", "Day 2 session begins");

  await act([
    { type: "motion.raise", motion: { id: "ad1", type: "unmod", topic: "Adjourn the debate", by: id("Japan"), total: 600, per: 0 } },
    { type: "motion.reject", id: "ad1" },
  ]);
  await btn(/Motions/i).first().click();
  await btn(/Raise a motion/i).first().click({ timeout: 3000 }).catch(() => {}); // empty floor opens the form directly
  await page.getByTestId("mt-unmod").click();
  await page.getByLabel("Agenda").fill("  adjourn THE debate");
  await until(async () => (await page.getByTestId("repeat-motion").count()) > 0, "repeat motion warning shows");
  ok(/Day 2/.test(await page.getByTestId("repeat-motion").innerText()), "warning says who raised it and when");
  ok(await btn(/Raise motion/i).isDisabled(), "Raise is disabled for a repeat");
  await shot(page, "06-repeat-motion");
  await page.locator(".d-pop").getByRole("button", { name: "Close" }).first().click();

  await act([
    { type: "motion.raise", motion: { id: "p1", type: "custom", name: "Vote on clause order", by: id("India"), total: 0 } },
    { type: "motion.raise", motion: { id: "p2", type: "custom", name: "Read draft aloud", by: id("Bhutan"), total: 0 } },
  ]);
  // the console must have synced both motions before the modal opens on its vote list
  await until(async () => /Motions\s*2/i.test(await page.locator("body").innerText()), "console shows 2 motions on the floor");
  await btn(/Motions/i).first().click();
  await btn(/Accept/).first().click();
  await until(async () => /The other motion on the floor failed automatically/i.test(await page.locator("body").innerText()), "toast: the other motion failed automatically");
  await until(async () => {
    const x = await S();
    return x.motions.length === 0 && ["p1", "p2"].map((m) => x.log.find((y) => y.id === m)?.outcome).sort().join() === "failed,passed";
  }, "server: one passed, the other failed");
  await shot(page, "07-accept-toast");
  await page.keyboard.press("Escape");
  await act([{ type: "caucus.end" }]).catch(() => {});

  step("Secretariat General wording + Live floor + code share");
  await page.goto(`${BASE}/chamber`);
  await until(async () => /secretariat general/i.test(await page.locator("body").innerText()) && !/\borganizer\b/i.test(await page.locator("body").innerText()), "landing says Secretariat General (not Organizer)");
  await page.goto(`${BASE}/chamber/org#live`);
  await page.getByTestId("overview").waitFor({ timeout: 30000 });
  await until(async () => /secretariat general desk/i.test(await page.locator("body").innerText()), "header says Secretariat General desk");
  await page.getByRole("button", { name: /^Committees/ }).first().click();
  await page.getByPlaceholder("Search committee, agenda, code or event").fill(code);
  await page.getByText("Review 2 test").first().waitFor({ timeout: 30000 });
  await shot(page, "03a-committees");
  const row = page.locator("li").filter({ hasText: "Review 2 test" }).last();
  await row.getByTitle("Copy chair code").click();
  await until(async () => (await page.locator("body").innerText()).includes("only for this committee's Executive Board"), "copying the chair code says who it is for");
  await row.getByRole("button", { name: /Share/ }).click();
  await until(async () => ctx.pages().some((p) => /wa\.me|whatsapp/.test(p.url()) && decodeURIComponent(p.url()).includes(code)), "Share opens WhatsApp with this committee's codes");
  for (const p of ctx.pages()) if (p !== page) await p.close();
  await shot(page, "03-committees");

  // a not-started room must show on the Live floor even when another room is live
  const created2 = await (await ctx.request.post(`${BASE}/api/dais/rooms`, { data: {} })).json();
  await ctx.request.post(`${BASE}/api/dais/r/${created2.code}/act`, { headers: { "x-dais-token": created2.token }, data: { actions: [{ type: "committee.set", short: "WHO", topic: "Review 2 not started" }, { type: "event.set", event: "Review2 E2E Conference" }] } });
  if ((await S()).phase !== "live") await act([{ type: "att.all", v: "PV" }, { type: "session.begin" }]); // first room live again
  await page.getByRole("button", { name: /^Live floor/ }).first().click();
  await page.getByTestId("overview").waitFor({ timeout: 30000 });
  await until(async () => (await page.getByTestId("show-not-started").count()) > 0 || (await page.getByText("Review 2 not started").count()) > 0, "Live floor points to committees that have not started");
  await shot(page, "04-live-floor");
  globalThis.__extra = created2.code;
} catch (e) {
  ok(false, `crashed: ${e.message}`);
  await shot(page, "zz-crash").catch(() => {});
} finally {
  ok(errors.length === 0, `no page errors${errors.length ? `: ${errors.slice(0, 3).join(" | ")}` : ""}`);
  // clean up the test rooms
  const codes = [code, globalThis.__extra].filter(Boolean);
  for (const c of codes) await ctx.request.delete(`${BASE}/api/dais/org/rooms/${c}`).catch(() => {});
  await b.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
