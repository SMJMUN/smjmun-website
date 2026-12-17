/**
 * SMJMUN Chamber — organizer → committee end-to-end test (real browser).
 *
 *   1. Organizer signs in, sets up a conference: 6 committees from one
 *      allotment sheet (country + student + school), gets the codes.
 *   2. A chair joins committee #1 with the session code + chair code and runs
 *      it from the UI: start session, roll call, GSL speakers, timer, a
 *      moderated caucus motion, a vote.
 *   3. The organizer's monitor shows all of it live: floor, speaker, queue,
 *      motions, vote tally, every delegate's status and activity.
 *   4. Messages: organizer broadcast → banner in the room → chair "Got it" →
 *      receipt on the organizer desk; organizer ↔ chairs private messages.
 *   5. Listen-in: organizer asks, the chair turns on the room mic (Chrome's
 *      fake microphone), the organizer hears decoded audio.
 *   6. Clean-up: the organizer deletes the six test committees.
 *
 * Needs: dev server on BASE (default http://localhost:3000) with
 * SESSION_AUTH_BYPASS=true, an admin email in LIVE_COMMAND_ADMIN_EMAILS,
 * Google Chrome, and playwright-core (npm i -D playwright-core or npx).
 *   node scripts/chamber-e2e.mjs            (SHOTS=dir to save screenshots)
 */
import fs from "fs";
import os from "os";
import path from "path";
import { chromium } from "playwright-core";

const BASE = process.env.BASE || "http://localhost:3000";
const SHOTS = process.env.SHOTS || "";
const CHROME = process.env.CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const KEEP = process.env.KEEP === "1"; // keep the test committees

let passed = 0;
let failed = 0;
const ok = (cond, label) => {
  if (cond) {
    passed++;
    console.log("  ✓", label);
  } else {
    failed++;
    console.log("  ✗", label);
  }
};
const step = (t) => console.log(`\n▸ ${t}`);
const shot = async (page, name, full = false) => SHOTS && page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: full });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, label, ms = 20000) {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) {
    try {
      last = await fn();
      if (last) return ok(true, label);
    } catch {
      /* retry */
    }
    await sleep(400);
  }
  ok(false, `${label} (timed out)`);
}

function adminEmail() {
  if (process.env.ADMIN_EMAIL) return process.env.ADMIN_EMAIL;
  const env = fs.readFileSync(path.join(process.cwd(), ".env"), "utf8");
  return env.match(/^LIVE_COMMAND_ADMIN_EMAILS=(.*)$/m)[1].replace(/["']/g, "").split(",")[0].trim();
}

// ── allotment sheet: 6 committees, a delegate (student + school) per country ──
const STAMP = Date.now().toString(36).toUpperCase();
const EVENT = `E2E Conference ${STAMP}`;
const COMMITTEES = [
  ["UNSC", "The situation in Haiti", "Peter Shah; Riya Kapoor", ["United States", "United Kingdom", "France", "Russia", "China", "India", "Brazil", "Japan", "Kenya", "Ghana", "Mexico", "Norway", "Pakistan", "Egypt", "Germany"]],
  ["UNHRC", "The right to privacy in the digital age", "Arjun Menon", ["India", "France", "Brazil", "Canada", "Chile", "Egypt", "Japan", "Kenya"]],
  ["WHO", "Strengthening health systems after pandemics", "Meera Iyer", ["Brazil", "Japan", "Nigeria", "Italy", "Spain", "Indonesia"]],
  ["DISEC", "Small arms trade", "Kabir Rao", ["Russia", "China", "Iran", "Israel", "Turkey", "Ukraine"]],
  ["UNEP", "Plastic pollution", "Sara Khan", ["Australia", "Fiji", "Maldives", "Norway", "Germany"]],
  ["AIPPM", "Federalism and states' rights", "Dev Malhotra", ["Narendra Modi", "Rahul Gandhi", "Mamata Banerjee", "Arvind Kejriwal"]],
];
const FIRST = ["Aarav", "Diya", "Kabir", "Ananya", "Vihaan", "Ira", "Reyansh", "Myra", "Arjun", "Sara", "Vivaan", "Anika"];
const SCHOOLS = ["Delhi Public School", "Modern School", "Springdales School", "St. Columba's School", "Sanskriti School"];
let n = 0;
const csv = ["Committee,Agenda,Country,Delegate name,School,Chairs"];
for (const [c, agenda, chairs, countries] of COMMITTEES) {
  countries.forEach((country, i) => {
    const who = `${FIRST[n % FIRST.length]} ${String.fromCharCode(65 + (n % 26))}.`;
    csv.push([c, i === 0 ? agenda : "", country, who, SCHOOLS[n % SCHOOLS.length], i === 0 ? chairs : ""].map((x) => `"${x}"`).join(","));
    n++;
  });
}
const TOTAL = n;
const sheetPath = path.join(os.tmpdir(), `smj-allot-${STAMP}.csv`);
fs.writeFileSync(sheetPath, csv.join("\n"));

const b = await chromium.launch({
  executablePath: CHROME,
  headless: process.env.HEADED !== "1",
  args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"],
});
const orgCtx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const chairCtx = await b.newContext({ viewport: { width: 1440, height: 900 }, permissions: ["microphone"] });
const org = await orgCtx.newPage();
const chair = await chairCtx.newPage();
const errors = [];
for (const [who, p] of [["organizer", org], ["chair", chair]]) {
  p.on("pageerror", (e) => errors.push(`${who}: ${e.message}`));
  p.on("dialog", (d) => d.accept());
}
let codes = [];

try {
  // ───────────────────────────────────────────────────────── 1. organizer setup
  step("Organizer signs in and sets up the conference");
  const email = adminEmail();
  const rc = await (await orgCtx.request.post(`${BASE}/api/session/auth/request-code`, { data: { email } })).json();
  ok(!!rc.devCode, "sign-in code issued (dev)");
  const ver = await orgCtx.request.post(`${BASE}/api/session/auth/verify`, { data: { email, code: rc.devCode } });
  ok(ver.ok(), "organizer signed in");

  await org.goto(`${BASE}/chamber/org`);
  await org.getByTestId("tab-setup").click();
  await org.getByTestId("event-name").fill(EVENT);
  await org.getByTestId("allot-file").setInputFiles(sheetPath);
  await until(async () => (await org.getByTestId("allot-summary").textContent())?.includes(`${TOTAL} delegates`), `allotment sheet read: ${TOTAL} delegates`);
  const createBtn = org.getByTestId("create-all");
  ok((await createBtn.textContent())?.includes("Create 6 committees"), "6 committees found in the sheet");
  await org.getByTestId("row-1").getByRole("button", { expanded: false }).click();
  await shot(org, "e2e-01-setup", true);
  await createBtn.click();
  await org.getByTestId("setup-done").waitFor({ timeout: 60000 });
  codes = await org.$$eval("[data-code]", (els) => els.map((e) => ({ code: e.getAttribute("data-code"), chair: e.parentElement.querySelector("[data-chair]").getAttribute("data-chair"), short: e.closest("li").getAttribute("data-testid").replace("created-", "") })));
  ok(codes.length === 6 && codes.every((c) => /^[A-Z0-9]{6}$/.test(c.code) && /^\d{4}$/.test(c.chair)), "6 rooms created with session + chair codes");
  await shot(org, "e2e-02-created");
  const unsc = codes.find((c) => c.short === "UNSC");

  // the room really carries the allotment
  const room = await (await orgCtx.request.get(`${BASE}/api/dais/org/rooms/${unsc.code}`)).json();
  const us = room.state.seats.find((s) => s.name === "United States");
  ok(room.state.seats.length === 15 && room.state.event === EVENT, "UNSC: 15 seats, event set");
  ok(!!us?.person && !!us?.school && room.state.committee.topic === "The situation in Haiti", "seat has student + school, agenda set");
  ok(room.state.chairs.map((c) => c.name).join(",") === "Peter Shah,Riya Kapoor", "Executive Board imported");

  await org.getByTestId("setup-finish").click();
  await org.getByTestId("committees").waitFor();
  await until(async () => (await org.locator(`[data-testid="room-${unsc.code}"]`).count()) === 1, "committee list shows the new rooms");
  await shot(org, "e2e-03-committees");

  // ───────────────────────────────────────────────────────── 2. chair runs the room
  step("Chair joins with the codes and runs the committee");
  await chair.goto(`${BASE}/chamber/join?code=${unsc.code}`);
  await chair.getByRole("button", { name: /^Chair/ }).click();
  await chair.getByRole("button", { name: /Moderator/ }).first().click();
  await chair.getByRole("button", { name: "Peter Shah" }).click();
  await chair.locator("#pw").fill(unsc.chair);
  await chair.getByRole("button", { name: /Open Executive Board panel/ }).click();
  await chair.getByRole("button", { name: /Start session/ }).waitFor({ timeout: 30000 });
  ok(true, "chair panel opened with chair code");
  await shot(chair, "e2e-04-chair-setup");
  await chair.getByRole("button", { name: /Start session/ }).click();
  await chair.getByRole("button", { name: "All P+V" }).click();
  await chair.getByRole("button", { name: "No", exact: true }).click().catch(() => {});
  await chair.getByPlaceholder("Raised by… (type a country)").fill("Kenya");
  await chair.getByPlaceholder("Raised by… (type a country)").press("Enter");
  await chair.getByRole("button", { name: /Begin session/ }).click();
  const skip = chair.getByRole("button", { name: /skip tutorial/i });
  await skip.waitFor({ timeout: 15000 }).then(() => skip.click()).catch(() => {});
  await chair.locator('[data-tour="controls"]').waitFor();
  ok(true, "roll call done, session live");

  // org monitor opens
  await org.goto(`${BASE}/chamber/org/${unsc.code}`);
  await org.getByTestId("monitor").waitFor();
  await until(async () => (await org.getByTestId("mon-phase").textContent()) === "In session", "monitor: committee in session");
  await until(async () => (await org.getByTestId("mon-delegates").textContent()).includes("Present 15"), "monitor: 15 delegates present");

  // GSL speakers
  const add = chair.getByPlaceholder(/Add to speakers/i);
  for (const c of ["India", "France", "Brazil"]) {
    await add.fill(c);
    await add.press("Enter");
  }
  await until(async () => (await org.getByTestId("mon-queue").textContent()).includes("France"), "monitor: GSL queue shows France, Brazil");
  await chair.getByRole("button", { name: /^Start$/i }).click();
  await until(async () => (await org.getByTestId("mon-speaker").textContent()).includes("India"), "monitor: India speaking");
  await until(async () => (await org.getByTestId("mon-seat-India").textContent()).includes("Speaking"), "monitor: delegate card shows ‘Speaking’");
  const studentOk = (await org.getByTestId("mon-seat-India").textContent()).includes(".");
  ok(studentOk, "monitor: delegate card shows the student's name");
  await shot(chair, "e2e-05-chair-gsl");
  await shot(org, "e2e-06-monitor-gsl", true);
  await sleep(2500);
  await chair.getByRole("button", { name: /^Next$/i }).click();
  await until(async () => (await org.getByTestId("mon-speaker").textContent()).includes("France"), "monitor: next speaker France");
  await until(async () => (await org.getByTestId("mon-feed").textContent()).includes("India spoke"), "monitor: activity feed logs India's speech");

  // remark + points on the speech that just ended (founder's ask)
  await chair.getByTestId("remark-button").click();
  await chair.getByRole("group", { name: "Which speech" }).getByRole("button", { name: /India/ }).click();
  await chair.getByTestId("remark-text").fill("Answered China's point well, good solutions");
  await chair.getByTestId("remark-pts-2").click();
  await shot(chair, "e2e-05b-remark");
  await chair.getByTestId("remark-save").click();
  {
    const seat = JSON.parse(await chair.evaluate((c) => localStorage.getItem(`smj-dais:${c}`), unsc.code));
    await until(async () => {
      const st = (await (await chairCtx.request.get(`${BASE}/api/dais/r/${unsc.code}/state?v=-1`, { headers: { "x-dais-token": seat.token } })).json()).state;
      const india = st.seats.find((x) => x.name === "India").id;
      return JSON.stringify(st.notes).includes("Answered China") && st.adj.some((a) => a.seat === india && a.pts === 2);
    }, "remark saved on India's speech with +2 points");
  }
  await until(async () => (await org.getByTestId("mon-feed").textContent()).includes("Answered China's point well"), "organizer sees the remark in the activity feed");

  // motion → moderated caucus
  await chair.getByRole("button", { name: "Motions" }).click();
  await chair.getByPlaceholder(/Humanitarian response/).fill("Policing in Haiti");
  const by = chair.getByPlaceholder("Type country name…");
  await by.fill("Kenya");
  await by.press("Enter");
  await chair.getByRole("button", { name: /Raise motion/ }).click();
  await until(async () => (await org.getByTestId("mon-motions").textContent()).includes("Policing in Haiti"), "monitor: pending motion with topic");
  await chair.getByRole("button", { name: /Accept/ }).click();
  // SMJMUN: the proposer chooses to speak first or last
  await chair.getByTestId("proposer-pin").getByRole("button", { name: "Last" }).click();
  await until(async () => (await org.getByTestId("mon-floor-title").textContent()).includes("Moderated Caucus"), "monitor: floor switched to the moderated caucus");
  await until(async () => (await org.getByTestId("mon-floor").textContent()).includes("Kenya"), "monitor: ‘raised by Kenya’ shown");
  await shot(chair, "e2e-07-chair-mod");

  // ───────────────────────────────────────────────────────── 3. vote (API as the chair) seen live
  step("A vote is followed live on the monitor");
  const seat = JSON.parse(await chair.evaluate((c) => localStorage.getItem(`smj-dais:${c}`), unsc.code));
  const act = async (actions) => {
    const r = await chairCtx.request.post(`${BASE}/api/dais/r/${unsc.code}/act`, { data: { actions }, headers: { "x-dais-token": seat.token } });
    return r.json();
  };
  await act([{ type: "caucus.end" }]);
  const st = await act([{ type: "vote.open", title: "DR 1/1 Haiti Stabilisation" }, { type: "vote.start" }]);
  const seq = st.state?.vote?.seq ?? [];
  ok(seq.length >= 10, "vote opened with every voting delegation");
  await act(seq.slice(0, 4).map((s, i) => ({ type: "vote.cast", seat: s, b: i === 3 ? "N" : "Y" })));
  await until(async () => (await org.getByTestId("mon-vote").textContent()).includes("4 of"), "monitor: live tally 4 votes cast");
  await until(async () => /In favour/.test(await org.getByTestId("mon-delegates").textContent()), "monitor: delegate cards show their ballots");
  await shot(org, "e2e-08-monitor-vote", true);
  await act([{ type: "vote.close" }]);

  // ───────────────────────────────────────────────────────── 4. messages
  step("Organizer ↔ committee messages actually arrive");
  await org.goto(`${BASE}/chamber/org#live`);
  await org.getByTestId("broadcast").waitFor();
  await org.getByTestId("broadcast").locator("select").selectOption(unsc.code);
  await org.getByPlaceholder(/Lunch break/).fill("E2E: committees resume at 2:15");
  await org.getByTestId("broadcast-send").click();
  await until(async () => (await chair.getByTestId("announce").textContent()).includes("resume at 2:15"), "chair console shows the organizer's banner");
  await chair.getByTestId("announce-ack").click();
  await until(async () => (await org.getByTestId(`ack-${unsc.code}`).textContent()).includes("Seen by Peter Shah"), "organizer sees ‘Seen by Peter Shah’");
  await shot(org, "e2e-09-live-floor");

  await org.goto(`${BASE}/chamber/org/${unsc.code}`);
  await org.getByTestId("mon-msg-input").fill("Please send your attendance sheet by 1 pm.");
  await org.getByTestId("mon-msg-send").click();
  await chair.getByRole("button", { name: "Chat" }).click();
  await chair.getByTestId("thread-org").click();
  await until(async () => (await chair.getByText("Please send your attendance sheet by 1 pm.").count()) > 0, "chair receives the organizer's private message");
  const box = chair.getByPlaceholder(/Message/i).last();
  await box.fill("Done — sent to the secretariat.");
  await box.press("Enter");
  await until(async () => (await org.getByTestId("mon-messages").textContent()).includes("Done — sent to the secretariat."), "organizer receives the chair's reply");
  await shot(chair, "e2e-10-chair-orgdesk");
  await chair.keyboard.press("Escape");

  // ───────────────────────────────────────────────────────── 5. listen-in
  step("Listen-in: organizer asks, chair turns the mic on, organizer hears it");
  await org.getByTestId("mic-ask").click();
  await chair.getByTestId("mic-request").waitFor({ timeout: 15000 });
  ok(true, "chair sees ‘organizer asked to listen’ banner");
  await shot(chair, "e2e-11-mic-request");
  await chair.getByTestId("mic-accept").click();
  await until(async () => (await chair.getByTestId("mic-button").textContent()).includes("On air") || (await chair.getByTestId("mic-button").getAttribute("aria-label")) === "Room mic is on air", "chair console shows ON AIR");
  await org.getByTestId("listen-start").click({ timeout: 20000 });
  await until(async () => (await org.evaluate(() => window.__smjListen?.decoded ?? 0)) >= 2, "organizer decoded live audio from the room", 40000);
  const lst = await org.evaluate(() => window.__smjListen);
  ok(lst.failed === 0 && lst.playedSec > 3, `audio plays back to back (${lst.playedSec.toFixed(1)} s queued, ${lst.failed} failures)`);
  await shot(org, "e2e-12-monitor-listening", true);
  await chair.getByTestId("mic-button").click();
  await chair.getByTestId("mic-off").click();
  await until(async () => (await org.getByTestId("listen").textContent()).includes("Mic off"), "turning the mic off reaches the organizer");
  const after = await (await orgCtx.request.get(`${BASE}/api/dais/org/rooms/${unsc.code}/audio?after=0`)).json();
  ok(after.on === false, "server stops accepting audio once the mic is off");

  // permissions: a chair token can't read organizer endpoints
  const leak = await chairCtx.request.get(`${BASE}/api/dais/org/rooms/${unsc.code}/audio?after=0`);
  ok(leak.status() === 401 || leak.status() === 403, "only organizers can listen (chair/delegate get 401/403)");

  // ───────────────────────────────────────────────────────── 6. overview + responsive look
  step("Overview at desktop and phone width");
  await org.goto(`${BASE}/chamber/org#live`);
  await org.getByTestId("kpis").waitFor();
  await org.setViewportSize({ width: 390, height: 844 });
  await sleep(800);
  const overflow = await org.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  ok(overflow <= 1, `no horizontal scroll on a phone (overflow ${overflow}px)`);
  await shot(org, "e2e-13-phone-live");
  await org.goto(`${BASE}/chamber/org/${unsc.code}`);
  await org.getByTestId("monitor").waitFor();
  await sleep(1500);
  const overflow2 = await org.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  ok(overflow2 <= 1, `monitor fits a phone (overflow ${overflow2}px)`);
  await shot(org, "e2e-14-phone-monitor");
  await org.setViewportSize({ width: 1440, height: 900 });
} catch (e) {
  failed++;
  console.log("  ✗ crashed:", e.message.split("\n")[0]);
  await shot(org, "e2e-crash-org");
  await shot(chair, "e2e-crash-chair");
} finally {
  if (!KEEP && codes.length) {
    step("Clean-up");
    let del = 0;
    for (const c of codes) if ((await orgCtx.request.delete(`${BASE}/api/dais/org/rooms/${c.code}`)).ok()) del++;
    ok(del === codes.length, `deleted the ${del} test committees`);
  }
  ok(errors.length === 0, `no page errors${errors.length ? `: ${errors.slice(0, 3).join(" | ")}` : ""}`);
  fs.rmSync(sheetPath, { force: true });
  await b.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
