import { NextResponse } from "next/server";
import { runCoursesCron } from "@/lib/courses/cron";
import { sweepStale } from "@/lib/dais/drive-save";
import { catchUpBlogEmails } from "@/lib/email/notify-blog";

export const maxDuration = 60;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const result = await runCoursesCron();
  // Chamber recordings no open page has picked up (shares this daily run instead of needing its own cron)
  await sweepStale(5).catch((e) => console.error("recording sweep:", (e as Error).message));
  // Blogs whose publish date arrived since the last run: Sanity sends no event for that.
  const blogEmails = await catchUpBlogEmails().catch((e) => {
    console.error("blog emails:", (e as Error).message);
    return [];
  });
  return NextResponse.json({ ok: true, ...result, blogEmails });
}
