import { NextResponse } from "next/server";
import { runCoursesCron } from "@/lib/courses/cron";
import { sweepStale } from "@/lib/dais/drive-save";

export const maxDuration = 60;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const result = await runCoursesCron();
  // Chamber recordings no open page has picked up (shares this daily run instead of needing its own cron)
  await sweepStale(5).catch((e) => console.error("recording sweep:", (e as Error).message));
  return NextResponse.json({ ok: true, ...result });
}
