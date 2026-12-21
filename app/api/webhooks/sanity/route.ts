import { NextRequest, NextResponse } from "next/server";
import { isValidSignature, SIGNATURE_HEADER_NAME } from "@sanity/webhook";
import { notifyBlog } from "@/lib/email/notify-blog";

const secret = process.env.SANITY_WEBHOOK_SECRET;

const MESSAGES = {
  "missing-fields": "Missing title or slug",
  "not-live": "Blog not published yet, no email sent",
  already: "Already notified for this post",
  "no-subscribers": "No active subscribers",
} as const;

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

    // Blog posts are the "blog" document type (sanity/schemas/blog.ts). A post that
    // is not live yet is emailed later: by the event that publishes it, or by the
    // daily cron once its publish date arrives (lib/email/notify-blog.ts).
    if (payload._type !== "blog") {
      return NextResponse.json({ success: true, message: "Webhook received, ignored (not a blog)" });
    }

    const r = await notifyBlog(payload);
    switch (r.status) {
      case "missing-fields":
        return NextResponse.json({ success: false, message: MESSAGES[r.status] }, { status: 400 });
      case "failed":
        return NextResponse.json({ success: false, message: `Sending failed: ${r.error}` }, { status: 500 });
      case "test-mode":
        return NextResponse.json({ success: true, message: `EMAIL_MODE is "test": ${r.subscribers} subscribers found, nothing sent` });
      case "sent":
        return NextResponse.json({ success: r.failed === 0, message: `Notification sent to ${r.sent} of ${r.subscribers} subscribers` });
      default:
        return NextResponse.json({ success: true, message: MESSAGES[r.status] });
    }
  } catch (err: any) {
    console.error("Webhook Error:", err.message);
    return NextResponse.json({ success: false, message: "Internal server error" }, { status: 500 });
  }
}
