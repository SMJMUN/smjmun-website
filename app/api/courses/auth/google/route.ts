import { NextResponse } from "next/server";
import { GOOGLE_STATE_COOKIE, googleAuthUrl, googleEnabled, newGoogleState, safeCoursesNext } from "@/lib/courses/google";

/** Start "Continue with Google": remember state + where to go next, then redirect. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const next = safeCoursesNext(url.searchParams.get("next"));
  if (!googleEnabled()) {
    return NextResponse.redirect(new URL(`/courses/login?next=${encodeURIComponent(next)}&reason=google-off`, url));
  }
  const state = newGoogleState();
  const res = NextResponse.redirect(googleAuthUrl(state));
  res.cookies.set(GOOGLE_STATE_COOKIE, `${state}|${next}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/api/courses/auth/google",
    maxAge: 10 * 60,
  });
  return res;
}
