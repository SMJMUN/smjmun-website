/**
 * SMJMUN Chamber — the Secretariat General reads papers and chats from the
 * monitor (/chamber/org/[code]). Creates its own room and deletes it at the end.
 *
 * Needs the same setup as chamber-e2e.mjs (dev server on BASE with
 * SESSION_AUTH_BYPASS=true, an admin email, Chrome, playwright-core).
 * Stops before submitting a paper if Google Drive is connected, so test
 * papers never land in the real Drive.
 *   BASE=http://localhost:3100 node scripts/chamber-sg-view-e2e.mjs
 */
import fs from "fs";
import path from "path";
import { chromium } from "playwright-core";

const BASE = process.env.BASE || "http://localhost:3000";
const SHOTS = process.env.SHOTS || "";
const CHROME = process.env.CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe";
let failed = 0, passed = 0;
const ok = (c, l) => { if (c) passed++; else failed++; console.log(c ? "  ✓" : "  ✗", l); };
const env = fs.readFileSync(path.join(process.cwd(), ".env"), "utf8");
const email = process.env.ADMIN_EMAIL || env.match(/^LIVE_COMMAND_ADMIN_EMAILS=(.*)$/m)[1].replace(/["']/g, "").split(",")[0].trim();
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 400 300]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n4 0 obj<</Length 52>>stream\nBT /F1 24 Tf 40 200 Td (Draft resolution text) Tj ET\nendstream endobj\n5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF");

const b = await chromium.launch({ executablePath: CHROME, headless: process.env.HEADED !== "1" });
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const anon = await b.newContext({ viewport: { width: 400, height: 800 } });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const shot = (p, n) => SHOTS && p.screenshot({ path: path.join(SHOTS, `${n}.png`) });
const post = async (c, url, data, token) => {
  const r = await c.request.post(BASE + url, { data, headers: token ? { "x-dais-token": token } : {} });
  const j = await r.json();
  if (!r.ok()) throw new Error(`${url} ${r.status()} ${JSON.stringify(j).slice(0, 200)}`);
  return j;
};
let code;
try {
  const rc = await post(ctx, "/api/session/auth/request-code", { email });
  await post(ctx, "/api/session/auth/verify", { email, code: rc.devCode });
  const room = await post(ctx, "/api/dais/rooms", {});
  code = room.code;
  const R = `/api/dais/r/${code}`;
  const act = (token, ...actions) => post(anon, `${R}/act`, { actions }, token);
  await act(room.token,
    { type: "committee.set", committee: { short: "UNSC", full: "Security Council", icon: "un", topic: "SG view test" } },
    { type: "chairs.set", chairs: [{ id: "c_a", name: "Asha" }, { id: "c_b", name: "Bilal" }] },
    { type: "seats.add", seats: ["India", "Egypt", "Brazil"].map((name) => ({ id: `s_${name}`, name })) });
  const { chairPassword } = await (await ctx.request.get(`${BASE}/api/dais/org/rooms/${code}`)).json();
  const chair = await post(anon, `${R}/join`, { kind: "chair", password: chairPassword, chairId: "c_a", mode: "moderator" });
  const india = await post(anon, `${R}/join`, { kind: "delegate", seat: "s_India" });
  const egypt = await post(anon, `${R}/join`, { kind: "delegate", seat: "s_Egypt" });

  const drive = await (await anon.request.get(`${BASE}${R}/recording`, { headers: { "x-dais-token": chair.token } })).json();
  if (drive.enabled !== false) throw new Error("Google Drive is connected: not submitting test papers");

  const upload = async (token, name) => (await anon.request.post(`${BASE}${R}/files`, { headers: { "x-dais-token": token }, multipart: { file: { name, mimeType: "application/pdf", buffer: PDF } } })).json();
  const paper = await upload(india.token, "draft.pdf");
  const attach = await upload(egypt.token, "notes.pdf");
  await act(room.token, { type: "doc.submit", doc: { id: "d1", kind: "dr", title: "Haiti resolution", authors: ["s_India"], sponsors: ["s_Egypt"], file: paper } });
  await act(room.token, { type: "doc.submit", doc: { id: "d2", kind: "wp", title: "Quotation", link: "https://example.com/wp" } });
  const dm = "dm:" + ["s:s_India", "s:s_Egypt"].sort().join("|");
  await post(anon, `${R}/chat`, { thread: dm, body: "Will you sign our resolution?" }, india.token);
  await post(anon, `${R}/chat`, { thread: dm, body: "Yes, notes attached", fileId: attach.id, fileName: attach.name }, egypt.token);
  await post(anon, `${R}/chat`, { thread: "dais:s_India", body: "Point of order please" }, india.token);
  await post(anon, `${R}/chat`, { thread: "dm:c:c_a|c:c_b", body: "Chairs only note" }, chair.token);

  console.log("\n▸ Papers");
  await page.goto(`${BASE}/chamber/org/${code}`);
  const view = page.getByTestId("mon-docs").getByRole("button", { name: /^View/ });
  await view.first().waitFor({ timeout: 60000 });
  ok((await view.count()) === 2, "each paper has a View button");
  await page.getByTestId("mon-docs").locator("li", { hasText: "Haiti resolution" }).getByRole("button").click();
  const src = await page.getByTestId("paper-frame").getAttribute("src");
  const file = await ctx.request.get(BASE + src.split("#")[0]);
  ok(file.ok() && file.headers()["content-type"] === "application/pdf" && (await file.body()).equals(PDF), "the draft resolution PDF opens in the viewer");
  ok((await page.getByTestId("paper-view").textContent()).includes("India"), "authors are shown");
  await page.waitForTimeout(1500);
  await shot(page, "sg-paper");
  await page.keyboard.press("Escape");
  await page.getByTestId("mon-docs").locator("li", { hasText: "Quotation" }).getByRole("button").click();
  ok(await page.getByTestId("paper-view").getByText("Open link", { exact: true }).isVisible(), "a link-only paper offers the link");
  await page.keyboard.press("Escape");

  console.log("\n▸ Chats");
  await page.getByTestId("mon-chats").click();
  const convo = (t) => page.getByTestId("chat-convo").filter({ hasText: t });
  await convo("Asha").waitFor({ timeout: 30000 });
  ok((await page.getByTestId("chat-convo").count()) === 3, "all three conversations are listed");
  const dmRow = page.getByTestId("chat-convo").filter({ hasText: "Egypt" }).filter({ hasText: "India" });
  await dmRow.click();
  const pane = page.getByTestId("chat-messages");
  ok((await pane.textContent()).includes("Will you sign our resolution?") && (await pane.textContent()).includes("Yes, notes attached"), "delegate to delegate chat shows both sides");
  const href = await pane.getByRole("link", { name: "notes.pdf" }).getAttribute("href");
  ok((await ctx.request.get(BASE + href)).ok(), "chat attachment opens");
  await post(anon, `${R}/chat`, { thread: dm, body: "Live message" }, india.token);
  await pane.getByText("Live message").waitFor({ timeout: 15000 });
  ok(true, "a new message appears without reloading");
  await shot(page, "sg-chats");
  await page.getByLabel("Search chats").fill("point of order");
  ok((await page.getByTestId("chat-convo").count()) === 1, "search finds a message");
  await page.setViewportSize({ width: 390, height: 800 });
  await page.getByLabel("Back to all chats").click();
  ok(await page.getByLabel("Search chats").isVisible(), "phone: back returns to the list");

  console.log("\n▸ Who cannot read them");
  for (const u of [`/api/dais/org/rooms/${code}/chats`, href]) ok((await anon.request.get(BASE + u, { headers: { "x-dais-token": india.token } })).status() === 401, `delegate refused: ${u.split("/").slice(6, 7)}`);

  console.log("\n▸ Delegates are told");
  const del = await anon.newPage();
  await del.goto(`${BASE}/chamber/join?code=${code}`);
  await del.evaluate(([c, seat]) => localStorage.setItem(`smj-dais:${c}`, JSON.stringify(seat)), [code, { ...india, code }]);
  await del.goto(`${BASE}/chamber/r/${code}`);
  await del.getByRole("button", { name: /chat/i }).first().click({ timeout: 30000 });
  ok(await del.getByTestId("chat-notice").first().isVisible(), "the delegate's chat says the Secretariat General can read it");
  await shot(del, "sg-delegate");
  ok(errors.length === 0, `no page errors ${errors.join("; ")}`);
} catch (e) {
  failed++;
  console.log("  ✗", e.message);
} finally {
  if (code) ok((await ctx.request.delete(`${BASE}/api/dais/org/rooms/${code}`)).ok(), "test room deleted");
  await b.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exitCode = failed ? 1 : 0;
}
