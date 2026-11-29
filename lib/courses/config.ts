/**
 * SMJMUN Courses configuration. All values are server-only (no NEXT_PUBLIC_).
 *
 * Offline development: set COURSE_VIDEO_PROVIDER=mock and/or
 * COURSE_PAYMENT_PROVIDER=mock. Mocks are refused when NODE_ENV=production.
 */

const isProd = () => process.env.NODE_ENV === "production";

export type VideoProviderName = "bunny" | "mock";
export type PaymentProviderName = "hdfc" | "mock";

export function videoProviderName(): VideoProviderName {
  const v = (process.env.COURSE_VIDEO_PROVIDER ?? "bunny").trim().toLowerCase();
  if (v === "mock") {
    if (isProd()) throw new Error("COURSE_VIDEO_PROVIDER=mock is not allowed in production.");
    return "mock";
  }
  return "bunny";
}

export function paymentProviderName(): PaymentProviderName {
  const v = (process.env.COURSE_PAYMENT_PROVIDER ?? "hdfc").trim().toLowerCase();
  if (v === "mock") {
    if (isProd()) throw new Error("COURSE_PAYMENT_PROVIDER=mock is not allowed in production.");
    return "mock";
  }
  return "hdfc";
}

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required environment variable: ${name}`);
  return v;
}

export const bunnyConfig = () => ({
  libraryId: required("BUNNY_STREAM_LIBRARY_ID"),
  apiKey: required("BUNNY_STREAM_API_KEY"),
  readOnlyKey: required("BUNNY_STREAM_READONLY_KEY"),
  tokenKey: required("BUNNY_STREAM_TOKEN_KEY"),
  cdnHostname: process.env.BUNNY_STREAM_CDN_HOSTNAME ?? "",
  /** Pull zone "URL Token Authentication Key". Optional: set it once CDN token auth is switched on. */
  cdnTokenKey: process.env.BUNNY_CDN_TOKEN_KEY ?? "",
});

/** Library id used to tag videos; "mock" when the mock provider is active. */
export function currentLibraryId(): string {
  return videoProviderName() === "mock" ? "mock" : bunnyConfig().libraryId;
}

export function appUrl(): string {
  return (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
}

export const SUPPORT_EMAIL = process.env.EMAIL_REPLY_TO || "info@smjmun.com";
