/**
 * SMJMUN Chamber — founder review round 2, step 5 in a real browser: a
 * delegate's Appeal / Plea to Follow Up / Impeachment buttons, the EB's
 * "what action did you take?" pop-up, the Secretariat General's alerts and
 * impeachment decision, and censure (EB and by motion, censured screen).
 *
 *   node scripts/chamber-review2-step5-e2e.mjs     (BASE=http://localhost:3100)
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
const shot = async (p, n) => SHOTS && p.screenshot({ path: path.join(SHOTS, `step5-${n}.png`) });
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
    { type: "committee.set", short: "WHO", full: "World Health Organization", icon: "un", topic: "Step 5 test" },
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
  await btn(/^Appeals/).first().waitFor({ timeout: 30000 });

  const dctx = await b.newContext({ viewport: { width: 420, height: 860 } });
  const del = await dctx.newPage();
  del.on("pageerror", (e) => errors.push(`delegate: ${e.message}`));
  del.on("dialog", (d) => d.accept());
  await del.goto(`${BASE}/chamber`);
  await del.evaluate(([c, t]) => localStorage.setItem(`smj-dais:${c}`, JSON.stringify({ token: t, kind: "delegate", name: "India", seat: "s0" })), [code, joined.token]);
  await del.goto(`${BASE}/chamber/r/${code}`);
  await del.getByRole("button", { name: /Roll call/i }).last().waitFor({ timeout: 30000 });

  // the Secretariat General desk, already open
  const org = await ctx.newPage();
  org.on("pageerror", (e) => errors.push(`org: ${e.message}`));
  await org.goto(`${BASE}/chamber/org#live`);
  await org.getByTestId("overview").waitFor({ timeout: 30000 });
  await sleep(6000); // first poll remembers what already happened

  step("Delegate: Appeal");
  await del.bringToFront();
  await del.getByRole("button", { name: /Roll call/i }).last().click();
  await del.getByTestId("delegate-rights").waitFor();
  ok(/2 of 2 appeals left today/.test(await del.getByTestId("delegate-rights").innerText()), "delegate sees 2 of 2 appeals left");
  ok(await del.getByTestId("d-plea").isDisabled(), "Plea to Follow Up needs an earlier appeal");
  await del.getByTestId("d-appeal").click();
  await del.getByTestId("d-rights-text").fill("The chair skipped our placard twice");
  await shot(del, "01-delegate-appeal");
  await del.getByTestId("d-rights-send").click();
  await until(async () => (await S()).appeals.some((a) => a.kind === "appeal" && a.seat === "s0"), "appeal reaches the room (no vote)");

  step("EB pop-up: what action did you take?");
  await page.bringToFront();
  await page.getByTestId("appeal-popup").waitFor({ timeout: 15000 });
  ok(/placard twice/.test(await page.getByTestId("appeal-popup").innerText()) && /What action did you take/.test(await page.getByTestId("appeal-popup").innerText()), "EB sees the appeal text and the question");
  await shot(page, "02-eb-popup");
  await page.getByTestId("appeal-popup").getByTestId("appeal-response").fill("Moved India up the speakers' list");
  await page.getByTestId("appeal-popup").getByTestId("appeal-respond").click();
  await until(async () => (await S()).appeals[0].response === "Moved India up the speakers' list", "EB's action is saved");
  ok((await page.getByTestId("appeal-popup").count()) === 0, "pop-up closes after answering");

  step("Secretariat General alert for the appeal");
  await org.bringToFront();
  await org.getByTestId("appeal-alert").waitFor({ timeout: 20000 });
  ok(/India made an appeal/.test(await org.getByTestId("appeal-alert").innerText()) && /placard twice/.test(await org.getByTestId("appeal-alert").innerText()), "SG sees who appealed and what was said");
  await shot(org, "03-sg-appeal");
  await org.getByTestId("appeal-alert").getByRole("button", { name: /^OK/ }).click();

  step("Delegate: Plea to Follow Up, then the daily limit");
  await del.bringToFront();
  await until(async () => /Executive Board: Moved India up/.test(await del.getByTestId("delegate-rights").innerText()), "delegate sees the EB's answer");
  await del.getByTestId("d-plea").click();
  await del.getByLabel("Earlier appeal").selectOption({ index: 1 });
  await del.getByTestId("d-rights-text").fill("Still skipped after that");
  await del.getByTestId("d-rights-send").click();
  await until(async () => (await S()).appeals.some((a) => a.kind === "plea" && a.parent), "plea links the earlier appeal");
  await until(async () => await del.getByTestId("d-appeal").isDisabled(), "both appeals used: buttons off for today");
  await page.bringToFront();
  await page.getByTestId("appeal-popup").waitFor({ timeout: 15000 });
  ok(/The appeal came again/.test(await page.getByTestId("appeal-popup").innerText()), "EB pop-up says the appeal came again");
  await page.getByTestId("appeal-popup").getByRole("button", { name: /Answer later/ }).click();
  await org.bringToFront();
  await org.getByTestId("appeal-alert").waitFor({ timeout: 20000 });
  ok(/followed up an appeal/.test(await org.getByTestId("appeal-alert").innerText()), "SG is told the appeal came again");
  await org.getByTestId("appeal-alert").getByRole("button", { name: /^OK/ }).click();

  step("Impeachment: delegate raises, committee 2/3, SG decides");
  await del.bringToFront();
  await del.getByTestId("d-impeach").click();
  await del.getByLabel("Member of the Executive Board").selectOption("c1");
  await del.getByTestId("d-rights-text").fill("Ignores our appeals");
  await del.getByTestId("d-rights-send").click();
  await until(async () => (await S()).impeach.some((x) => x.status === "raised"), "impeachment raised");
  await page.bringToFront();
  await btn(/^Appeals/).first().click();
  await page.getByTestId("discipline").waitFor();
  await page.getByTestId("disc-impeach").click();
  const card = page.getByTestId("impeach-Aarush");
  await card.getByLabel("For").fill("3");
  await card.getByLabel("Against").fill("1");
  await card.getByTestId("record-vote").click();
  await until(async () => (await S()).impeach[0].status === "sent", "3 of 4 present: sent to the Secretariat General");
  await shot(page, "04-impeach");
  await org.bringToFront();
  await org.getByTestId("impeach-alert").waitFor({ timeout: 20000 });
  ok(/voted to impeach Aarush/.test(await org.getByTestId("impeach-alert").innerText()), "SG alert: committee voted to impeach");
  await org.getByTestId("impeach-alert").getByRole("link", { name: /Open committee/ }).click();
  await org.getByTestId("mon-impeach").waitFor({ timeout: 30000 });
  ok(/Moved India up/.test(await org.getByTestId("mon-discipline").innerText()), "SG sees the appeal history with the EB's action");
  await org.getByTestId("mon-impeach").getByLabel("New member").fill("Riya");
  await org.getByTestId("impeach-accept").click();
  await until(async () => {
    const x = await S();
    return x.impeach[0].status === "accepted" && x.chairs[0].name === "Riya" && x.ebChanges[0]?.from === "Aarush";
  }, "SG accepts: Riya replaces Aarush, change recorded");
  await shot(org, "05-sg-decided");

  step("Censure by the EB");
  await page.bringToFront();
  await page.getByTestId("disc-censure").click();
  await pick(page.getByTestId("censure-seat"), "Ind");
  await page.getByLabel("Censure reason").fill("Abusive language");
  await page.getByTestId("until-lift").click();
  await page.getByTestId("censure-save").click();
  await until(async () => (await S()).censures.some((c) => c.status === "active" && c.seat === "s0" && c.until === null), "India censured until lifted");
  await del.bringToFront();
  await del.getByTestId("censured").waitFor({ timeout: 15000 });
  ok(/You have been censured/.test(await del.getByTestId("censured").innerText()) && /Abusive language/.test(await del.getByTestId("censured").innerText()), "delegate sees the censured screen with the reason");
  ok((await del.getByRole("button", { name: /^Documents$/ }).count()) === 0, "censured delegate cannot see the committee tabs");
  await shot(del, "06-censured");
  await page.bringToFront();
  await page.getByTestId("censure-India").getByTestId("censure-lift").click();
  await until(async () => (await S()).censures[0].status === "lifted", "EB lifts the censure");
  await del.bringToFront();
  await until(async () => (await del.getByTestId("censured").count()) === 0, "delegate is back in the committee");

  step("Censure by motion: 2/3, EB overrules");
  await page.bringToFront();
  await page.getByTestId("censure-motion").click();
  await pick(page.getByTestId("censure-seat"), "Jap");
  await pick(page.getByTestId("censure-by"), "Bhu");
  await page.getByLabel("Censure reason").fill("Disrupts the committee");
  await page.getByTestId("censure-save").click();
  const row = page.getByTestId("censure-Japan");
  await row.waitFor();
  await row.getByLabel("For").fill("3");
  await row.getByTestId("record-vote").click();
  await until(async () => (await S()).censures.some((c) => c.how === "motion" && c.status === "passed"), "committee passes the censure (2/3)");
  await row.getByTestId("censure-overrule").click();
  await until(async () => (await S()).censures.some((c) => c.how === "motion" && c.status === "overruled"), "EB overrules it");
  await shot(page, "07-censure");

  step("Report keeps everything");
  const rp = await ctx.newPage();
  await rp.goto(`${BASE}/chamber/r/${code}/report`);
  await rp.getByText("Appeals, impeachment and censure").waitFor({ timeout: 30000 });
  const txt = await rp.locator("body").innerText();
  ok(/Aarush replaced by Riya/.test(txt), "report shows the old and the new EB member");
  ok(/placard twice/.test(txt) && /Moved India up/.test(txt), "report lists the appeal with the EB's action");
  ok(/Censure of India/.test(txt) && /Censure of Japan/.test(txt), "report lists both censures");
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
