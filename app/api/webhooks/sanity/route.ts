import { NextRequest, NextResponse } from "next/server";
import { isValidSignature, SIGNATURE_HEADER_NAME } from "@sanity/webhook";
import { db } from "@/lib/db";
import { sendBlogNotification } from "@/lib/email/send-blog-notification";
import { SubscriptionStatus } from "@prisma/client";
import { urlFor } from "@/lib/sanity/image";

const secret = process.env.SANITY_WEBHOOK_SECRET;

export async function POST(request: NextRequest) {
  try {
    const signature = request.headers.get(SIGNATURE_HEADER_NAME);
    const body = await request.text(); // Read the body into a string

    // Fail closed: without a secret and a valid signature nobody can trigger a mass email.
    if (!secret) {
      console.error("SANITY_WEBHOOK_SECRET is not set. Rejecting webhook.");
      return NextResponse.json({ success: false, message: "Webhook not configured" }, { status: 503 });
    }
    if (!signature || !(await isValidSignature(body, signature, secret))) {
      return NextResponse.json({ success: false, message: "Invalid signature" }, { status: 401 });
    }

    const payload = JSON.parse(body);

    // Blog posts are the "blog" document type (sanity/schemas/blog.ts).
    if (payload._type === "blog") {
      const { title, slug, excerpt, coverImage } = payload;

      const slugValue = slug?.current || slug;

      if (!title || !slugValue) {
        return NextResponse.json({ success: false, message: "Missing title or slug" }, { status: 400 });
      }

      // Not live yet: a draft copy, a queued post, or one dated in the future. The
      // email goes out on the later event that publishes it (the auto-publish cron
      // sets publishedAt, which fires this webhook again).
      const notLive =
        String(payload._id ?? "").startsWith("drafts.") ||
        payload.isQueuedForAutoPublish === true ||
        !payload.publishedAt ||
        new Date(payload.publishedAt).getTime() > Date.now();
      if (notLive) {
        return NextResponse.json({ success: true, message: "Blog not published yet, no email sent" });
      }

      let imageUrl: string | undefined;
      try {
        imageUrl = coverImage?.asset?.url || (coverImage?.asset ? urlFor(coverImage).width(1200).url() : undefined);
      } catch {
        imageUrl = undefined;
      }

      // 0. Claim this slug so a retry or a second event never emails everyone twice.
      try {
        await db.blogNotificationSent.create({ data: { slug: String(slugValue) } });
      } catch (e: any) {
        if (e?.code === "P2002") {
          return NextResponse.json({ success: true, message: "Already notified for this post" });
        }
        throw e;
      }

      // 1. Fetch active subscribers
      const subscribers = await db.newsletterSubscriber.findMany({
        where: {
          status: SubscriptionStatus.ACTIVE,
        },
        select: {
          email: true,
        },
      });

      const emails = subscribers.map((sub) => sub.email);

      if (emails.length > 0) {
        // 2. Send email via Resend
        const result = await sendBlogNotification(emails, {
          title,
          excerpt: excerpt || "Read our latest post on SMJMUN.",
          slug: slugValue,
          imageUrl,
        });
        if (result.skipped || (!result.success && result.sent === 0)) {
          // Nothing went out (local test mode, or a failure): free the slug, so a
          // test run never blocks the real email and Sanity's retry can send it.
          await db.blogNotificationSent.delete({ where: { slug: String(slugValue) } }).catch(() => {});
        }
        if (!result.success && result.sent === 0) {
          return NextResponse.json({ success: false, message: `Sending failed: ${result.error}` }, { status: 500 });
        }
        return NextResponse.json({
          success: result.success,
          message: result.skipped
            ? `EMAIL_MODE is "test": ${emails.length} subscribers found, nothing sent`
            : `Notification sent to ${result.sent} of ${emails.length} subscribers`,
        });
      }

      return NextResponse.json({ success: true, message: "No active subscribers" });
    }

    return NextResponse.json({ success: true, message: "Webhook received, ignored (not a blog)" });
  } catch (err: any) {
    console.error("Webhook Error:", err.message);
    return NextResponse.json({ success: false, message: "Internal server error" }, { status: 500 });
  }
}
