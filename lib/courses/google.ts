import { randomBytes } from "crypto";
import type { Learner } from "@prisma/client";
import { db } from "@/lib/db";
import { normalizeEmail } from "./auth";
import { appUrl } from "./config";

/**
 * "Continue with Google" for learners (OAuth 2.0 authorization-code flow).
 * Turned on by GOOGLE_CLIENT_ID + GOOGLE_CLIENT_SECRET. The Google profile
 * photo is stored so comments can show the learner's face.
 *
 * Google Cloud console → OAuth client (Web application) → Authorized
 * redirect URI: {APP_URL}/api/courses/auth/google/callback
 */

export const GOOGLE_STATE_COOKIE = "smj_g_state";
const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";

export function googleEnabled() {
  return !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

export const googleRedirectUri = () => `${appUrl()}/api/courses/auth/google/callback`;

export function safeCoursesNext(next: string | null | undefined) {
  return next && next.startsWith("/courses") && !next.startsWith("//") && !next.includes("\\") ? next : "/courses/my";
}

export function newGoogleState() {
  return randomBytes(24).toString("base64url");
}

export function googleAuthUrl(state: string) {
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!,
    redirect_uri: googleRedirectUri(),
    response_type: "code",
    scope: "openid email profile",
    state,
    prompt: "select_account",
    access_type: "online",
  });
  return `${AUTH_URL}?${params}`;
}

type GoogleProfile = { sub: string; email: string; email_verified: boolean; name?: string; picture?: string };

export async function exchangeGoogleCode(code: string): Promise<GoogleProfile> {
  const tokenRes = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID!,
      client_secret: process.env.GOOGLE_CLIENT_SECRET!,
      redirect_uri: googleRedirectUri(),
      grant_type: "authorization_code",
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (!tokenRes.ok) throw new Error(`Google token exchange failed (${tokenRes.status})`);
  const { access_token } = (await tokenRes.json()) as { access_token?: string };
  if (!access_token) throw new Error("Google returned no access token");
  const infoRes = await fetch(USERINFO_URL, {
    headers: { authorization: `Bearer ${access_token}` },
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (!infoRes.ok) throw new Error(`Google userinfo failed (${infoRes.status})`);
  const p = (await infoRes.json()) as Partial<GoogleProfile>;
  if (!p.sub || !p.email) throw new Error("Google profile incomplete");
  return { sub: p.sub, email: p.email, email_verified: !!p.email_verified, name: p.name, picture: p.picture };
}

function safeAvatar(url: string | undefined) {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.hostname.endsWith(".googleusercontent.com") ? url.slice(0, 500) : null;
  } catch {
    return null;
  }
}

/** Find or create the learner for a verified Google account. */
export async function learnerFromGoogle(p: GoogleProfile): Promise<Learner> {
  if (!p.email_verified) throw new Error("Google email not verified");
  const email = normalizeEmail(p.email);
  const avatarUrl = safeAvatar(p.picture);
  const name = p.name?.trim().slice(0, 100) || null;
  const existing =
    (await db.learner.findUnique({ where: { googleSub: p.sub } })) ?? (await db.learner.findUnique({ where: { email } }));
  if (existing) {
    return db.learner.update({
      where: { id: existing.id },
      data: {
        googleSub: existing.googleSub ?? p.sub,
        ...(avatarUrl ? { avatarUrl } : {}),
        ...(!existing.name && name ? { name } : {}),
      },
    });
  }
  return db.learner.create({ data: { email, googleSub: p.sub, avatarUrl, name } });
}
