import { resend } from "./client";
import { blogNotificationTemplate } from "./templates/blog-notification-template";

export interface BlogNotificationData {
  title: string;
  excerpt: string;
  slug: string;
  imageUrl?: string;
}

export interface BlogNotificationResult {
  success: boolean;
  sent: number;
  failed: number;
  skipped?: boolean;
  error?: string;
}

export async function sendBlogNotification(
  subscribers: string[],
  blogData: BlogNotificationData
): Promise<BlogNotificationResult> {
  const fromEmail = process.env.EMAIL_FROM || "SMJMUN <info@smjmun.com>";
  // Same rule as sendEmail(): only "test" (the default in `next dev`) holds emails back.
  const mode = process.env.EMAIL_MODE || (process.env.NODE_ENV === "development" ? "test" : "production");
  const isProduction = mode !== "test";

  if (!isProduction) {
    console.log(`[DEV] Skipping blog notification "${blogData.title}" to ${subscribers.length} subscribers: ${subscribers.join(", ")}`);
    return { success: true, sent: 0, failed: 0, skipped: true };
  }

  let sent = 0;
  let failed = 0;
  let lastError: string | undefined;

  // Resend batch API accepts up to 100 emails per batch.
  const batchSize = 100;
  const batches = [];

  for (let i = 0; i < subscribers.length; i += batchSize) {
    batches.push(subscribers.slice(i, i + batchSize));
  }

  try {
    for (const batch of batches) {
      const emailPayloads = batch.map((email) => ({
        from: fromEmail,
        to: [email],
        subject: `New Post: ${blogData.title}`,
        html: blogNotificationTemplate(
          blogData.title,
          blogData.excerpt,
          blogData.slug,
          blogData.imageUrl
        ).replace("{{email_address}}", encodeURIComponent(email)), // Replace unsubscribe placeholder
      }));

      // Use Resend's batch sending API
      const { error } = await resend.batch.send(emailPayloads);

      if (error) {
        console.error("[Blog Notification] Error sending batch:", error);
        failed += batch.length;
        lastError = error.message;
      } else {
        sent += batch.length;
      }
    }

    return { success: failed === 0, sent, failed, error: lastError };
  } catch (error) {
    console.error("[Blog Notification] Unhandled error:", error);
    return { success: false, sent, failed: subscribers.length - sent, error: (error as Error).message };
  }
}
