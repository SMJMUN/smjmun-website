import { NextResponse } from "next/server";
import { handleBunnyWebhook } from "@/lib/courses/videos";

/**
 * Bunny Stream encoding webhook (plan §6.3). The HMAC is computed over the
 * RAW body, so read text first and never re-serialize before verifying.
 */
export async function POST(request: Request) {
  const raw = await request.text();
  try {
    const { status, body } = await handleBunnyWebhook(raw, request.headers.get("x-bunnystream-signature"));
    return NextResponse.json(body, { status });
  } catch (e) {
    console.error("[courses] bunny webhook failed", e);
    // 5xx → Bunny retries later (30s, 2m, 10m, …).
    return NextResponse.json({ error: "internal" }, { status: 500 });
  }
}
