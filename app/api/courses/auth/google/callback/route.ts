import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { LEARNER_COOKIE, learnerCookieOptions, startLearnerSession } from "@/lib/courses/auth";
import { exchangeGoogleCode, GOOGLE_STATE_COOKIE, googleEnabled, learnerFromGoogle, safeCoursesNext } from "@/lib/courses/google";
import { clientIp, limit } from "@/lib/courses/rate-limit";

/** Google redirects back here with ?code&state. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const store = await cookies();
  const [savedState, savedNext] = (store.get(GOOGLE_STATE_COOKIE)?.value ?? "").split("|");
  const next = safeCoursesNext(savedNext);
  const fail = (reason: string) => {
    const res = NextResponse.redirect(new URL(`/courses/login?next=${encodeURIComponent(next)}&reason=${reason}`, url));
    res.cookies.delete({ name: GOOGLE_STATE_COOKIE, path: "/api/courses/auth/google" });
    return res;
  };

  if (!googleEnabled()) return fail("google-off");
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (url.searchParams.get("error")) return fail("google-cancelled");
  if (!code || !state || !savedState || state !== savedState) return fail("google-failed");

  try {
    limit(`google:${clientIp(request)}`, 30, 15 * 60_000);
    const profile = await exchangeGoogleCode(code);
    const learner = await learnerFromGoogle(profile);
    const { token, expiresAt } = await startLearnerSession(learner, {
      userAgent: request.headers.get("user-agent"),
      ip: clientIp(request),
    });
    const res = NextResponse.redirect(new URL(next, url));
    res.cookies.set(LEARNER_COOKIE, token, learnerCookieOptions(expiresAt));
    res.cookies.delete({ name: GOOGLE_STATE_COOKIE, path: "/api/courses/auth/google" });
    return res;
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === "LOCKED") return fail("locked");
    console.error("[courses] Google sign-in failed", e);
    return fail("google-failed");
  }
}
