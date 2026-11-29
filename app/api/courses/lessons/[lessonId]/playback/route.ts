import { NextResponse } from "next/server";
import { resolveSession } from "@/lib/courses/auth";
import { badRequest, route } from "@/lib/courses/http";
import { issuePlayback } from "@/lib/courses/playback";
import { clientIp, limit } from "@/lib/courses/rate-limit";
import { playbackSchema } from "@/lib/courses/validations";

type Ctx = { params: Promise<{ lessonId: string }> };

export const POST = route<Ctx>(async (request, ctx) => {
  const { lessonId } = await ctx.params;
  const session = await resolveSession();
  limit(`playback:${session.state === "ok" ? session.learner.id : clientIp(request)}`, 30, 5 * 60_000);
  const text = await request.text();
  let body: unknown = {};
  if (text.trim()) {
    try {
      body = JSON.parse(text);
    } catch {
      throw badRequest("Invalid JSON body.");
    }
  }
  const grant = await issuePlayback(lessonId, session, playbackSchema.parse(body));
  return NextResponse.json(grant, { headers: { "Cache-Control": "no-store" } });
});
