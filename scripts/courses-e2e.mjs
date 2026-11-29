#!/usr/bin/env node
/**
 * SMJMUN Courses end-to-end checks (docs/course-management-plan.md §7).
 *
 * Runs against a dev server started with the MOCK providers and a disposable
 * database — never against production:
 *
 *   docker run -d --name courses-test-pg -e POSTGRES_PASSWORD=test -e POSTGRES_DB=coursetest -p 51215:5432 postgres:16-alpine
 *   DATABASE_URL=postgresql://postgres:test@localhost:51215/coursetest npx prisma db push
 *   DATABASE_URL=… COURSE_VIDEO_PROVIDER=mock COURSE_PAYMENT_PROVIDER=mock SESSION_AUTH_BYPASS=true \
 *     COURSE_ADMIN_EMAILS=admin@smjmun.test BUNNY_STREAM_LIBRARY_ID=testlib BUNNY_STREAM_READONLY_KEY=test-readonly-key \
 *     CRON_SECRET=testcron EMAIL_MODE=test COURSE_MOCK_DURATION_SEC=60 npx next dev -p 3123
 *   node scripts/courses-e2e.mjs            # BASE=http://localhost:3123 PG_CONTAINER=courses-test-pg
 *
 * Direct SQL (to fake the passage of time) goes through `docker exec psql`.
 */
import { createHmac } from "node:crypto";
import { execFileSync } from "node:child_process";

const BASE = process.env.BASE ?? "http://localhost:3123";
const PG = process.env.PG_CONTAINER ?? "courses-test-pg";
const DB = process.env.PG_DB ?? "coursetest";
const WEBHOOK_KEY = process.env.BUNNY_STREAM_READONLY_KEY ?? "test-readonly-key";
const LIBRARY = process.env.BUNNY_STREAM_LIBRARY_ID ?? "testlib";
const CRON = process.env.CRON_SECRET ?? "testcron";
const RUN = Date.now().toString(36);

let passed = 0;
const failures = [];
function check(id, name, cond, detail) {
  if (cond) {
    passed++;
    console.log(`  ✓ ${id.padEnd(4)} ${name}`);
  } else {
    failures.push(`${id} ${name}${detail !== undefined ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail).slice(0, 300)}` : ""}`);
    console.log(`  ✗ ${id.padEnd(4)} ${name}`, detail ?? "");
  }
}
const section = (t) => console.log(`\n${t}`);

function sql(q) {
  return execFileSync("docker", ["exec", PG, "psql", "-U", "postgres", "-d", DB, "-At", "-F", "|", "-c", q], { encoding: "utf8" }).trim();
}
const esc = (s) => String(s).replace(/'/g, "''");
/** Pretend the learner's last progress save on a lesson was `sec` seconds ago. */
function backdate(email, lessonId, sec) {
  sql(`UPDATE "LessonProgress" lp SET "updatedAt" = now() - interval '${Number(sec)} seconds' FROM "Learner" l WHERE l.id = lp."learnerId" AND l.email='${esc(email)}' AND lp."lessonId"='${esc(lessonId)}'`);
}
const progressOf = (email, lessonId, col) =>
  sql(`SELECT lp."${col}" FROM "LessonProgress" lp JOIN "Learner" l ON l.id=lp."learnerId" WHERE l.email='${esc(email)}' AND lp."lessonId"='${esc(lessonId)}'`);

class Client {
  constructor(label) {
    this.label = label;
    this.cookie = "";
  }
  async req(method, path, body, extraHeaders = {}) {
    const headers = { ...extraHeaders };
    if (this.cookie) headers.cookie = this.cookie;
    let payload;
    if (body !== undefined) {
      headers["content-type"] = "application/json";
      payload = typeof body === "string" ? body : JSON.stringify(body);
    }
    const res = await fetch(BASE + path, { method, headers, body: payload, redirect: "manual" });
    const set = res.headers.getSetCookie?.() ?? [];
    for (const c of set) {
      const [pair] = c.split(";");
      const [k, v] = pair.split("=");
      if (k === "smj_learner") this.cookie = v ? `smj_learner=${v}` : "";
    }
    // React SSR separates adjacent text nodes with <!-- -->; drop them for text checks.
    const text = (await res.text()).replace(/<!-- -->/g, "");
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* html */
    }
    return { status: res.status, json, text, headers: res.headers };
  }
  get = (p, h) => this.req("GET", p, undefined, h);
  post = (p, b = {}, h) => this.req("POST", p, b, h);
  patch = (p, b) => this.req("PATCH", p, b);
  del = (p) => this.req("DELETE", p);

  async login(email) {
    const r1 = await this.post("/api/courses/auth/request-code", { email });
    if (!r1.json?.devCode) throw new Error(`no devCode for ${email}: ${r1.status} ${r1.text.slice(0, 200)}`);
    return this.post("/api/courses/auth/verify", { email, code: r1.json.devCode });
  }
}

function signedWebhook(body, key = WEBHOOK_KEY) {
  const raw = JSON.stringify(body);
  return { raw, sig: createHmac("sha256", key).update(raw).digest("hex") };
}
async function webhook(body, { key, sig: forcedSig } = {}) {
  const { raw, sig } = signedWebhook(body, key);
  const res = await fetch(`${BASE}/api/webhooks/bunny`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-bunnystream-signature": forcedSig ?? sig, "x-bunnystream-signature-version": "v1" },
    body: raw,
  });
  return { status: res.status, json: await res.json().catch(() => null) };
}

const IST = 5.5 * 3600_000;
const endOfDayIstPlus = (days, base = Date.now()) => {
  const d = new Date(base + days * 86400_000 + IST);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 23, 59, 59, 999) - IST;
};
const enrollmentOf = (learnerEmail, courseId) =>
  sql(`SELECT e."expiresAt", e."revokedAt", e.source FROM "Enrollment" e JOIN "Learner" l ON l.id=e."learnerId" WHERE l.email='${esc(learnerEmail)}' AND e."courseId"='${esc(courseId)}'`);
const expiryMs = (row) => (row ? new Date(row.split("|")[0] + "Z").getTime() : NaN);

async function main() {
  console.log(`SMJMUN Courses e2e against ${BASE} (run ${RUN})`);
  const admin = new Client("admin");
  const anon = new Client("anon");
  const s1 = new Client("student laptop");
  const s1b = new Client("student phone");
  const s2 = new Client("student 2");

  const ADMIN = "admin@smjmun.test";
  const STUDENT = `student-${RUN}@example.com`;
  const STUDENT2 = `sharer-${RUN}@example.com`;

  // ─── Admin & content ──────────────────────────────────────────────
  section("Admin + content (Phase 1)");
  check("A5", "non-admin can't call admin API", (await anon.get("/api/courses/admin/courses")).status === 401);
  await s2.login(STUDENT2);
  check("U8", "signed-in non-admin gets 403 on signing endpoint", (await s2.post("/api/courses/admin/lessons/x/video", {})).status === 403);
  const al = await admin.login(ADMIN);
  check("—", "admin signs in via OTP", al.status === 200 && al.json?.isAdmin === true, al.json);

  const cc = await admin.post("/api/courses/admin/courses", { title: `MUN Foundations ${RUN}` });
  const courseId = cc.json?.course?.id;
  const slug = cc.json?.course?.slug;
  check("—", "create course", cc.status === 200 && !!courseId, cc.json);
  check("—", "reserved slug rejected", (await admin.post("/api/courses/admin/courses", { title: "x my", slug: "my" })).status === 400);

  const mod = await admin.post("/api/courses/admin/modules", { courseId, title: "Module 1" });
  const moduleId = mod.json?.module?.id;
  const lessons = [];
  for (const t of ["Intro (preview)", "Research", "Speeches"]) {
    const r = await admin.post("/api/courses/admin/lessons", { courseId, moduleId, title: t });
    lessons.push(r.json?.lesson?.id);
  }
  check("—", "create module + 3 lessons", lessons.every(Boolean) && !!moduleId);

  check("U9", "publishing a lesson without a ready video is blocked", (await admin.patch(`/api/courses/admin/lessons/${lessons[0]}`, { status: "PUBLISHED" })).status === 400);

  const videoIds = [];
  for (const l of lessons) {
    const up = await admin.post(`/api/courses/admin/lessons/${l}/video`, { replace: false });
    videoIds.push(up.json?.videoId);
  }
  check("—", "upload tickets issued (mock provider)", videoIds.every(Boolean));
  const dup = await admin.post(`/api/courses/admin/lessons/${lessons[0]}/video`, { replace: false });
  check("U11", "second upload to same lesson rejected while one is in progress", dup.status === 409, dup.json);

  // Lesson 0 + 1 finish via the browser path (mock → READY); lesson 2 via webhooks.
  for (const v of videoIds.slice(0, 2)) await admin.patch(`/api/courses/admin/videos/${v}`, { status: "PROCESSING" });
  const guid2 = sql(`SELECT "providerVideoId" FROM "Video" WHERE id='${videoIds[2]}'`);

  section("Webhooks (U4–U6)");
  const t0 = Date.now();
  check("U6", "forged webhook signature → 401", (await webhook({ VideoLibraryId: LIBRARY, VideoGuid: guid2, Status: 3, EventId: `f-${RUN}` }, { sig: "00".repeat(32) })).status === 401);
  check("U6", "webhook signed with wrong key → 401", (await webhook({ VideoLibraryId: LIBRARY, VideoGuid: guid2, Status: 3, EventId: `k-${RUN}` }, { key: "nope" })).status === 401);
  const other = await webhook({ VideoLibraryId: "999", VideoGuid: guid2, Status: 3, EventId: `o-${RUN}` });
  check("U5", "webhook from another library ignored", other.status === 200 && other.json?.ignored === "other library", other.json);
  await webhook({ VideoLibraryId: LIBRARY, VideoGuid: guid2, Status: 1, EventId: `p-${RUN}`, Timestamp: new Date(t0).toISOString() });
  check("—", "webhook Processing → PROCESSING", sql(`SELECT status FROM "Video" WHERE id='${videoIds[2]}'`) === "PROCESSING");
  const dupEv = await webhook({ VideoLibraryId: LIBRARY, VideoGuid: guid2, Status: 1, EventId: `p-${RUN}`, Timestamp: new Date(t0).toISOString() });
  check("U4", "duplicate EventId ignored", dupEv.json?.duplicate === true, dupEv.json);
  await webhook({ VideoLibraryId: LIBRARY, VideoGuid: guid2, Status: 4, EventId: `r-${RUN}`, Timestamp: new Date(t0 + 1000).toISOString() });
  check("—", "webhook first resolution → PLAYABLE", sql(`SELECT status FROM "Video" WHERE id='${videoIds[2]}'`) === "PLAYABLE");
  await webhook({ VideoLibraryId: LIBRARY, VideoGuid: guid2, Status: 3, EventId: `d-${RUN}`, Timestamp: new Date(t0 + 2000).toISOString() });
  check("—", "webhook Finished → READY with duration", sql(`SELECT status||':'||coalesce("durationSec",0) FROM "Video" WHERE id='${videoIds[2]}'`).startsWith("READY:6"));
  const stale = await webhook({ VideoLibraryId: LIBRARY, VideoGuid: guid2, Status: 2, EventId: `s-${RUN}`, Timestamp: new Date(t0 - 5000).toISOString() });
  check("U4", "out-of-order (older) event ignored, status never goes backwards", stale.json?.ignored === "stale" && sql(`SELECT status FROM "Video" WHERE id='${videoIds[2]}'`) === "READY", stale.json);
  const unknown = await webhook({ VideoLibraryId: LIBRARY, VideoGuid: "no-such-guid", Status: 3, EventId: `u-${RUN}` });
  check("—", "webhook for unknown video → 200 ignored", unknown.status === 200 && unknown.json?.ignored === "unknown video");

  for (const l of lessons) await admin.patch(`/api/courses/admin/lessons/${l}`, { status: "PUBLISHED" });
  await admin.patch(`/api/courses/admin/lessons/${lessons[0]}`, { isPreview: true });
  check("—", "publish lessons once videos are ready", sql(`SELECT count(*) FROM "Lesson" WHERE "courseId"='${courseId}' AND status='PUBLISHED'`) === "3");

  const noPlan = await admin.patch(`/api/courses/admin/courses/${courseId}`, { status: "PUBLISHED", description: "Learn MUN." });
  check("—", "publishing a course without a plan is blocked", noPlan.status === 400, noPlan.json);
  const p7 = await admin.post("/api/courses/admin/plans", { courseId, name: "1 Week", priceRupees: 199, durationDays: 7 });
  const pLife = await admin.post("/api/courses/admin/plans", { courseId, name: "Lifetime", priceRupees: 999, durationDays: null });
  const plan7 = p7.json?.plan?.id;
  const planLife = pLife.json?.plan?.id;
  const pub = await admin.patch(`/api/courses/admin/courses/${courseId}`, { status: "PUBLISHED", description: "Learn MUN." });
  check("—", "publish course", pub.status === 200, pub.json);
  const slugChange = await admin.patch(`/api/courses/admin/courses/${courseId}`, { slug: `renamed-${RUN}` });
  check("A3", "slug locked after publish", slugChange.status === 400, slugChange.json);

  const reorder = await admin.post("/api/courses/admin/reorder", { courseId, modules: [{ id: moduleId, lessonIds: [lessons[0], lessons[2], lessons[1]] }], unassigned: [] });
  check("A1", "reorder lessons in one transaction", reorder.status === 200 && sql(`SELECT id FROM "Lesson" WHERE "courseId"='${courseId}' ORDER BY "sortOrder"`).split("\n")[1] === lessons[2]);
  await admin.post("/api/courses/admin/reorder", { courseId, modules: [{ id: moduleId, lessonIds: lessons }], unassigned: [] });

  // ─── Student experience ──────────────────────────────────────────
  section("Catalog + previews (Phase 2)");
  const cat = await anon.get("/courses");
  check("—", "catalog lists the published course", cat.status === 200 && cat.text.includes(`MUN Foundations ${RUN}`));
  const landing = await anon.get(`/courses/${slug}`);
  check("—", "course landing page renders with plans", landing.status === 200 && landing.text.includes("1 Week") && landing.text.includes("Lifetime"));
  const prev = await anon.post(`/api/courses/lessons/${lessons[0]}/playback`, {});
  check("P12", "anonymous preview playback allowed, watermark says Preview", prev.status === 200 && prev.json?.preview === true && prev.json?.watermark?.lines?.[0] === "Preview", prev.json);
  check("P1", "embed URL is signed and expires within hours", /expires=\d+/.test(prev.json?.embedUrl ?? "") && prev.json.expiresAt - Date.now() <= 3 * 3600_000 + 5000);
  const locked = await anon.post(`/api/courses/lessons/${lessons[1]}/playback`, {});
  check("—", "anonymous non-preview playback → 401 SIGN_IN_REQUIRED", locked.status === 401 && locked.json?.code === "SIGN_IN_REQUIRED", locked.json);
  const mockPlayer = await anon.get(prev.json?.embedUrl ?? "/");
  check("—", "mock player page serves (player.js receiver)", mockPlayer.status === 200 && mockPlayer.text.includes("playerjs.Receiver"));

  await s1.login(STUDENT);
  const ne = await s1.post(`/api/courses/lessons/${lessons[1]}/playback`, {});
  check("—", "signed-in, not enrolled → 403 NOT_ENROLLED", ne.status === 403 && ne.json?.code === "NOT_ENROLLED", ne.json);
  const learnRedirect = await anon.get(`/courses/${slug}/learn/${lessons[1]}`);
  check("—", "learn page redirects anonymous users to sign in", [307, 308].includes(learnRedirect.status) || learnRedirect.text.includes("NEXT_REDIRECT"), learnRedirect.status);

  section("Payments (Phase 3)");
  const noProfile = await s1.post("/api/courses/orders", { courseId, planId: plan7 });
  check("—", "order needs name + phone first", noProfile.status === 400 && noProfile.json?.code === "PROFILE_REQUIRED", noProfile.json);
  const badPhone = await s1.patch("/api/courses/auth/me", { name: "Asha Verma", phone: "12345" });
  check("—", "invalid phone rejected", badPhone.status === 400);
  await s1.patch("/api/courses/auth/me", { name: "Asha Verma", phone: "9876543210" });
  const o1 = await s1.post("/api/courses/orders", { courseId, planId: plan7 });
  const o1b = await s1.post("/api/courses/orders", { courseId, planId: plan7 });
  check("T1", "double-click on Buy reuses the open order", o1.json?.orderId && o1.json.orderId === o1b.json?.orderId && o1b.json?.reused === true, [o1.json, o1b.json]);
  const order1 = o1.json.orderId;
  const pend = await s1.post(`/api/courses/orders/${order1}/verify`, {});
  check("T13", "unpaid order verifies as pending", pend.json?.outcome === "pending", pend.json);
  check("—", "another learner can't verify my order", (await s2.post(`/api/courses/orders/${order1}/verify`, {})).status === 403);

  await s1.post(`/api/courses/orders/${order1}/mock-pay`, { outcome: "success" });
  const [v1, v2] = await Promise.all([s1.post(`/api/courses/orders/${order1}/verify`, {}), s1.post(`/api/courses/orders/${order1}/verify`, {})]);
  check("—", "verify → paid", v1.json?.outcome === "paid" && v2.json?.outcome === "paid", [v1.json, v2.json]);
  const exp1 = expiryMs(enrollmentOf(STUDENT, courseId));
  check("T3", "concurrent verifies extend access only once", Math.abs(exp1 - endOfDayIstPlus(7)) < 2000, new Date(exp1).toISOString());
  check("T12", "expiry is 23:59:59 IST", new Date(exp1 + IST).toISOString().slice(11, 19) === "23:59:59");
  check("—", "PAID order snapshot stored", sql(`SELECT "amountPaise"||':'||"durationDaysSnapshot"||':'||status FROM "CourseOrder" WHERE id='${order1}'`) === "19900:7:PAID");

  await admin.patch(`/api/courses/admin/plans/${plan7}`, { priceRupees: 299, durationDays: 10 });
  check("T6", "admin price/duration change doesn't touch the paid order", sql(`SELECT "amountPaise"||':'||"durationDaysSnapshot" FROM "CourseOrder" WHERE id='${order1}'`) === "19900:7");
  await admin.patch(`/api/courses/admin/plans/${plan7}`, { priceRupees: 199, durationDays: 7 });

  const o2 = await s1.post("/api/courses/orders", { courseId, planId: plan7 });
  await s1.post(`/api/courses/orders/${o2.json.orderId}/mock-pay`, { outcome: "success" });
  await s1.post(`/api/courses/orders/${o2.json.orderId}/verify`, {});
  const exp2 = expiryMs(enrollmentOf(STUDENT, courseId));
  check("T8", "renewal before expiry stacks on the old expiry", Math.abs(exp2 - (exp1 + 7 * 86400_000)) < 2000, [new Date(exp1).toISOString(), new Date(exp2).toISOString()]);
  check("T4", "second payment within the hour flagged DUPLICATE (still counted)", sql(`SELECT "flaggedReason" FROM "CourseOrder" WHERE id='${o2.json.orderId}'`).startsWith("DUPLICATE"));

  const o3 = await s1.post("/api/courses/orders", { courseId, planId: planLife });
  await s1.post(`/api/courses/orders/${o3.json.orderId}/mock-pay`, { outcome: "wrong-amount" });
  const v3 = await s1.post(`/api/courses/orders/${o3.json.orderId}/verify`, {});
  check("T5", "amount mismatch → flagged, no access change", v3.json?.outcome === "flagged" && Math.abs(expiryMs(enrollmentOf(STUDENT, courseId)) - exp2) < 2000, v3.json);

  const o4 = await s1.post("/api/courses/orders", { courseId, planId: planLife });
  await s1.post(`/api/courses/orders/${o4.json.orderId}/mock-pay`, { outcome: "failure" });
  const v4 = await s1.post(`/api/courses/orders/${o4.json.orderId}/verify`, {});
  check("—", "failed payment → failed", v4.json?.outcome === "failed", v4.json);

  section("Playback, heartbeat, progress");
  const pb = await s1.post(`/api/courses/lessons/${lessons[1]}/playback`, {});
  check("—", "enrolled learner gets a playback grant", pb.status === 200 && pb.json?.preview === false, pb.json);
  check("—", "watermark has name, masked email, learner code", pb.json?.watermark?.lines?.[0] === "Asha Verma" && /^st\*\*\*@example\.com$/.test(pb.json?.watermark?.lines?.[1] ?? "") && /^ID [A-Z0-9]{6}$/.test(pb.json?.watermark?.lines?.[2] ?? ""), pb.json?.watermark);
  check("—", "grant: speeds limited to 0.25× / 1× / 1.25×", JSON.stringify(pb.json?.speeds) === "[0.25,1,1.25]", pb.json?.speeds);
  check("—", "grant: learners can't seek past what they've watched", pb.json?.seek?.mode === "watched" && pb.json?.seek?.maxSec === 0, pb.json?.seek);
  backdate(STUDENT, lessons[1], 30);
  const hb = await s1.post("/api/courses/heartbeat", { lessonId: lessons[1], positionSec: 25, watchedDeltaSec: 25, tabId: "tabA-xyz", claim: true, playing: true });
  check("—", "heartbeat saves progress", hb.json?.ok === true && sql(`SELECT "positionSec" FROM "LessonProgress" lp JOIN "Learner" l ON l.id=lp."learnerId" WHERE l.email='${esc(STUDENT)}' AND lp."lessonId"='${lessons[1]}'`) === "25", hb.json);
  const resume = await s1.post(`/api/courses/lessons/${lessons[1]}/playback`, {});
  check("—", "playback resumes from saved position", resume.json?.resumeAt === 25, resume.json?.resumeAt);
  const tabB = await s1.post("/api/courses/heartbeat", { lessonId: lessons[1], positionSec: 26, tabId: "tabB-xyz", claim: true, playing: true });
  const tabA = await s1.post("/api/courses/heartbeat", { lessonId: lessons[1], positionSec: 27, tabId: "tabA-xyz", claim: false, playing: true });
  check("P9", "two tabs: the most recently played tab wins, the other is paused", tabB.json?.ok === true && tabA.json?.pause === "OTHER_TAB", [tabB.json, tabA.json]);
  section("No skipping ahead");
  const skip = await s1.post("/api/courses/heartbeat", { lessonId: lessons[1], positionSec: 55, watchedDeltaSec: 0, tabId: "tabB-xyz", claim: false, playing: true });
  const maxAfterSkip = Number(progressOf(STUDENT, lessons[1], "maxPositionSec"));
  check("—", "a jump far ahead is clamped by the server", skip.json?.ok === true && maxAfterSkip < 50 && skip.json?.completed !== true, { maxAfterSkip, r: skip.json });
  const back = await s1.post("/api/courses/heartbeat", { lessonId: lessons[1], positionSec: 5, tabId: "tabB-xyz", playing: true });
  check("—", "rewinding is always allowed and keeps the furthest point", back.json?.ok === true && progressOf(STUDENT, lessons[1], "positionSec") === "5" && Number(progressOf(STUDENT, lessons[1], "maxPositionSec")) === maxAfterSkip, progressOf(STUDENT, lessons[1], "positionSec"));
  const farStart = await s1.post(`/api/courses/lessons/${lessons[0]}/playback`, { startSec: 50 });
  check("—", "asking to start far ahead starts at the furthest watched point", farStart.status === 200 && farStart.json?.resumeAt <= 15, farStart.json?.resumeAt);
  const forged = await s1.post(`/api/courses/lessons/${lessons[0]}/complete`, { positionSec: 60 });
  check("—", "a forged 'ended' call doesn't complete an unwatched lesson", forged.status === 200 && forged.json?.completed === false, forged.json);
  const adminPb = await admin.post(`/api/courses/lessons/${lessons[1]}/playback`, {});
  check("—", "admins can seek freely to review lessons", adminPb.json?.seek?.mode === "free", adminPb.json?.seek);
  backdate(STUDENT, lessons[1], 40);
  const auto = await s1.post("/api/courses/heartbeat", { lessonId: lessons[1], positionSec: 58, watchedDeltaSec: 30, tabId: "tabB-xyz", claim: false, playing: true });
  check("—", "≥90% watched auto-completes the lesson", auto.json?.completed === true, auto.json);
  backdate(STUDENT, lessons[0], 60);
  const comp = await s1.post(`/api/courses/lessons/${lessons[0]}/complete`, { positionSec: 60 });
  check("—", "explicit complete (ended event)", comp.status === 200);
  const my = await s1.get("/courses/my");
  check("—", "My courses page shows progress", my.status === 200 && my.text.includes(`MUN Foundations ${RUN}`) && my.text.includes("2/3"));
  const learn = await s1.get(`/courses/${slug}/learn/${lessons[1]}`);
  check("—", "learn page renders for the enrolled learner", learn.status === 200 && learn.text.includes("Lesson 2 of 3"), learn.status);

  section("Lesson discussion");
  const c0 = await s1.get(`/api/courses/lessons/${lessons[1]}/comments`);
  check("—", "enrolled learner sees the (empty) discussion", c0.status === 200 && c0.json?.total === 0 && c0.json?.canPost === true, c0.json);
  const c1 = await s1.post(`/api/courses/lessons/${lessons[1]}/comments`, { body: "How long should an opening speech be?" });
  check("—", "learner posts a comment", c1.status === 200 && !!c1.json?.id, c1.json);
  const r1 = await admin.post(`/api/courses/lessons/${lessons[1]}/comments`, { body: "About 60–90 seconds.", parentId: c1.json?.id });
  check("—", "admin replies", r1.status === 200, r1.json);
  const like = await s1.post(`/api/courses/comments/${r1.json?.id}/like`, {});
  check("—", "like toggles on", like.json?.liked === true && like.json?.likeCount === 1, like.json);
  const c2 = await s1.get(`/api/courses/lessons/${lessons[1]}/comments?sort=new`);
  const thread = c2.json?.comments?.[0];
  check("—", "thread shows the reply, the like and the Instructor badge", thread?.replies?.[0]?.author?.instructor === true && thread?.replies?.[0]?.likedByMe === true && thread?.author?.name === "Asha Verma", thread);
  check("—", "no learner email is exposed in the discussion", !c2.text.includes(STUDENT) && !c2.text.includes("admin@smjmun.test"));
  const unlike = await s1.post(`/api/courses/comments/${r1.json?.id}/like`, {});
  check("—", "like toggles off", unlike.json?.liked === false && unlike.json?.likeCount === 0, unlike.json);
  check("—", "anonymous visitor can't read a locked lesson's discussion", (await anon.get(`/api/courses/lessons/${lessons[1]}/comments`)).status === 403);
  check("—", "anonymous visitor can't post", (await anon.post(`/api/courses/lessons/${lessons[0]}/comments`, { body: "hi" })).status === 401);
  check("—", "empty comment rejected", (await s1.post(`/api/courses/lessons/${lessons[1]}/comments`, { body: "   " })).status === 400);
  check("—", "learner can't delete someone else's comment", (await s1.del(`/api/courses/comments/${r1.json?.id}`)).status === 403);
  check("—", "admin can delete any comment", (await admin.del(`/api/courses/comments/${c1.json?.id}`)).status === 200);
  const c3 = await s1.get(`/api/courses/lessons/${lessons[1]}/comments`);
  check("—", "deleted comment keeps its replies, text wiped", c3.json?.comments?.[0]?.deleted === true && c3.json?.comments?.[0]?.body === "" && c3.json?.comments?.[0]?.replies?.length === 1, c3.json?.comments?.[0]);

  section("Feedback");
  check("—", "feedback needs a rating", (await s1.post("/api/courses/feedback", { courseId, lessonId: lessons[1], rating: 0, message: "ok" })).status === 400);
  check("—", "anonymous feedback refused", (await anon.post("/api/courses/feedback", { courseId, rating: 5, message: "Great course" })).status === 401);
  const fb = await s1.post("/api/courses/feedback", { courseId, lessonId: lessons[1], rating: 5, message: "Loved the caucusing examples." });
  check("—", "learner sends feedback", fb.status === 200 && fb.json?.ok === true, fb.json);
  check("—", "feedback stored and emailed to the owner", sql(`SELECT rating || '|' || ("emailedAt" IS NOT NULL) FROM "CourseFeedback" WHERE id='${esc(fb.json?.id)}'`) === "5|true");
  const afb = await admin.get(`/api/courses/admin/feedback?courseId=${courseId}`);
  check("—", "Studio shows feedback with the learner's email", afb.json?.count === 1 && afb.json?.items?.[0]?.email === STUDENT && afb.json?.average === 5, afb.json);
  check("—", "non-admin can't read feedback", (await s1.get(`/api/courses/admin/feedback?courseId=${courseId}`)).status === 403);
  const studio = await admin.get("/courses/admin");
  check("—", "Studio home has the all-courses sales table", studio.status === 200 && studio.text.includes("Sales by course") && studio.text.includes(`MUN Foundations ${RUN}`));
  check("—", "no 'diplomacy' wording on the catalog", !/diplomacy/i.test((await anon.get("/courses")).text));

  section("Single device (S1, S2, S6)");
  await s1b.login(STUDENT);
  const kicked = await s1.post("/api/courses/heartbeat", { lessonId: lessons[1], positionSec: 30, tabId: "tabB-xyz", playing: true });
  check("S1", "signing in on a phone kicks the laptop on its next heartbeat", kicked.json?.kick === "SIGNED_IN_ELSEWHERE", kicked.json);
  const kickedPreview = await s1.post("/api/courses/heartbeat", { lessonId: lessons[0], positionSec: 5, tabId: "tabB-xyz", playing: true });
  check("S1", "…also while watching a free preview lesson", kickedPreview.json?.kick === "SIGNED_IN_ELSEWHERE", kickedPreview.json);
  const anonPreviewHb = await anon.post("/api/courses/heartbeat", { lessonId: lessons[0], positionSec: 5, tabId: "anon-tab", playing: true });
  check("P12", "anonymous preview viewer's heartbeat is fine", anonPreviewHb.json?.ok === true, anonPreviewHb.json);
  const kpb = await s1.post(`/api/courses/lessons/${lessons[1]}/playback`, {});
  check("S1", "the kicked device can't get a new playback URL", kpb.status === 401 && kpb.json?.code === "SIGNED_IN_ELSEWHERE", kpb.json);
  check("—", "the new device plays", (await s1b.post(`/api/courses/lessons/${lessons[1]}/playback`, {})).status === 200);

  // S2: fake 4 kicks in the last 24h, then two more sign-ins → locked.
  const sharerId = sql(`SELECT id FROM "Learner" WHERE email='${esc(STUDENT2)}'`);
  for (let i = 0; i < 4; i++) {
    sql(`INSERT INTO "LearnerSession" (id,"learnerId","tokenHash","expiresAt","revokedAt","revokedReason") VALUES ('fake${i}${RUN}','${sharerId}','h${i}${RUN}',now()+interval '1 day',now()-interval '1 hour','SIGNED_IN_ELSEWHERE')`);
  }
  const s2b = new Client("sharer second device");
  const lockTry = await s2b.login(STUDENT2);
  check("S2", "too many device switches in 24 h locks the account", lockTry.status === 423 && lockTry.json?.code === "LOCKED", lockTry.json);
  const lockedPb = await s2.post(`/api/courses/lessons/${lessons[0]}/playback`, {});
  check("S2", "locked account's existing session is signed out too", lockedPb.json?.watermark?.lines?.[0] === "Preview" || lockedPb.status === 423, lockedPb.json);
  const unlock = await admin.post("/api/courses/admin/enrollments", { action: "unlock", learnerId: sharerId });
  sql(`DELETE FROM "LearnerSession" WHERE "learnerId"='${sharerId}'`);
  check("S2", "admin unlock → can sign in again", unlock.status === 200 && (await s2b.login(STUDENT2)).status === 200);

  const sLog = new Client("logout test");
  await sLog.login(`logout-${RUN}@example.com`);
  await sLog.post("/api/courses/auth/logout", {});
  const me = await sLog.get("/api/courses/auth/me");
  check("S6", "logout revokes the current session", me.json?.learner === null);

  section("Admin access controls (P6, P7, A4, T9, T11)");
  const studentId = sql(`SELECT id FROM "Learner" WHERE email='${esc(STUDENT)}'`);
  await admin.post("/api/courses/admin/enrollments", { action: "revoke", courseId, learnerId: studentId, reason: "test" });
  const rv = await s1b.post("/api/courses/heartbeat", { lessonId: lessons[1], positionSec: 31, tabId: "tabP", playing: true });
  check("P7", "admin revoke → next heartbeat kicks REVOKED", rv.json?.kick === "REVOKED", rv.json);
  await admin.post("/api/courses/admin/enrollments", { action: "restore", courseId, learnerId: studentId });
  check("—", "admin restore → plays again", (await s1b.post(`/api/courses/lessons/${lessons[1]}/playback`, {})).status === 200);

  sql(`UPDATE "Enrollment" SET "expiresAt"=now()-interval '1 minute' WHERE "learnerId"='${studentId}' AND "courseId"='${courseId}'`);
  const ex = await s1b.post("/api/courses/heartbeat", { lessonId: lessons[1], positionSec: 32, tabId: "tabP", playing: true });
  check("P6", "access expiring mid-video → heartbeat kicks EXPIRED", ex.json?.kick === "EXPIRED", ex.json);
  check("P10", "expired learner can't fetch a new URL", (await s1b.post(`/api/courses/lessons/${lessons[1]}/playback`, {})).json?.code === "EXPIRED");
  const o5 = await s1b.post("/api/courses/orders", { courseId, planId: plan7 });
  await s1b.post(`/api/courses/orders/${o5.json.orderId}/mock-pay`, { outcome: "success" });
  await s1b.post(`/api/courses/orders/${o5.json.orderId}/verify`, {});
  check("T9", "renewal after expiry starts from today", Math.abs(expiryMs(enrollmentOf(STUDENT, courseId)) - endOfDayIstPlus(7)) < 2000);
  check("T9", "progress kept after renewal", sql(`SELECT count(*) FROM "LessonProgress" WHERE "learnerId"='${studentId}' AND completed`) === "2");

  const grant = await admin.post("/api/courses/admin/enrollments", { action: "grant", courseId, email: `eb-${RUN}@example.com`, durationDays: null, name: "EB Member" });
  check("A4", "admin grant (lifetime) creates ADMIN_GRANT enrollment", grant.status === 200 && enrollmentOf(`eb-${RUN}@example.com`, courseId).endsWith("|ADMIN_GRANT") && enrollmentOf(`eb-${RUN}@example.com`, courseId).startsWith("|"));
  check("A4", "grant is in the audit log", Number(sql(`SELECT count(*) FROM "CourseAuditLog" WHERE action='ENROLLMENT_GRANT'`)) >= 1);

  const refund = await admin.post(`/api/courses/admin/orders/${o5.json.orderId}`, { action: "refund", revoke: true });
  check("T11", "refund with revoke → order REFUNDED, access revoked", refund.status === 200 && sql(`SELECT status FROM "CourseOrder" WHERE id='${o5.json.orderId}'`) === "REFUNDED" && enrollmentOf(STUDENT, courseId).split("|")[1] !== "");
  await admin.post("/api/courses/admin/enrollments", { action: "restore", courseId, learnerId: studentId });

  const flagged = await admin.post(`/api/courses/admin/orders/${o3.json.orderId}`, { action: "clearFlag", grant: false });
  check("T5", "admin can reject a flagged order", flagged.status === 200 && sql(`SELECT status FROM "CourseOrder" WHERE id='${o3.json.orderId}'`) === "FAILED");

  section("Replace a video (U7)");
  const rep = await admin.post(`/api/courses/admin/lessons/${lessons[2]}/video`, { replace: false });
  const newVid = rep.json?.videoId;
  check("U7", "replacement upload doesn't swap until ready", sql(`SELECT "videoId" FROM "Lesson" WHERE id='${lessons[2]}'`) === videoIds[2]);
  const newGuid = sql(`SELECT "providerVideoId" FROM "Video" WHERE id='${newVid}'`);
  await webhook({ VideoLibraryId: LIBRARY, VideoGuid: newGuid, Status: 3, EventId: `rep-${RUN}`, Timestamp: new Date().toISOString() });
  check("U7", "replacement READY → lesson switches to the new video", sql(`SELECT "videoId" FROM "Lesson" WHERE id='${lessons[2]}'`) === newVid);
  check("U7", "old video queued for deletion after the grace period", sql(`SELECT ("detachedAt" IS NOT NULL)::text FROM "Video" WHERE id='${videoIds[2]}'`) === "true");

  const failVid = await admin.post(`/api/courses/admin/lessons/${lessons[1]}/video`, { replace: false });
  const failGuid = sql(`SELECT "providerVideoId" FROM "Video" WHERE id='${failVid.json?.videoId}'`);
  await webhook({ VideoLibraryId: LIBRARY, VideoGuid: failGuid, Status: 5, EventId: `fail-${RUN}`, Timestamp: new Date().toISOString(), Reason: "corrupt file" });
  check("U3", "encoding failure → FAILED with message; lesson keeps the old video", sql(`SELECT status FROM "Video" WHERE id='${failVid.json?.videoId}'`) === "FAILED" && sql(`SELECT "videoId" FROM "Lesson" WHERE id='${lessons[1]}'`) === videoIds[1]);

  section("Cron (T2, U1, reminders)");
  check("—", "cron requires the secret", (await anon.get("/api/cron/courses")).status === 401);
  const o6 = await s2b.post("/api/courses/orders", { courseId, planId: plan7 });
  let o6id = o6.json?.orderId;
  if (o6.json?.code === "PROFILE_REQUIRED") {
    await s2b.patch("/api/courses/auth/me", { name: "Ravi Kumar", phone: "9123456780" });
    o6id = (await s2b.post("/api/courses/orders", { courseId, planId: plan7 })).json?.orderId;
  }
  await s2b.post(`/api/courses/orders/${o6id}/mock-pay`, { outcome: "success" }); // paid, but "tab closed" before verify
  sql(`UPDATE "CourseOrder" SET "createdAt"=now()-interval '20 minutes' WHERE id='${o6id}'`);
  const abandoned = await admin.post(`/api/courses/admin/lessons/${lessons[0]}/video`, { replace: false }); // admin closes the tab (U1)
  const abandonedId = abandoned.json?.videoId;
  sql(`UPDATE "Video" SET "createdAt"=now()-interval '3 days' WHERE id='${abandonedId}'`);
  sql(`UPDATE "Enrollment" SET "expiresAt"=now()+interval '2 days', "remindedAt"=NULL WHERE "learnerId"='${studentId}' AND "courseId"='${courseId}'`);
  sql(`UPDATE "Video" SET "detachedAt"=now()-interval '8 days' WHERE id='${videoIds[2]}'`);
  const cron = await anon.get("/api/cron/courses", { authorization: `Bearer ${CRON}` });
  check("T2", "cron reconciles a paid order whose tab was closed", cron.status === 200 && sql(`SELECT status FROM "CourseOrder" WHERE id='${o6id}'`) === "PAID", cron.json);
  check("—", "cron sends the 3-day expiry reminder once", sql(`SELECT ("remindedAt" IS NOT NULL)::text FROM "Enrollment" WHERE "learnerId"='${studentId}' AND "courseId"='${courseId}'`) === "true" && (cron.json?.reminders?.sent ?? 0) >= 1, cron.json?.reminders);
  check("U7", "cron deletes detached videos after 7 days", sql(`SELECT status FROM "Video" WHERE id='${videoIds[2]}'`) === "DELETED");
  check("U1", "cron deletes uploads abandoned for 48 h; lesson keeps its video", sql(`SELECT status FROM "Video" WHERE id='${abandonedId}'`) === "DELETED" && sql(`SELECT "videoId" FROM "Lesson" WHERE id='${lessons[0]}'`) === videoIds[0]);
  const cron2 = await anon.get("/api/cron/courses", { authorization: `Bearer ${CRON}` });
  check("—", "second cron run sends no duplicate reminder", cron2.json?.reminders?.sent === 0, cron2.json?.reminders);

  section("Archive + deletes (P14, T14, A2)");
  await admin.patch(`/api/courses/admin/courses/${courseId}`, { status: "ARCHIVED" });
  const cat2 = await anon.get("/courses");
  check("P14", "archived course hidden from catalog", !cat2.text.includes(`MUN Foundations ${RUN}`));
  check("P14", "enrolled learner still watches an archived course", (await s1b.post(`/api/courses/lessons/${lessons[1]}/playback`, {})).status === 200);
  check("P14", "archived course can't be bought", (await s2b.post("/api/courses/orders", { courseId, planId: plan7 })).status === 400);
  check("P14", "anonymous preview of archived course blocked", (await anon.post(`/api/courses/lessons/${lessons[0]}/playback`, {})).status !== 200);
  check("T14", "course with enrollments can't be deleted", (await admin.del(`/api/courses/admin/courses/${courseId}`)).status === 400);
  check("A2", "published lesson can't be deleted", (await admin.del(`/api/courses/admin/lessons/${lessons[1]}`)).status === 400);

  section("Security odds and ends");
  const xo = await s1b.post("/api/courses/orders", { courseId, planId: plan7 }, { origin: "https://evil.example" });
  check("—", "cross-origin POST rejected (CSRF)", xo.status === 403, xo.status);
  const pageHtml = (await s1b.get(`/courses/${slug}/learn/${lessons[1]}`)).text;
  check("—", "no secret env values leak into pages", !pageHtml.includes(WEBHOOK_KEY));

  console.log(`\n${passed} passed, ${failures.length} failed`);
  if (failures.length) {
    console.log("\nFailures:\n - " + failures.join("\n - "));
    process.exit(1);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
