import { NextResponse } from "next/server";
import { LEARNER_COOKIE, learnerCookieOptions, verifyLearnerCode } from "@/lib/courses/auth";
import { isCourseAdminEmail } from "@/lib/courses/admin";
import { parseBody, route } from "@/lib/courses/http";
import { clientIp, limit } from "@/lib/courses/rate-limit";
import { verifySchema } from "@/lib/courses/validations";

export const POST = route(async (request) => {
  const ip = clientIp(request);
  limit(`verify:${ip}`, 30, 15 * 60_000);
  const { email, code } = await parseBody(request, verifySchema);
  const { learner, token, expiresAt, signedOutOthers } = await verifyLearnerCode(email, code, {
    userAgent: request.headers.get("user-agent"),
    ip,
  });
  const res = NextResponse.json({
    ok: true,
    learner: { email: learner.email, name: learner.name, hasProfile: !!(learner.name && learner.phone) },
    isAdmin: isCourseAdminEmail(learner.email),
    signedOutOthers,
  });
  res.cookies.set(LEARNER_COOKIE, token, learnerCookieOptions(expiresAt));
  return res;
});
