/**
 * SMJMUN Chamber — founder review round 2, step 4 in a real browser: draft
 * resolution authors and signatories (one DR per author), joint statements
 * (subject, 2+ authors, EB reject), friendly vs normal amendments with
 * remarks, and the Secretariat General's draft resolution pop-ups.
 *
 *   node scripts/chamber-review2-step4-e2e.mjs     (BASE=http://localhost:3100)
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
const shot = async (p, n) => SHOTS && p.screenshot({ path: path.join(SHOTS, `step4-${n}.png`) });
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
  step("Room live");
  const email = adminEmail();
  const rc = await (await ctx.request.post(`${BASE}/api/session/auth/request-code`, { data: { email } })).json();
  await ctx.request.post(`${BASE}/api/session/auth/verify`, { data: { email, code: rc.devCode } });
  const created = await (await ctx.request.post(`${BASE}/api/dais/rooms`, { data: {} })).json();
  code = created.code;
  token = created.token;
  await act([
    { type: "committee.set", short: "WHO", full: "World Health Organization", icon: "un", topic: "Step 4 test" },
    { type: "event.set", event: "Review2 E2E Conference" },
    { type: "chairs.set", chairs: [{ id: "c1", name: "Aarush" }] },
    { type: "seats.add", seats: ["India", "Bhutan", "Japan", "Argentina"].map((n, i) => ({ id: `s${i}`, name: n })) },
    { type: "session.start" },
    { type: "att.all", v: "PV" },
    { type: "session.begin" },
  ]);
  await page.goto(`${BASE}/chamber`);
  await page.evaluate(([c, t]) => {
    localStorage.setItem(`smj-dais:${c}`, JSON.stringify({ token: t, kind: "chair", name: "Aarush", chairId: "c1" }));
    localStorage.setItem("smj-dais:tutorial", "1");
  }, [code, token]);
  await page.goto(`${BASE}/chamber/r/${code}`);
  await btn(/^Documents/).first().waitFor({ timeout: 30000 });

  // the Secretariat General desk in a second tab, already open
  const org = await ctx.newPage();
  org.on("pageerror", (e) => errors.push(`org: ${e.message}`));
  await org.goto(`${BASE}/chamber/org#live`);
  await org.getByTestId("overview").waitFor({ timeout: 30000 });
  await sleep(6000); // first poll remembers what already happened

  step("Draft resolution: authors and signatories");
  await page.bringToFront();
  await btn(/^Documents/).first().click();
  await page.getByTestId("doc-tab-dr").click();
  await btn(/Submit new/).click();
  await page.locator("#dt").fill("Funding the pandemic response");
  await pick(page.getByTestId("doc-authors"), "Ind");
  await pick(page.getByTestId("doc-authors"), "Jap");
  await pick(page.getByTestId("doc-signatories"), "Bhu");
  await shot(page, "01-submit-dr");
  await page.getByTestId("doc-submit").click();
  await until(async () => {
    const s = await S();
    const d = s.docs.find((x) => x.kind === "dr");
    return d && d.authors.join() === "s0,s2" && d.sponsors.join() === "s1" && d.status === "submitted";
  }, "DR 1: authors India, Japan · signatory Bhutan");
  ok(/Authors:/.test(await body()) && /Signatories:/.test(await body()), "card shows Authors and Signatories");

  await btn(/Submit new/).click();
  await page.getByTestId("doc-authors").locator("input").fill("Ind");
  await sleep(300);
  ok((await page.getByRole("option", { name: /India/ }).count()) === 0 && /Already authors of another draft/.test(await body()), "India (author of DR 1) is not offered as an author again");
  await page.getByTestId("doc-authors").locator("input").fill("");
  await page.locator("#dt").fill("Vaccines for all");
  await pick(page.getByTestId("doc-authors"), "Arg");
  await pick(page.getByTestId("doc-signatories"), "Ind");
  await page.getByTestId("doc-submit").click();
  await until(async () => (await S()).docs.filter((x) => x.kind === "dr").length === 2, "DR 2: Argentina authors, India signs");

  step("Secretariat General pop-up: DR uploaded and approved");
  await org.bringToFront();
  await org.getByTestId("dr-alert").waitFor({ timeout: 20000 });
  ok(/uploaded and approved/i.test(await org.getByTestId("dr-alert").innerText()), "SG sees “Draft resolution uploaded and approved”");
  await shot(org, "02-sg-dr-alert");
  while (await org.getByTestId("dr-alert").count()) {
    await org.getByTestId("dr-alert").getByRole("button", { name: /^OK/ }).click();
    await sleep(200);
  }

  step("Joint statement: subject, 2+ authors, EB rejects off-topic");
  await page.bringToFront();
  await page.getByTestId("doc-tab-js").click();
  await btn(/Submit new/).click();
  await page.locator("#dt").fill("Shared rivers pledge");
  await page.locator("#ds").fill("Clean water across borders");
  await pick(page.getByTestId("doc-authors"), "Bhu");
  ok(await page.getByTestId("doc-submit").isDisabled(), "one author is not enough");
  await pick(page.getByTestId("doc-authors"), "Ind");
  await page.getByTestId("doc-submit").click();
  await until(async () => (await S()).docs.some((x) => x.kind === "js" && x.subject === "Clean water across borders" && x.authors.length === 2), "JS 1 with subject and 2 authors");
  ok(/World Health Organization/.test(await body()) && /Subject:/.test(await body()), "JS card shows the format: event · committee · Joint Statement n · subject");
  await shot(page, "03-js");
  const js = (await S()).docs.find((x) => x.kind === "js");
  await page.getByTestId(`reject-${js.code}`).click();
  await until(async () => (await S()).docs.find((x) => x.id === js.id)?.status === "rejected", "EB rejects the joint statement");

  step("Amendments: friendly (authors accept) and normal (vote)");
  let s = await S();
  const dr1 = s.docs.find((x) => x.kind === "dr" && x.title.startsWith("Funding"));
  await act([
    { type: "amend.raise", amend: { id: "am1", doc: dr1.id, by: "s1", clause: "2", op: "add", unit: "word", to: "urgently" } },
    { type: "amend.raise", amend: { id: "am2", doc: dr1.id, by: "s3", clause: "3", op: "delete", unit: "line", from: "all states" } },
  ]);
  await page.getByTestId("doc-tab-dr").click();
  await page.getByTestId(`amends-${dr1.code}`).click();
  await page.getByTestId("authors-answer-A1").waitFor();
  await page.getByTestId("authors-answer-A1").getByRole("button", { name: /Japan/ }).click();
  await page.getByTestId("friendly-A1").click();
  await until(async () => {
    const a = (await S()).amends.find((x) => x.id === "am1");
    return a.kind === "friendly" && a.status === "passed" && a.answeredBy === "s2";
  }, "A1 accepted by the authors (Japan): friendly, passed without a vote");
  ok((await page.getByTestId("amend-A1").getByRole("button", { name: /Roll-call vote/ }).count()) === 0, "no vote buttons on a friendly amendment");
  await page.getByTestId("authors-answer-A2").getByRole("button", { name: /India/ }).click();
  await page.getByTestId("normal-A2").click();
  await until(async () => (await S()).amends.find((x) => x.id === "am2").kind === "normal", "A2 refused by the authors: normal");
  await until(async () => (await page.getByTestId("amend-A2").getByRole("button", { name: /Roll-call vote/ }).count()) === 1, "A2 now offers the vote");
  await shot(page, "04-amendments");
  await page.getByTestId("amend-remarks-A1").click();
  await page.getByTestId("remark-modal").waitFor();
  ok((await page.getByTestId("remark-row-Bhutan").count()) === 1 && (await page.getByTestId("remark-row-Japan").count()) === 1, "remarks for who raised it (Bhutan) and who answered (Japan)");
  await page.getByTestId("remark-row-Japan").locator("textarea").fill("Answered for the bloc clearly");
  await page.getByTestId("remark-modal-save").click();
  await until(async () => (await S()).log.some((e) => e.t === "remark" && e.seat === "s2" && e.ref === "am1"), "author's remark saved against A1");

  step("Secretariat General pop-up: debate started");
  await act([{ type: "intro.open", doc: dr1.id }]);
  await org.bringToFront();
  // any earlier alert still queued (e.g. the second DR) is dismissed first
  await until(async () => {
    const a = org.getByTestId("dr-alert");
    if (!(await a.count())) return false;
    if (/Debate on the draft resolution has started/i.test(await a.innerText())) return true;
    await a.getByRole("button", { name: /^OK/ }).click();
    return false;
  }, "SG sees “Debate on the draft resolution has started”", 30000);
  await shot(org, "05-sg-debate");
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
