/**
 * SMJMUN Chamber — organizer "Conference" tab end-to-end test (real browser).
 *
 *   1. Organizer signs in; with no conference chosen, the desk opens on the
 *      Conference tab and lists the website's conferences.
 *   2. Picks one (opens its workspace if needed), imports the website's
 *      registrations, sees the import report.
 *   3. Adds one delegate by hand, then uploads a delegate sheet (CSV) with a
 *      bad row and a duplicate; re-uploading the same sheet adds no one.
 *   4. The choice is remembered: reload → conference chip in the header.
 *
 * Test delegates use @e2e.smjmun.test emails. Remove them afterwards with
 *   npx tsx scripts/chamber-conference-e2e-cleanup.ts
 *
 * Needs: dev server on BASE (default http://localhost:3000) with
 * SESSION_AUTH_BYPASS=true, an admin email in LIVE_COMMAND_ADMIN_EMAILS,
 * Google Chrome and playwright-core. Run a copy from a folder that has
 * playwright-core installed, with cwd = repo (reads .env from cwd).
 */
import fs from "fs";
import os from "os";
import path from "path";
import { chromium } from "playwright-core";

const BASE = process.env.BASE || "http://localhost:3000";
const SHOTS = process.env.SHOTS || "";
const CHROME = process.env.CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe";

let passed = 0;
let failed = 0;
const ok = (cond, label) => {
  if (cond) passed++;
  else failed++;
  console.log(cond ? "  ✓" : "  ✗", label);
};
const step = (t) => console.log(`\n▸ ${t}`);
const shot = async (page, name) => SHOTS && page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, label, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      if (await fn()) return ok(true, label);
    } catch {
      /* retry */
    }
    await sleep(400);
  }
  ok(false, `${label} (timed out)`);
  if (SHOTS && globalThis.__page) await globalThis.__page.screenshot({ path: path.join(SHOTS, `fail-${failed}.png`), fullPage: true }).catch(() => {});
}
function adminEmail() {
  if (process.env.ADMIN_EMAIL) return process.env.ADMIN_EMAIL;
  const env = fs.readFileSync(".env", "utf8");
  return env.match(/^LIVE_COMMAND_ADMIN_EMAILS=(.*)$/m)[1].replace(/["']/g, "").split(/[,;\s]+/)[0].trim();
}

const stamp = Date.now().toString(36);
const one = `solo-${stamp}@e2e.smjmun.test`;
const csv = [
  "Delegate list from the form",
  "Timestamp,Full Name,Email Address,WhatsApp,School / Institution,City,Committee preference",
  `1,Aarav Kumar,aarav-${stamp}@e2e.smjmun.test,98000,DPS Indore,Indore,UNSC`,
  `2,Riya Sen,not-an-email,,,,`,
  `3,Kabir Das,kabir-${stamp}@e2e.smjmun.test,,St. Mary,Bhopal,WHO`,
  `4,Kabir Again,kabir-${stamp}@e2e.smjmun.test,,,,`,
  `5,Meera Iyer,meera-${stamp}@e2e.smjmun.test,,,,DISEC`,
].join("\n");
const csvPath = path.join(os.tmpdir(), `roster-${stamp}.csv`);
fs.writeFileSync(csvPath, csv);

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
try {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const page = await ctx.newPage();
  globalThis.__page = page;
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));

  step("Sign in");
  const email = adminEmail();
  const rc = await (await ctx.request.post(`${BASE}/api/session/auth/request-code`, { data: { email } })).json();
  ok(!!rc.devCode, "sign-in code issued (dev)");
  ok((await ctx.request.post(`${BASE}/api/session/auth/verify`, { data: { email, code: rc.devCode } })).ok(), "organizer signed in");

  step("Conference picker");
  await page.goto(`${BASE}/chamber/org`);
  await page.evaluate(() => localStorage.removeItem("smj-dais:org-conference"));
  await page.goto(`${BASE}/chamber/org`);
  await until(() => page.getByTestId("conference-picker").isVisible(), "opens on the Conference tab when none is chosen");
  await until(async () => (await page.locator('[data-testid^="conf-"]').count()) > 0, "website conferences listed");
  await shot(page, "1-picker");
  const cards = page.locator('[data-testid^="conf-"]');
  const n = await cards.count();
  let pick = 0;
  for (let i = 0; i < n; i++) {
    if (/[1-9]\d* paid/.test(await cards.nth(i).innerText())) {
      pick = i;
      break;
    }
  }
  const title = (await cards.nth(pick).locator(".text-base").innerText()).trim();
  console.log(`    using “${title}”`);
  await cards.nth(pick).click();
  await until(() => page.getByTestId("conference-workspace").isVisible(), "workspace opens");
  ok((await page.locator("h1").first().innerText()).includes(title), "header shows the conference");

  step("Import from website");
  await page.getByTestId("import-website").click();
  await until(() => page.getByTestId("import-report").isVisible(), "import report shown", 90000);
  const report = await page.getByTestId("import-report").innerText();
  console.log(`    ${report.split("\n")[0]}`);
  ok(/Imported \d+ website registration/.test(report), "report counts registrations");
  // second import is idempotent
  await page.getByTestId("import-website").click();
  await until(async () => /0 new/.test(await page.getByTestId("import-report").innerText()), "second import adds nobody");
  await shot(page, "2-imported");

  step("Add one by hand");
  await page.getByTestId("add-delegate").click();
  await page.fill("#af", "Solo");
  await page.fill("#al", "Tester");
  await page.fill("#ae", one);
  await page.fill("#as", "Test School");
  await page.getByTestId("pref-input").click();
  await until(() => page.getByTestId("pref-list").isVisible(), "committee list opens on click");
  ok((await page.getByTestId("pref-list").locator('[role="option"]').count()) > 0, "list has committees");
  await shot(page, "2b-pref-open");
  await page.getByTestId("pref-input").fill("hrc");
  await page.keyboard.press("Enter");
  ok((await page.getByTestId("pref-input").inputValue()) === "UNHRC", "typing filters, Enter picks");
  ok(!(await page.getByTestId("pref-list").isVisible().catch(() => false)), "list closes after picking");
  await page.getByTestId("add-save").click();
  await until(() => page.getByTestId(`p-${one}`).isVisible(), "manual delegate appears in the list");
  ok(/Added/i.test(await page.getByTestId(`p-${one}`).innerText()), "tagged as added by organizer");
  await page.getByTestId("add-delegate").click();
  await page.fill("#af", "Dup");
  await page.fill("#al", "Tester");
  await page.fill("#ae", one);
  await page.getByTestId("add-save").click();
  await until(() => page.getByText(/already a participant/).isVisible(), "duplicate email refused");
  await page.keyboard.press("Escape");

  step("Upload a delegate sheet");
  await page.getByTestId("upload-roster").click();
  await page.getByTestId("roster-file").setInputFiles(csvPath);
  await until(() => page.getByText("3 delegates", { exact: true }).isVisible(), "3 usable rows found");
  ok(await page.getByText("2 rows skipped").isVisible(), "bad email + duplicate skipped");
  await shot(page, "3-upload-preview");
  await page.getByTestId("roster-save").click();
  await until(() => page.getByTestId("sheet-report").isVisible(), "review report shown (sheet had skipped rows)");
  ok(/2 rows need your review/.test(await page.getByTestId("sheet-report").innerText()), "report lists the 2 skipped rows");
  await page.getByTestId("sheet-done").click();
  await until(() => page.getByTestId(`p-kabir-${stamp}@e2e.smjmun.test`).isVisible(), "sheet delegates in the list");
  const kabir = await page.getByTestId(`p-kabir-${stamp}@e2e.smjmun.test`).innerText();
  ok(/Kabir/.test(kabir) && /St\. Mary/.test(kabir) && /WHO/.test(kabir), "name, school and preference kept");
  ok(/Aarav/.test(await page.getByTestId(`p-aarav-${stamp}@e2e.smjmun.test`).innerText()), "full name split into first/last");
  // re-upload: nobody new
  const before = await page.locator('[data-testid^="p-"]').count();
  await page.getByTestId("upload-roster").click();
  await page.getByTestId("roster-file").setInputFiles(csvPath);
  await until(() => page.getByTestId("roster-save").isVisible(), "re-upload preview");
  await page.getByTestId("roster-save").click();
  await until(async () => /Added\s*0\s*Already here\s*3/i.test(await page.getByTestId("sheet-report").innerText()), "re-upload adds nobody (3 already here)");
  await page.getByTestId("sheet-done").click();
  ok((await page.locator('[data-testid^="p-"]').count()) === before, "list unchanged");

  step("Filters and memory");
  await page.getByRole("button", { name: "Added by you" }).click();
  await until(async () => (await page.locator('[data-testid^="p-"]').count()) >= 4, "“Added by you” filter shows manual delegates");
  await page.getByRole("button", { name: "All", exact: true }).click();
  await shot(page, "4-list");
  await page.goto(`${BASE}/chamber/org#live`);
  await page.reload();
  await until(() => page.getByTitle("Change conference").isVisible(), "conference chip in the header on other tabs");
  ok((await page.getByTitle("Change conference").innerText()).trim() === title, "chip names the chosen conference");
  await page.getByTitle("Change conference").click();
  await until(() => page.getByTestId("conference-workspace").isVisible(), "chip opens the conference tab");
  await page.getByTestId("change-conference").click();
  await until(() => page.getByTestId("conference-picker").isVisible(), "“All conferences” goes back to the picker");

  step("Sheet with Committee + Country columns (test conference)");
  const TEST_CONF = process.env.TEST_CONFERENCE || "Delhi confrence Mun 2027";
  await until(async () => (await page.locator('[data-testid^="conf-"]', { hasText: TEST_CONF }).count()) > 0, `test conference “${TEST_CONF}” listed (run scripts/chamber-test-conference-setup.ts first)`, 60000);
  await page.locator('[data-testid^="conf-"]', { hasText: TEST_CONF }).first().click();
  await until(() => page.getByTestId("conference-workspace").isVisible(), "test conference opens");
  await page.getByTestId("upload-roster").click();
  await page.getByTestId("roster-file").setInputFiles(path.resolve("scripts/fixtures/chamber-test-delegates.csv"));
  await until(() => page.getByText("19 delegates", { exact: true }).isVisible(), "19 usable rows of 21");
  ok(await page.getByText("2 rows skipped").isVisible(), "bad email + repeated email skipped");
  ok((await page.getByTestId("clash-count").innerText()).includes("2 duplicate"), "preview flags 2 duplicate countries (China, japan)");
  ok((await page.getByTestId("clash-row").count()) === 2, "both clash rows highlighted");
  await shot(page, "5-allot-preview");
  await page.getByTestId("roster-save").click();
  await until(() => page.getByTestId("sheet-report").isVisible(), "allotment report shown");
  const rep = await page.getByTestId("sheet-report").innerText();
  await shot(page, "6-allot-report");
  ok(/Added\s*19/i.test(rep), "19 added");
  ok(/Put in a committee\s*16/i.test(rep), "16 placed in a committee");
  ok(/Given a country\s*14/i.test(rep), "14 given a country (USA/UK/Russia names understood, India off the list allowed)");
  ok(/6 rows need your review/.test(rep), "6 rows to review");
  ok(/China in UNSC is already taken by Diya Patel/.test(rep), "duplicate China caught");
  ok(/Japan in WHO is already taken by Myra Kapoor/.test(rep), "duplicate japan/Japan caught");
  ok(!/isn't on UNSC's country list/.test(rep), "a country off the committee list is still given (India)");
  ok(/DISEC is full/.test(rep), "full committee caught");
  ok(/Committee “Lok Sabha” isn't set up/.test(rep), "unknown committee caught");
  await page.getByTestId("sheet-done").click();
  const S = (n) => `${n}@sample.smjmun.test`;
  ok(/United States/.test(await page.getByTestId(`p-${S("aarav.sharma")}`).innerText()), "USA → United States");
  ok(/Russian Federation/.test(await page.getByTestId(`p-${S("ananya.rao")}`).innerText()), "Russia → Russian Federation (committee’s spelling)");

  step("A → Z order");
  const names = await page.locator('[data-testid^="p-"] .text-sm.font-bold').allInnerTexts();
  const sorted = [...names].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
  ok(names.length > 10 && names.join("|") === sorted.join("|"), "list sorted by name A→Z");

  step("Allot from the list");
  await page.getByTestId(`pick-country-${S("arjun.nair")}`).click();
  await until(() => page.getByTestId("country-search").isVisible(), "country picker opens");
  const china = page.locator(".d-pop button", { hasText: "China" });
  ok(/Taken by Diya Patel/.test(await china.innerText()) && (await china.isDisabled()), "taken country shown as taken, can't be picked");
  await shot(page, "7-country-picker");
  await page.getByTestId("country-search").fill("pana");
  await page.keyboard.press("Enter");
  await until(async () => /Panama/.test(await page.getByTestId(`p-${S("arjun.nair")}`).innerText()), "Arjun gets Panama");
  await page.getByTestId(`pick-committee-${S("aryan.malhotra")}`).click();
  await page.locator(".d-pop button", { hasText: "WHO" }).first().click();
  await until(async () => /WHO/.test(await page.getByTestId(`pick-committee-${S("aryan.malhotra")}`).innerText()), "Aryan put in WHO");
  ok(((await page.getByTestId(`pick-committee-${S("aryan.malhotra")}`).locator("img").getAttribute("src")) ?? "").includes("/chamber/committees/who.png"), "WHO shows the real WHO logo");
  await page.getByTestId(`pick-country-${S("aryan.malhotra")}`).click();
  await page.getByTestId("country-search").fill("kenya");
  await page.keyboard.press("Enter");
  await until(async () => /Kenya/.test(await page.getByTestId(`p-${S("aryan.malhotra")}`).innerText()), "Aryan gets Kenya");
  await page.getByTestId(`pick-committee-${S("rudra.sinha")}`).click();
  ok(await page.locator(".d-pop button", { hasText: "DISEC" }).first().isDisabled(), "full committee can't be picked");
  ok(/4\/4/.test(await page.locator(".d-pop button", { hasText: "DISEC" }).first().innerText()), "seat count 4/4 shown");
  await page.keyboard.press("Escape");
  // moving committee clears the country
  await page.getByTestId(`pick-committee-${S("kiaan.das")}`).click();
  await page.locator(".d-pop button", { hasText: "WHO" }).first().click();
  await until(async () => /Choose country/.test(await page.getByTestId(`pick-country-${S("kiaan.das")}`).innerText()), "moving Kiaan to WHO clears his country");
  await shot(page, "8-list-allotted");

  step("Phone width");
  await page.setViewportSize({ width: 390, height: 844 });
  await sleep(500);
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), "no sideways scroll at 390px");
  await shot(page, "9-mobile");
  await page.setViewportSize({ width: 1360, height: 900 });

  ok(errors.length === 0, `no page errors${errors.length ? `: ${errors.join(" | ")}` : ""}`);
} finally {
  await browser.close();
  fs.rmSync(csvPath, { force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
