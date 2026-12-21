import { SubscriptionStatus } from "@prisma/client";
import { db } from "@/lib/db";
import { client } from "@/lib/sanity/client";
import { urlFor } from "@/lib/sanity/image";
import { sendBlogNotification } from "./send-blog-notification";

/**
 * "New blog" emails to newsletter subscribers. Two callers:
 *  - the Sanity webhook (app/api/webhooks/sanity), when a blog is published or edited;
 *  - the daily cron (catchUpBlogEmails), for a blog whose publish date simply
 *    arrived: Sanity sends no event for that.
 * BlogNotificationSent holds one row per slug already emailed, so a blog is
 * emailed once whichever caller gets there first.
 */

export interface BlogDoc {
  _id?: string;
  title?: string;
  slug?: string | { current?: string };
  excerpt?: string | null;
  publishedAt?: string | null;
  isQueuedForAutoPublish?: boolean | null;
  coverImage?: { asset?: { url?: string; _ref?: string } } | null;
}

export type NotifyOutcome =
  | { status: "not-live" | "already" | "no-subscribers" | "missing-fields" }
  | { status: "test-mode"; subscribers: number }
  | { status: "sent"; sent: number; subscribers: number; failed: number }
  | { status: "failed"; error: string };

export const slugOf = (b: BlogDoc) => (typeof b.slug === "string" ? b.slug : b.slug?.current) || "";

/** Live = published copy (not a draft), not waiting in the auto-publish queue, date reached. */
export function isLive(b: BlogDoc, now = Date.now()) {
  return (
    !String(b._id ?? "").startsWith("drafts.") &&
    b.isQueuedForAutoPublish !== true &&
    !!b.publishedAt &&
    new Date(b.publishedAt).getTime() <= now
  );
}

export async function notifyBlog(blog: BlogDoc): Promise<NotifyOutcome> {
  const slug = slugOf(blog);
  if (!blog.title || !slug) return { status: "missing-fields" };
  if (!isLive(blog)) return { status: "not-live" };

  let imageUrl: string | undefined;
  try {
    const c = blog.coverImage;
    imageUrl = c?.asset?.url || (c?.asset ? urlFor(c as never).width(1200).url() : undefined);
  } catch {
    imageUrl = undefined;
  }

  // Claim the slug first, so a retry or a second caller never emails everyone twice.
  try {
    await db.blogNotificationSent.create({ data: { slug } });
  } catch (e) {
    if ((e as { code?: string })?.code === "P2002") return { status: "already" };
    throw e;
  }

  const subscribers = await db.newsletterSubscriber.findMany({
    where: { status: SubscriptionStatus.ACTIVE },
    select: { email: true },
  });
  const emails = subscribers.map((s) => s.email);
  if (!emails.length) return { status: "no-subscribers" };

  const result = await sendBlogNotification(emails, {
    title: blog.title,
    excerpt: blog.excerpt || "Read our latest post on SMJMUN.",
    slug,
    imageUrl,
  });
  if (result.skipped || (!result.success && result.sent === 0)) {
    // Nothing went out (local test mode, or a failure): free the slug, so a test
    // run never blocks the real email and the next try can send it.
    await db.blogNotificationSent.delete({ where: { slug } }).catch(() => {});
  }
  if (result.skipped) return { status: "test-mode", subscribers: emails.length };
  if (!result.success && result.sent === 0) return { status: "failed", error: result.error ?? "unknown error" };
  return { status: "sent", sent: result.sent, subscribers: emails.length, failed: result.failed };
}

/** Only blogs that went live this recently are caught up, so an old post can never trigger a mass email. */
const CATCH_UP_DAYS = 3;

/**
 * Email the blogs whose publish date has passed but which were never emailed
 * (a future-dated post reaching its date fires no Sanity event).
 */
export async function catchUpBlogEmails(now = Date.now()) {
  const since = new Date(now - CATCH_UP_DAYS * 86_400_000).toISOString();
  const blogs = await client.withConfig({ useCdn: false }).fetch<BlogDoc[]>(
    `*[_type == "blog" && defined(slug.current) && !(_id in path("drafts.**"))
       && isQueuedForAutoPublish != true && publishedAt <= $now && publishedAt >= $since]
       { _id, title, slug, excerpt, publishedAt, isQueuedForAutoPublish, coverImage{ asset->{ url } } }`,
    { now: new Date(now).toISOString(), since },
  );
  const done = new Set(
    (await db.blogNotificationSent.findMany({ where: { slug: { in: blogs.map(slugOf) } }, select: { slug: true } })).map((r) => r.slug),
  );
  const out: { slug: string; status: string }[] = [];
  for (const b of blogs) {
    if (done.has(slugOf(b))) continue;
    const r = await notifyBlog(b);
    out.push({ slug: slugOf(b), status: r.status });
  }
  return out;
}
