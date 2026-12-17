/**
 * SMJMUN Chamber — Step 3 "Committees & allotment" end-to-end test (real browser).
 *
 * On the TEST conference (scripts/chamber-test-conference-setup.ts: UNSC 15
 * with a list, WHO 20 any country, DISEC 4 any country):
 *   1. 13 delegates with preferences come in from a sheet.
 *   2. Add a committee from a preset (Lok Sabha), edit one (WHO → fixed list
 *      from a country group), add + delete a throwaway one.
 *   3. Auto allot by preference: placed / full / no-match reported.
 *   4. Fill countries for UNSC from its list; P5 veto shown.
 *   5. "Delegates" on a card filters the list to that committee;
 *      "Still waiting" shows the unplaced ones.
 *
 * Clean up afterwards with
 *   npx tsx --env-file=.env scripts/chamber-conference-e2e-cleanup.ts
 * Needs the same setup as scripts/chamber-conference-e2e.mjs.
 */
import fs from "fs";
import os from "os";
import path from "path";
import { chromium } from "playwright-core";

const BASE = process.env.BASE || "http://localhost:3000";
const SHOTS = process.env.SHOTS || "";
const CHROME = process.env.CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const TEST_CONF = process.env.TEST_CONFERENCE || "Delhi confrence Mun 2027";

let passed = 0;
let failed = 0;
let page;
const ok = (cond, label) => {
  if (cond) passed++;
  else failed++;
  console.log(cond ? "  ✓" : "  ✗", label);
};
const step = (t) => console.log(`\n▸ ${t}`);
const shot = async (name) => SHOTS && page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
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
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `fail-${failed}.png`), fullPage: true }).catch(() => {});
}
function adminEmail() {
  const env = fs.readFileSync(".env", "utf8");
  return env.match(/^LIVE_COMMAND_ADMIN_EMAILS=(.*)$/m)[1].replace(/["']/g, "").split(/[,;\s]+/)[0].trim();
}

const E = (n) => `${n}@alloc.smjmun.test`;
const rows = [
  ["Aisha Khan", "unsc1", "UNSC"], ["Bhavya Jain", "unsc2", "Security Council"], ["Chirag Shah", "unsc3", "UNSC"],
  ["Dev Arora", "who1", "WHO"], ["Esha Gill", "who2", "World Health Organization"],
  ["Farhan Ali", "dis1", "DISEC"], ["Gauri Rao", "dis2", "DISEC"], ["Harsh Vyas", "dis3", "DISEC"], ["Inaya Sethi", "dis4", "DISEC"],
  ["Jai Bedi", "dis5", "DISEC"], ["Kavya Nanda", "dis6", "DISEC"],
  ["Laksh Puri", "ls1", "Lok Sabha"], ["Mira Dutt", "none1", ""],
];
const csv = ["Name,Email,School,Committee preference", ...rows.map(([n, e, p]) => `${n},${E(e)},Test School,${p}`)].join("\n");
const csvPath = path.join(os.tmpdir(), `alloc-${Date.now()}.csv`);
fs.writeFileSync(csvPath, csv);

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
try {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));

  step("Sign in, open the test conference");
  const email = adminEmail();
  const rc = await (await ctx.request.post(`${BASE}/api/session/auth/request-code`, { data: { email } })).json();
  ok((await ctx.request.post(`${BASE}/api/session/auth/verify`, { data: { email, code: rc.devCode } })).ok(), "signed in");
  await page.goto(`${BASE}/chamber/org#conference`);
  await page.evaluate(() => localStorage.removeItem("smj-dais:org-conference"));
  await page.reload();
  await until(async () => (await page.locator('[data-testid^="conf-"]', { hasText: TEST_CONF }).count()) > 0, "test conference listed", 60000);
  await page.locator('[data-testid^="conf-"]', { hasText: TEST_CONF }).first().click();
  await until(() => page.getByTestId("conference-workspace").isVisible(), "workspace open");

  step("Delegates with preferences");
  await page.getByTestId("upload-roster").click();
  await page.getByTestId("roster-file").setInputFiles(csvPath);
  await until(() => page.getByText("13 delegates", { exact: true }).isVisible(), "13 rows read");
  await page.getByTestId("roster-save").click();
  await until(() => page.getByTestId(`p-${E("unsc1")}`).isVisible(), "delegates in the list");

  step("Committees view");
  await page.getByTestId("view-committees").click();
  await until(() => page.getByTestId("committees-view").isVisible(), "committees view opens");
  for (const c of ["UNSC", "WHO", "DISEC"]) ok(await page.getByTestId(`committee-${c}`).isVisible(), `${c} card`);
  ok(/13/.test(await page.getByTestId("stat-waiting").innerText()), "13 still waiting");
  ok(/3 asked/i.test(await page.getByTestId("committee-UNSC").innerText()), "UNSC: 3 asked for it (alias “Security Council” counted)");
  ok(/6 asked/i.test(await page.getByTestId("committee-DISEC").innerText()) && /More asked than seats/i.test(await page.getByTestId("committee-DISEC").innerText()), "DISEC: 6 asked for 4 seats, flagged");
  await shot("a1-committees");

  step("Add a committee from a preset");
  await page.getByTestId("add-committee").click();
  await page.getByTestId("preset-input").fill("lok");
  await page.keyboard.press("Enter");
  ok((await page.getByTestId("committee-short").inputValue()) === "Lok Sabha", "preset fills the names");
  await page.getByTestId("committee-seats").fill("10");
  await page.getByTestId("committee-save").click();
  await until(() => page.getByTestId("committee-Lok Sabha").isVisible(), "Lok Sabha card appears");
  ok(((await page.getByTestId("committee-Lok Sabha").locator("img").first().getAttribute("src")) ?? "").includes("emblem-in"), "with the Emblem of India");

  step("UNSC preset brings its 15 countries and P5 veto");
  await page.getByTestId("add-committee").click();
  await page.getByTestId("preset-input").fill("unsc");
  await page.keyboard.press("Enter");
  ok((await page.getByTestId("country-list").locator("span.rounded-full").count()) === 15, "15 countries filled in");
  ok((await page.getByTestId("country-list").getByText("VETO").count()) === 5, "P5 marked VETO");
  ok((await page.getByTestId("committee-seats").inputValue()) === "15", "seats = 15");
  await shot("a2-unsc-form");
  await page.getByTestId("committee-short").fill("UNSC2");
  await page.getByTestId("committee-save").click();
  await until(() => page.getByTestId("committee-UNSC2").isVisible(), "second UNSC added");
  ok(/Veto · 5/i.test(await page.getByTestId("committee-UNSC2").innerText()), "card shows the veto");
  page.once("dialog", (dlg) => void dlg.accept());
  await page.getByRole("button", { name: "Delete UNSC2" }).click();
  await until(async () => (await page.getByTestId("committee-UNSC2").count()) === 0, "empty committee deleted");

  step("Edit WHO → fixed list from a group");
  await page.getByTestId("edit-WHO").click();
  await page.getByTestId("fixed-list").click();
  await page.getByRole("button", { name: "G7", exact: true }).click();
  ok((await page.getByTestId("country-list").locator("span.rounded-full").count()) === 7, "G7 added (7 countries)");
  await page.getByTestId("country-add").fill("indi");
  await page.keyboard.press("Enter");
  ok((await page.getByTestId("country-list").innerText()).includes("India"), "India added by search");
  await page.getByTestId("committee-save").click();
  await until(async () => /8 on the list free/.test(await page.getByTestId("committee-WHO").innerText()), "WHO now has a list of 8");

  step("Auto allot by preference");
  await page.getByTestId("auto-allot").click();
  await until(() => page.getByTestId("auto-report").isVisible(), "report shown");
  const rep = await page.getByTestId("auto-report").innerText();
  await shot("a3-auto");
  ok(/10 placed by preference/.test(rep), "10 placed (UNSC 3, WHO 2, DISEC 4, Lok Sabha 1)");
  ok(/3 still waiting/.test(rep), "3 still waiting");
  ok(/2 asked for a committee that's full/.test(rep), "2 couldn't fit in DISEC");
  ok(/1 gave no preference/.test(rep), "1 had no preference");
  await until(async () => /4\s*\/\s*4 seats/.test(await page.getByTestId("committee-DISEC").innerText()), "DISEC full 4/4");

  step("Fill countries in UNSC");
  await page.getByTestId("fill-UNSC").click();
  await until(async () => /3 of 3 have a country/.test(await page.getByTestId("committee-UNSC").innerText()), "UNSC: 3 of 3 have a country");
  ok(/12 of 15 on the list free/.test(await page.getByTestId("committee-UNSC").innerText()), "12 of 15 still free");

  step("Live rooms from the committees");
  ok(/Create 4 rooms/i.test(await page.getByTestId("rooms-create").innerText()), "offers to create 4 rooms");
  await page.getByTestId("rooms-create").click();
  await until(() => page.getByTestId("room-report").isVisible(), "room report shown", 60000);
  const rr = await page.getByTestId("room-report").innerText();
  ok((rr.match(/Created/gi) || []).length >= 4, "4 rooms created");
  ok(/No country yet, so no seat: .*Farhan Ali/.test(rr), "DISEC delegates without a country are reported");
  await until(() => page.getByTestId("room-UNSC").isVisible(), "UNSC card shows its room");
  const unscRoom = await page.getByTestId("room-UNSC").innerText();
  const code = unscRoom.match(/\b([A-Z0-9]{6})\b/)?.[1];
  ok(!!code && /3 delegations · 3 with a delegate/.test(unscRoom), `UNSC room ${code}: 3 delegations, all named`);
  const st = await (await page.request.get(`${BASE}/api/dais/org/rooms/${code}`)).json();
  const seatAisha = st.state.seats.find((x) => x.person === "Aisha Khan");
  ok(!!seatAisha && seatAisha.school === "Test School", `seat ${seatAisha?.name} carries Aisha Khan · Test School`);
  ok(st.state.committee.short === "UNSC" && st.state.event === TEST_CONF, "room named UNSC, event = conference");
  ok(st.state.settings.voting.veto === "custom" && st.state.settings.voting.vetoCustom.length === st.state.seats.filter((x) => ["China", "France", "Russia", "United Kingdom", "United States"].includes(x.name)).length, "veto set for the P5 seats in the room");
  ok(/All rooms made/i.test(await page.getByTestId("rooms-create").innerText()), "nothing left to create");
  ok(/0 delegations/.test(await page.getByTestId("room-WHO").innerText()), "WHO room has no seats until its delegates get a country");
  await shot("a3b-rooms");
  // the delegate's join screen shows who each seat is for
  const pub = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await pub.goto(`${BASE}/chamber/join?code=${code}`);
  await until(() => pub.getByText("Aisha Khan").isVisible(), "join screen shows Aisha Khan under her country", 45000);
  await pub.getByPlaceholder("Find your country or your name…").fill("bhavya");
  ok((await pub.locator('[data-testid^="seat-"]').count()) === 1, "searching her own name finds the seat");
  await pub.locator('[data-testid^="seat-"]').first().click();
  ok((await pub.locator("#nm").inputValue()) === "Bhavya Jain", "picking the seat fills in her name");
  ok(!(await pub.content()).includes("Test School"), "school isn't shown on the public join screen");
  if (SHOTS) await pub.screenshot({ path: path.join(SHOTS, "a3c-join.png") });
  await pub.context().close();

  step("Allotment changes → Update room");
  await page.getByTestId("show-WHO").click();
  await until(() => page.getByTestId("committee-filter").isVisible(), "WHO delegates");
  await page.getByTestId(`pick-country-${E("who1")}`).click();
  await page.getByTestId("country-search").fill("japan");
  await page.keyboard.press("Enter");
  await until(async () => /Japan/.test(await page.getByTestId(`p-${E("who1")}`).innerText()), "Dev Arora gets Japan");
  await page.getByTestId(`pick-country-${E("who2")}`).click();
  await page.getByTestId("country-search").fill("india");
  await page.keyboard.press("Enter");
  await until(async () => /India/.test(await page.getByTestId(`p-${E("who2")}`).innerText()), "Esha Gill gets India");
  await page.getByTestId("committee-filter").click();
  await page.getByTestId("view-committees").click();
  await page.getByTestId("room-update-WHO").click();
  await until(async () => /Updated/i.test(await page.getByTestId("room-report").innerText()), "WHO room updated", 60000);
  await until(async () => /2 delegations · 2 with a delegate/.test(await page.getByTestId("room-WHO").innerText()), "WHO room now has Japan + India, both named");
  ok(/Added: (Japan, India|India, Japan)/.test(await page.getByTestId("room-report").innerText()), "report names the added countries");
  await page.getByTestId("rooms-update").click();
  await until(async () => /Up to date/i.test(await page.getByTestId("room-report").innerText()), "updating again changes nothing");

  step("Jump to delegates");
  await page.getByTestId("show-UNSC").click();
  await until(() => page.getByTestId("committee-filter").isVisible(), "filtered to UNSC");
  ok((await page.locator('[data-testid^="p-"]').count()) === 3, "3 UNSC delegates shown");
  ok(/China|France|Russia/.test(await page.getByTestId(`p-${E("unsc1")}`).innerText()), "with countries from the list");
  await page.getByTestId("committee-filter").click();
  await page.getByTestId("view-committees").click();
  await page.getByTestId("stat-waiting").click();
  await until(async () => (await page.locator('[data-testid^="p-"]').count()) === 3, "“Still waiting” → the 3 unplaced");
  ok((await page.getByTestId("filter-unallotted").innerText()).includes("3"), "Not allotted (3)");
  await shot("a4-waiting");

  step("Phone width");
  await page.getByTestId("view-committees").click();
  await page.setViewportSize({ width: 390, height: 844 });
  await sleep(500);
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), "no sideways scroll at 390px");
  await shot("a5-mobile");

  ok(errors.length === 0, `no page errors${errors.length ? `: ${errors.join(" | ")}` : ""}`);
} finally {
  await browser.close();
  fs.rmSync(csvPath, { force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
