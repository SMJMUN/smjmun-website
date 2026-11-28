import { NextResponse } from "next/server";
import { resolveSession } from "@/lib/courses/auth";
import { badRequest, route } from "@/lib/courses/http";
import { saveHeartbeat } from "@/lib/courses/progress";
import { clientIp, limit } from "@/lib/courses/rate-limit";
import { heartbeatSchema } from "@/lib/courses/validations";

/**
 * Accepts JSON from fetch() and from navigator.sendBeacon() (which sends a
 * text/plain Blob without an Origin check problem: route() only rejects a
 * mismatching Origin).
 */
export const POST = route(async (request) => {
  const session = await resolveSession();
  limit(`hb:${session.state === "ok" ? session.sessionId : clientIp(request)}`, 40, 5 * 60_000);
  let raw: unknown;
  try {
    raw = JSON.parse(await request.text());
  } catch {
    throw badRequest("Invalid JSON body.");
  }
  const input = heartbeatSchema.parse(raw);
  const result = await saveHeartbeat(session, input);
  return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
});
