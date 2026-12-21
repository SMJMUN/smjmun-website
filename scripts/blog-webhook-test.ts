// Check the "new blog → email subscribers" webhook locally, without Sanity calling us.
// Run:  npx tsx --env-file=.env scripts/blog-webhook-test.ts
//
// It signs payloads the way Sanity does and calls the route handler directly.
// Keep EMAIL_MODE=test (or unset): then nothing is sent, the subscribers who
// would get it are printed instead. The latest real blog from Sanity is used,
// so the cover image and slug are real.
import { encodeSignatureHeader, SIGNATURE_HEADER_NAME } from "@sanity/webhook";

if (process.env.EMAIL_MODE !== "test") throw new Error('Set EMAIL_MODE="test" in .env for this check: any other mode emails every subscriber.');
const SECRET = "local-test-secret";
process.env.SANITY_WEBHOOK_SECRET = SECRET;

let fails = 0;
const ok = (c: unknown, m: string) => { console.log(c ? "ok  " : "FAIL", m); if (!c) fails++; };

(async () => {
  const { POST } = await import("../app/api/webhooks/sanity/route");
  const { client } = await import("../lib/sanity/client");
  const { db } = await import("../lib/db");

  const call = async (payload: object, secret = SECRET) => {
    const body = JSON.stringify(payload);
    const sig = await encodeSignatureHeader(body, Date.now(), secret);
    const res = await POST(new Request("http://localhost/api/webhooks/sanity", { method: "POST", body, headers: { [SIGNATURE_HEADER_NAME]: sig } }) as never);
    return { status: res.status, ...(await res.json()) } as { status: number; success: boolean; message: string };
  };

  const blog = await client.fetch(`*[_type == "blog" && defined(slug.current) && !(_id in path("drafts.**"))] | order(publishedAt desc)[0]`);
  if (!blog) throw new Error("No blog in Sanity to test with");
  console.log(`using blog "${blog.title}" (${blog.slug.current})`);
  const subs = await db.newsletterSubscriber.count({ where: { status: "ACTIVE" } });
  console.log(`active subscribers in this database: ${subs}`);
  const live = { ...blog, isQueuedForAutoPublish: false, publishedAt: new Date(Date.now() - 60_000).toISOString() };
  const already = await db.blogNotificationSent.findUnique({ where: { slug: blog.slug.current } });

  let r = await call(live, "wrong-secret");
  ok(r.status === 401, `wrong signature refused (${r.status})`);
  r = await call({ ...live, _type: "post" });
  ok(r.message.includes("not a blog"), `other document types ignored: ${r.message}`);
  r = await call({ ...live, isQueuedForAutoPublish: true });
  ok(r.message.includes("not published yet"), `queued blog waits: ${r.message}`);
  r = await call({ ...live, publishedAt: new Date(Date.now() + 86_400_000).toISOString() });
  ok(r.message.includes("not published yet"), `future-dated blog waits: ${r.message}`);
  r = await call({ ...live, _id: "drafts." + blog._id });
  ok(r.message.includes("not published yet"), `draft ignored: ${r.message}`);
  r = await call(live);
  console.log(`  published blog → ${r.status} ${r.message}`);
  if (already) ok(r.message.includes("Already notified"), "this blog was already emailed before, so it is not sent twice");
  else {
    ok(r.status === 200 && (subs === 0 ? r.message.includes("No active") : r.message.includes(`${subs} subscribers found`)), "published blog reaches the email step");
    ok(!(await db.blogNotificationSent.findUnique({ where: { slug: blog.slug.current } })), "test mode leaves no 'already sent' mark behind");
  }

  // Daily cron: a future-dated blog is caught up once its date passes, old ones never.
  const { catchUpBlogEmails } = await import("../lib/email/notify-blog");
  const today = await catchUpBlogEmails();
  console.log(`  cron today: ${JSON.stringify(today)}`);
  ok(today.every((x) => x.status !== "sent"), "cron today sends nothing in test mode");
  const next = await client.fetch<{ slug: string; publishedAt: string } | null>(
    `*[_type == "blog" && !(_id in path("drafts.**")) && isQueuedForAutoPublish != true && publishedAt > now()] | order(publishedAt asc)[0]{ "slug": slug.current, publishedAt }`);
  if (next) {
    const dayAfter = new Date(next.publishedAt).getTime() + 12 * 3600_000;
    const later = await catchUpBlogEmails(dayAfter);
    console.log(`  cron 12 h after ${next.slug} goes live: ${JSON.stringify(later)}`);
    ok(later.some((x) => x.slug === next.slug && x.status === "test-mode"), "future-dated blog is picked up by the cron once its date passes");
    const muchLater = await catchUpBlogEmails(new Date(next.publishedAt).getTime() + 10 * 86_400_000);
    ok(!muchLater.some((x) => x.slug === next.slug), "but not if it went live more than 3 days ago (no surprise mass email)");
    ok(!(await db.blogNotificationSent.findUnique({ where: { slug: next.slug } })), "test mode leaves no mark on it");
  } else console.log("  (no future-dated blog in Sanity to test the cron with)");
  console.log(fails ? `${fails} FAILED` : "all passed");
  process.exit(fails ? 1 : 0);
})();
