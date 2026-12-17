/**
 * LEGACY (Nov 2026). Walks the "Gavelling" chair-guide video, including
 * features SMJMUN removed in the Dec 2026 founder review: consultation of the
 * whole, tour de table, P5 veto, several motions passing one after another,
 * raising the same motion twice, and beginning without the opening motion.
 * It no longer passes as written; scripts/chamber-review2-e2e.mjs covers the
 * current rules.
 *
 * SMJMUN Chamber — the chair-guide walkthrough, clicked through in a real browser.
 * Follows the "how to chair a MUN committee" tutorial feature by feature and
 * checks the room state on the server after each step:
 *
 *  setup (committee preset loads members, topic, chairs, quick bundle, paste a
 *  list, observer) → roll call (clear / all present / all P+V) → GSL (add from
 *  the sidebar and by typing, time presets, start, add time, right of reply,
 *  yield) → motions (moderated with speakers maths, unmoderated, tour de table,
 *  consultation of the whole, custom; ranked by disruptiveness; edit; accept)
 *  → each caucus type → documents (draft resolution with sponsors + PDF,
 *  introduction with reading timer) → voting (P5 veto prompt, with-rights
 *  speakers, result) → chat group → settings rename → commenter + gavel hand
 *  over → scoreboard history + point adjustment.
 *
 *   node scripts/chamber-video-e2e.mjs      (SHOTS=dir for screenshots)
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
const ok = (c, l) => (c ? (passed++, console.log("  ✓", l)) : (failed++, console.log("  ✗", l)));
const step = (t) => console.log(`\n▸ ${t}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = async (p, n) => SHOTS && p.screenshot({ path: path.join(SHOTS, `video-${n}.png`) });
async function until(fn, label, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      if (await fn()) return ok(true, label);
    } catch {
      /* retry */
    }
    await sleep(300);
  }
  ok(false, `${label} (timed out)`);
}
const adminEmail = () => process.env.ADMIN_EMAIL || fs.readFileSync(path.join(process.cwd(), ".env"), "utf8").match(/^LIVE_COMMAND_ADMIN_EMAILS=(.*)$/m)[1].replace(/["']/g, "").split(",")[0].trim();

// a tiny valid one-page PDF for the draft resolution
const PDF = `%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj
4 0 obj<</Length 66>>stream
BT /F1 24 Tf 72 760 Td (Draft Resolution 1/1 - Haiti) Tj ET
endstream endobj
5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj
trailer<</Root 1 0 R>>
%%EOF`;
const pdfPath = path.join(os.tmpdir(), `carrot-bloc-dr-${Date.now()}.pdf`);
fs.writeFileSync(pdfPath, PDF);

const b = await chromium.launch({ executablePath: CHROME, headless: process.env.HEADED !== "1" });
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("dialog", (d) => d.accept());
let code = "";
let token = "";
const S = async () => (await (await ctx.request.get(`${BASE}/api/dais/r/${code}/state?v=-1`, { headers: { "x-dais-token": token } })).json()).state;
const sid = (s, name) => s.seats.find((x) => x.name === name)?.id;
const btn = (name, o = {}) => page.getByRole("button", { name, ...o });

try {
  step("Setup — committee, preset members, chairs, bundles, paste list, observer");
  const email = adminEmail();
  const rc = await (await ctx.request.post(`${BASE}/api/session/auth/request-code`, { data: { email } })).json();
  await ctx.request.post(`${BASE}/api/session/auth/verify`, { data: { email, code: rc.devCode } });
  const created = await (await ctx.request.post(`${BASE}/api/dais/rooms`, { data: {} })).json();
  code = created.code;
  token = created.token;
  await page.goto(`${BASE}/chamber`);
  await page.evaluate(([c, t]) => localStorage.setItem(`smj-dais:${c}`, JSON.stringify({ token: t, kind: "chair", name: "Organizer", chairId: "org", organizer: true })), [code, token]);
  await page.goto(`${BASE}/chamber/r/${code}`);
  const name = page.getByPlaceholder(/UNSC, Human Rights Council/);
  await name.fill("UNSC");
  await name.press("Enter");
  await page.getByPlaceholder("e.g. The situation in Haiti").fill("Situation in Haiti");
  await until(async () => (await S()).seats.length === 15, "typing UNSC loads the 15 current members");
  ok((await S()).settings.voting.veto === "p5", "Security Council gets the P5 veto automatically");
  const chairBox = page.getByPlaceholder(/Your name|Add another chair/).first();
  await chairBox.fill("Peter");
  await chairBox.press("Enter");
  await page.getByPlaceholder(/Add another chair/).fill("Christian");
  await page.getByPlaceholder(/Add another chair/).press("Enter");
  await until(async () => (await S()).chairs.map((c) => c.name).join() === "Peter,Christian", "two chairs added");
  await btn(/^EU/).first().click();
  await until(async () => (await S()).seats.length > 30, "EU quick bundle adds its members (no duplicates)");
  await page.locator("textarea").fill("Donald J Trump\nNorth Korea");
  await btn(/Auto-match/).click();
  await until(async () => (await S()).seats.some((x) => x.name === "Donald J Trump" && !x.iso), "pasted list adds a custom allocation");
  let s = await S();
  ok(s.seats.some((x) => x.name.includes("Korea") && x.iso), "pasted country matched to its flag");
  await shot(page, "01-setup");
  await btn(/Start session/).click();

  step("Roll call — clear all / all present / all P+V, observer, begin");
  await btn("All P+V").click();
  await until(async () => Object.values((await S()).att).every((a) => a === "PV" || a === "P"), "All P+V marks everyone");
  await btn("Clear all").click();
  await until(async () => Object.values((await S()).att).every((a) => a === "A"), "Clear all marks everyone absent");
  await btn("All present").click();
  await until(async () => Object.values((await S()).att).every((a) => a === "P"), "All present");
  await btn("All P+V").click();
  await btn("No", { exact: true }).click().catch(() => {});
  await shot(page, "02-rollcall");
  await btn(/Begin session/).click();
  const skip = btn(/skip tutorial/i);
  await skip.waitFor({ timeout: 8000 }).then(() => skip.click()).catch(() => {});
  await page.locator('[data-tour="controls"]').waitFor();
  await until(async () => (await S()).phase === "live", "session live");
  s = await S();
  ok(s.seats.length >= 40, `UNSC + EU + pasted: ${s.seats.length} delegations`);

  step("GSL — add, time, start, add time, right of reply, yield");
  for (const c of ["Austria", "Belgium", "Denmark", "China"]) {
    const add = page.getByPlaceholder(/Add to speakers/i);
    await add.fill(c);
    await add.press("Enter");
  }
  await until(async () => {
    const x = await S();
    return x.gsl.queue.length + (x.gsl.cur ? 1 : 0) === 4;
  }, "4 speakers on the GSL");
  { const x = await S(); console.log("    GSL:", [x.gsl.cur?.seat, ...x.gsl.queue].map((id) => x.seats.find((y) => y.id === id)?.name).join(", ")); }
  await page.getByRole("group", { name: "Speaking time" }).getByRole("button", { name: "60s" }).click();
  await until(async () => (await S()).gsl.sec === 60, "speaking time set to 60 s");
  await btn(/^Start$/).click();
  await until(async () => (await S()).gsl.cur?.timer.at != null, "timer running for the first speaker");
  await btn("Add time").click();
  await btn("+30s").click();
  await until(async () => (await S()).gsl.cur?.extra === 30000, "+30 s added to the speaker");
  await btn("Right of reply").click();
  const rtr = page.getByPlaceholder("Type country…").last();
  await rtr.fill("France");
  await rtr.press("Enter");
  await btn(/^Grant$/).click();
  await until(async () => (await S()).aside?.kind === "rtr", "right of reply card opened");
  await shot(page, "03-gsl-rtr");
  await page.locator(".d-pop").getByRole("button", { name: "Done" }).click();
  await btn("Yield").click();
  await page.getByRole("button", { name: /Next speaker/ }).click();
  await until(async () => (await S()).gsl.cur?.from != null || (await S()).gsl.cur?.extra > 0, "yield passes the remaining time to the next speaker");

  step("Motions — raise five types, ranking, edit, accept");
  await btn("Motions").click();
  await page.getByPlaceholder(/Humanitarian response/).fill("Policing in Haiti");
  let by = page.getByPlaceholder("Type country name…");
  await by.fill("DR Congo");
  await by.press("Enter");
  await page.getByText(/delegates can speak/).waitFor();
  ok(/10\s*delegates can speak/.test(await page.getByText(/delegates can speak/).innerText()), "10 min / 60 s → 10 delegates can speak");
  await btn(/Raise motion/).click();
  const raise = async (type, fill) => {
    await btn(/Raise a motion/).click();
    await btn(type).first().click();
    if (fill) await fill();
    await btn(/Raise motion/).click();
    await sleep(300);
  };
  await raise("Unmoderated Caucus");
  await raise("Tour de Table");
  await raise("Consultation of the Whole");
  await raise("Custom", async () => page.getByPlaceholder(/Point of order/).fill("Introduce an amendment"));
  await until(async () => (await S()).motions.length === 5, "five motions on the floor");
  s = await S();
  ok(s.motions[0].type === "cotw", "ranked by disruptiveness: Consultation of the Whole first");
  await shot(page, "04-motions-ranked");
  await btn("Edit motion").first().click();
  await page.locator("input").filter({ hasText: "" }).nth(0);
  await btn("15m").click().catch(() => {});
  await btn(/Edit motion/).last().click();
  await until(async () => (await S()).motions.find((m) => m.type === "cotw")?.total === 900, "edited consultation to 15 min, stays first");
  await btn(/Accept/).click();

  step("Consultation of the whole — pick speakers, time per delegate");
  await until(async () => (await S()).floor.k === "cotw", "consultation of the whole on the floor");
  await btn(/^Start$/).first().click().catch(() => {});
  s = await S();
  await page.getByTestId("cotw-Greece").click();
  await sleep(1500);
  await page.getByTestId("cotw-Pakistan").click();
  await until(async () => ((await S()).floor.spoke?.[sid(s, "Greece")] ?? 0) > 500, "Greece's speaking time tracked, floor handed to Pakistan");
  await shot(page, "05-cotw");
  await btn(/End caucus/i).click();

  step("Tour de table, unmoderated caucus (extend), moderated caucus (queue full)");
  await btn("Motions").click();
  await btn(/Accept/).click();
  await until(async () => (await S()).floor.k === "tour" && (await S()).floor.list.queue.length > 30, "tour de table queues every delegation");
  await btn(/End caucus/i).click();
  await btn("Motions").click();
  await btn(/Accept/).click();
  await until(async () => (await S()).floor.k === "unmod", "unmoderated caucus on the floor");
  await btn(/^Start$/).first().click();
  await btn(/Extend/).first().click();
  await page.locator(".d-pop").getByRole("button", { name: "5m" }).last().click();
  await page.locator(".d-pop").getByRole("button", { name: /Add|Extend/ }).last().click();
  await until(async () => (await S()).floor.timer?.dur === 15 * 60000, "extended by 5 minutes");
  await shot(page, "06-unmod");
  await btn(/End caucus/i).click();
  await btn("Motions").click();
  await btn(/Accept/).click();
  await until(async () => (await S()).floor.k === "mod", "moderated caucus on the floor");
  s = await S();
  for (const c of ["Colombia", "Croatia", "Czech Republic", "Denmark", "Cyprus", "Belgium", "China", "Austria", "Greece", "France", "Latvia", "Panama"]) {
    const add = page.getByPlaceholder(/Add to speakers/i);
    if (!(await add.count())) break;
    await add.fill(c);
    await add.press("Enter");
    await sleep(150);
  }
  s = await S();
  ok(s.floor.list.queue[s.floor.list.queue.length - 1] === sid(s, "DR Congo") || s.floor.list.pin === sid(s, "DR Congo"), "proposer DR Congo speaks last");
  await page.getByText("The caucus has no time left for another speaker.").waitFor({ timeout: 8000 }).then(() => ok(true, "‘no time left for another speaker’ shown"), () => ok(false, "‘no time left’ shown"));
  await shot(page, "07-mod-full");
  await btn(/End caucus/i).click();

  step("Documents — draft resolution with sponsors + PDF, introduction timers");
  await btn("Documents").click();
  await btn(/Draft Resolutions/).first().click();
  await btn(/\+ Submit new/).click();
  await page.getByPlaceholder(/Strengthening international cooperation/).fill("Carrot Bloc DR");
  const sp = page.getByPlaceholder(/Type to filter delegates/);
  for (const c of ["DR Congo", "Finland", "United States"]) {
    await sp.fill(c);
    await sp.press("Enter");
  }
  await page.locator('input[type="file"]').setInputFiles(pdfPath);
  await page.getByText(/carrot-bloc-dr/).waitFor({ timeout: 20000 });
  await btn(/Submit document/).click();
  await until(async () => (await S()).docs.some((d) => d.title === "Carrot Bloc DR" && d.file && d.sponsors.length === 3), "DR 1/1 submitted with 3 sponsors and the PDF");
  await btn(/^Introduce/).click();
  await btn("2", { exact: true }).first().click(); // reading time: 2 min
  await btn(/Begin the introduction/).click();
  await until(async () => (await S()).intro?.stage >= 0, "introduction started (reading time)");
  await shot(page, "08-intro");
  await btn(/Finish/).click();
  await until(async () => (await S()).docs[0].status === "introduced", "DR introduced");

  step("Voting — P5 veto prompt, with-rights speakers, result");
  await btn("Documents").click();
  await btn(/Draft Resolutions/).first().click();
  await btn(/^Vote$/).first().click();
  await btn(/Start voting/).click();
  await until(async () => (await S()).vote?.phase === "ballot", "ballot started");
  s = await S();
  // first few by clicking the big buttons
  await btn(/^In favour$/).first().click();
  await sleep(250);
  await btn(/In favour\s*with rights/).first().click();
  await sleep(250);
  ok((await btn(/P\+V cannot abstain/).count()) > 0, "‘P+V cannot abstain’ shown for present-and-voting");
  // get to France and vote against → veto prompt
  s = await S();
  const fr = s.vote.seq.indexOf(sid(s, "France"));
  const rest = s.vote.seq.slice(s.vote.idx, fr).map((seat, i) => ({ type: "vote.cast", seat, b: i % 3 === 0 ? "N" : "Y" }));
  if (rest.length) await ctx.request.post(`${BASE}/api/dais/r/${code}/act`, { data: { actions: rest }, headers: { "x-dais-token": token } });
  await until(async () => (await S()).vote.seq[(await S()).vote.idx] === sid(s, "France"), "France is up");
  await btn(/^Against$/).last().click();
  await btn(/Record the veto/).click();
  await until(async () => (await S()).vote.vetoes.includes(sid(s, "France")), "France's veto recorded");
  await shot(page, "09-ballot");
  s = await S();
  const left = s.vote.seq.slice(s.vote.idx).filter((x) => !s.vote.ballots[x]).map((seat) => ({ type: "vote.cast", seat, b: "Y" }));
  if (left.length) await ctx.request.post(`${BASE}/api/dais/r/${code}/act`, { data: { actions: left }, headers: { "x-dais-token": token } });
  await sleep(1500);
  const cont = btn(/Keep and continue|^Continue|Next rights speaker|See the result/);
  for (let i = 0; i < 6 && (await S()).vote?.phase !== "result"; i++) {
    if (await cont.count()) await cont.first().click();
    await sleep(600);
  }
  s = await S();
  if (s.vote?.phase !== "result") console.log("    vote:", s.vote?.phase, "idx", s.vote?.idx, "/", s.vote?.seq.length, "rights", JSON.stringify(s.vote?.rights?.list), "buttons:", (await page.getByRole("button").allInnerTexts()).filter((x) => x.trim()).slice(-12).join(" | "));
  ok(s.vote?.phase === "result" && s.vote.result?.outcome === "vetoed", "result: VETOED");
  await shot(page, "10-vetoed");
  await ctx.request.post(`${BASE}/api/dais/r/${code}/act`, { data: { actions: [{ type: "vote.close" }] }, headers: { "x-dais-token": token } });

  step("Settings — rename a motion; scoreboard history & adjust");
  await btn("Settings").click();
  await btn(/^Motions$/).last().click();
  const tour = page.locator('input[value="Tour de Table"]');
  if (await tour.count()) {
    await tour.first().fill("Round Robin");
    await tour.first().press("Enter").catch(() => {});
  } else {
    await page.getByText("Tour de Table").first().click();
    await page.keyboard.press("Control+A");
    await page.keyboard.type("Round Robin");
    await page.keyboard.press("Enter");
  }
  await until(async () => (await S()).settings.motions.names.tour === "Round Robin", "Tour de Table renamed Round Robin");
  await page.keyboard.press("Escape");
  await btn("Scoreboard").click();
  await btn(/History/).click();
  await until(async () => (await page.getByTestId("score-body").innerText()).includes("Consultation"), "history lists the caucuses");
  await btn(/Ranking/).click();
  ok(true, "ranking tab");
  await shot(page, "11-scoreboard");
  await page.keyboard.press("Escape");

  step("Second chair as commenter — private notes; gavel hand-over");
  const c2 = await b.newContext({ viewport: { width: 1280, height: 860 } });
  const p2 = await c2.newPage();
  p2.on("pageerror", (e) => errors.push(`chair2: ${e.message}`));
  const pw = (await (await ctx.request.get(`${BASE}/api/dais/org/rooms/${code}`)).json()).chairPassword;
  await p2.goto(`${BASE}/chamber/join?code=${code}`);
  await p2.getByRole("button", { name: /^Chair/ }).click();
  await p2.getByRole("button", { name: /Commenter/ }).first().click();
  await p2.getByRole("button", { name: "Christian" }).click();
  await p2.locator("#pw").fill(pw);
  await p2.getByRole("button", { name: /Open chair panel/ }).click();
  await p2.getByText(/Commenter view/).waitFor({ timeout: 20000 });
  ok(true, "Christian joins as commenter");
  const note = p2.getByPlaceholder(/Private note/i).first();
  if (await note.count()) {
    await note.fill("Great solutions, amazing body language, could increase eye contact");
    await note.blur();
    await until(async () => JSON.stringify((await S()).notes).includes("eye contact"), "commenter's private note saved");
  } else ok(false, "private note box present");
  await shot(p2, "12-commenter");
  await c2.close();
} catch (e) {
  failed++;
  console.log("  ✗ crashed:", e.message.split("\n")[0]);
  await shot(page, "crash");
} finally {
  if (code && process.env.KEEP !== "1") await ctx.request.delete(`${BASE}/api/dais/org/rooms/${code}`);
  ok(errors.length === 0, `no page errors${errors.length ? `: ${errors.slice(0, 3).join(" | ")}` : ""}`);
  fs.rmSync(pdfPath, { force: true });
  await b.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
