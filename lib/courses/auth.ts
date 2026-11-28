import { createHash, randomBytes, randomInt, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";
import type { Learner } from "@prisma/client";
import { db } from "@/lib/db";
import { devCodeExposureEnabled } from "@/lib/live-command/auth";
import { CourseError, learnerUnauthorized } from "./http";
import { isCourseAdminEmail } from "./admin-emails";
import { sendDeviceLockedEmail, sendLoginCodeEmail, sendSignedInElsewhereEmail } from "./emails";

/**
 * Learner identity (plan §6.1). Same OTP pattern as Live Command, separate
 * tables and cookie. One account = one active session: a new sign-in
 * revokes every other session of that learner.
 */

export const LEARNER_COOKIE = "smj_learner";
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const LAST_SEEN_THROTTLE_MS = 5 * 60 * 1000;
const CODE_TTL_MS = 10 * 60 * 1000;
const MAX_CODE_ATTEMPTS = 5;
const MAX_CODES_PER_WINDOW = 5;
const CODE_WINDOW_MS = 15 * 60 * 1000;
/** More than this many "signed in elsewhere" kicks in 24h locks the account. */
const DEVICE_SWITCH_CAP = 4;
const LOCK_MS = 24 * 60 * 60 * 1000;

export const normalizeEmail = (email: string) => email.trim().toLowerCase();
export const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

function safeEqualHex(a: string, b: string) {
  try {
    return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
  } catch {
    return false;
  }
}

export type KickReason = "SIGNED_IN_ELSEWHERE" | "LOGOUT" | "ADMIN" | "EXPIRED" | "LOCKED";

// ─── Login codes ───────────────────────────────────────────────────

export async function requestLearnerCode(rawEmail: string): Promise<{ devCode?: string }> {
  const email = normalizeEmail(rawEmail);
  const recent = await db.learnerLoginCode.count({
    where: { email, createdAt: { gt: new Date(Date.now() - CODE_WINDOW_MS) } },
  });
  if (recent >= MAX_CODES_PER_WINDOW) {
    throw new CourseError(429, "Too many sign-in codes requested. Please wait 15 minutes and try again.", "RATE_LIMITED");
  }
  const code = randomInt(100000, 1000000).toString();
  await db.$transaction([
    db.learnerLoginCode.updateMany({ where: { email, consumed: false }, data: { consumed: true } }),
    db.learnerLoginCode.create({
      data: { email, codeHash: sha256(code), expiresAt: new Date(Date.now() + CODE_TTL_MS) },
    }),
  ]);
  const sent = await sendLoginCodeEmail(email, code);
  if (!sent && !devCodeExposureEnabled()) {
    throw new CourseError(502, "We could not send the sign-in email. Please try again.");
  }
  return { devCode: devCodeExposureEnabled() ? code : undefined };
}

export async function verifyLearnerCode(
  rawEmail: string,
  code: string,
  meta: { userAgent?: string | null; ip?: string | null }
): Promise<{ learner: Learner; token: string; expiresAt: Date; signedOutOthers: number }> {
  const email = normalizeEmail(rawEmail);
  const invalid = new CourseError(400, "Invalid or expired code.", "INVALID_CODE");
  const record = await db.learnerLoginCode.findFirst({
    where: { email, consumed: false },
    orderBy: { createdAt: "desc" },
  });
  if (!record || record.expiresAt < new Date()) throw invalid;
  if (record.attempts >= MAX_CODE_ATTEMPTS) {
    throw new CourseError(429, "Too many attempts. Request a new code.", "MAX_ATTEMPTS");
  }
  if (!safeEqualHex(sha256(code.trim()), record.codeHash)) {
    await db.learnerLoginCode.update({ where: { id: record.id }, data: { attempts: { increment: 1 } } });
    throw invalid;
  }
  const consumed = await db.learnerLoginCode.updateMany({
    where: { id: record.id, consumed: false },
    data: { consumed: true },
  });
  if (consumed.count !== 1) throw invalid;

  const learner = await db.learner.upsert({
    where: { email },
    update: {},
    create: { email },
  });
  return startLearnerSession(learner, meta);
}

/**
 * Open a session for a learner who has proved who they are (OTP or Google).
 * Enforces the account lock (S2) and one-device-at-a-time.
 */
export async function startLearnerSession(
  learner: Learner,
  meta: { userAgent?: string | null; ip?: string | null }
): Promise<{ learner: Learner; token: string; expiresAt: Date; signedOutOthers: number }> {
  const email = learner.email;
  const now = new Date();
  if (learner.lockedUntil && learner.lockedUntil > now) throw lockedError(learner.lockedUntil);

  const [activeOthers, recentKicks] = await Promise.all([
    db.learnerSession.count({ where: { learnerId: learner.id, revokedAt: null, expiresAt: { gt: now } } }),
    db.learnerSession.count({
      where: {
        learnerId: learner.id,
        revokedReason: "SIGNED_IN_ELSEWHERE",
        revokedAt: { gt: new Date(now.getTime() - 24 * 3600 * 1000) },
      },
    }),
  ]);

  // S2: two people sharing one account keep kicking each other out.
  if (activeOthers > 0 && recentKicks >= DEVICE_SWITCH_CAP && !isCourseAdminEmail(email)) {
    const until = new Date(now.getTime() + LOCK_MS);
    await db.$transaction([
      db.learner.update({ where: { id: learner.id }, data: { lockedUntil: until } }),
      db.learnerSession.updateMany({
        where: { learnerId: learner.id, revokedAt: null },
        data: { revokedAt: now, revokedReason: "LOCKED" },
      }),
      db.courseAuditLog.create({
        data: { actorEmail: "system", action: "LEARNER_LOCK", entityType: "Learner", entityId: learner.id, meta: { recentKicks } },
      }),
    ]);
    sendDeviceLockedEmail(email, until).catch(() => undefined);
    throw lockedError(until);
  }

  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
  const [, revoked] = await db.$transaction([
    db.learnerSession.create({
      data: {
        learnerId: learner.id,
        tokenHash: sha256(token),
        expiresAt,
        userAgent: meta.userAgent?.slice(0, 300) ?? null,
        ipHash: meta.ip ? sha256(`ip:${meta.ip}`).slice(0, 32) : null,
      },
    }),
    db.learnerSession.updateMany({
      where: { learnerId: learner.id, revokedAt: null, tokenHash: { not: sha256(token) } },
      data: { revokedAt: now, revokedReason: "SIGNED_IN_ELSEWHERE" },
    }),
    db.learner.update({ where: { id: learner.id }, data: { lastLoginAt: now } }),
  ]);

  if (revoked.count > 0 && activeOthers > 0) {
    sendSignedInElsewhereEmail(email, meta.userAgent ?? null).catch(() => undefined);
  }
  // Opportunistic clean-up.
  db.learnerLoginCode
    .deleteMany({ where: { email, OR: [{ consumed: true }, { expiresAt: { lt: now } }] } })
    .catch(() => undefined);
  db.learnerSession
    .deleteMany({ where: { learnerId: learner.id, expiresAt: { lt: new Date(now.getTime() - 30 * 86400_000) } } })
    .catch(() => undefined);

  return { learner, token, expiresAt, signedOutOthers: revoked.count };
}

function lockedError(until: Date) {
  return new CourseError(
    423,
    `This account is temporarily locked because it was signed in on too many devices. Try again after ${until.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })} IST or contact support.`,
    "LOCKED"
  );
}

export function learnerCookieOptions(expiresAt: Date) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  };
}

// ─── Session resolution ────────────────────────────────────────────

export type SessionState =
  | { state: "ok"; learner: Learner; sessionId: string; activeTabId: string | null; activeTabAt: Date | null }
  | { state: "none" }
  | { state: "revoked"; reason: KickReason };

type Row = Learner & {
  sessionId: string;
  sExpiresAt: Date;
  sLastSeenAt: Date;
  sRevokedAt: Date | null;
  sRevokedReason: string | null;
  sActiveTabId: string | null;
  sActiveTabAt: Date | null;
};

async function tokenHashFromCookie(): Promise<string | null> {
  const store = await cookies();
  const token = store.get(LEARNER_COOKIE)?.value;
  if (!token || token.length > 200) return null;
  return sha256(token);
}

/** Resolve the current learner session in ONE round trip. */
export async function resolveSession(): Promise<SessionState> {
  const hash = await tokenHashFromCookie();
  if (!hash) return { state: "none" };
  const rows = await db.$queryRaw<Row[]>`
    SELECT l.*, s.id AS "sessionId", s."expiresAt" AS "sExpiresAt", s."lastSeenAt" AS "sLastSeenAt",
           s."revokedAt" AS "sRevokedAt", s."revokedReason" AS "sRevokedReason",
           s."activeTabId" AS "sActiveTabId", s."activeTabAt" AS "sActiveTabAt"
      FROM "LearnerSession" s JOIN "Learner" l ON l.id = s."learnerId"
     WHERE s."tokenHash" = ${hash} LIMIT 1`;
  const row = rows[0];
  if (!row) return { state: "none" };
  const now = new Date();
  if (row.sRevokedAt) return { state: "revoked", reason: (row.sRevokedReason as KickReason) ?? "ADMIN" };
  if (row.sExpiresAt < now) return { state: "revoked", reason: "EXPIRED" };
  if (row.lockedUntil && row.lockedUntil > now) return { state: "revoked", reason: "LOCKED" };

  // Sliding expiry, throttled + fire-and-forget.
  if (now.getTime() - row.sLastSeenAt.getTime() > LAST_SEEN_THROTTLE_MS) {
    db.learnerSession
      .updateMany({
        where: { id: row.sessionId, revokedAt: null },
        data: { lastSeenAt: now, expiresAt: new Date(now.getTime() + SESSION_TTL_MS) },
      })
      .catch(() => undefined);
  }
  const learner: Learner = {
    id: row.id,
    email: row.email,
    name: row.name,
    phone: row.phone,
    avatarUrl: row.avatarUrl,
    googleSub: row.googleSub,
    lockedUntil: row.lockedUntil,
    lastLoginAt: row.lastLoginAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
  return { state: "ok", learner, sessionId: row.sessionId, activeTabId: row.sActiveTabId, activeTabAt: row.sActiveTabAt };
}

/** The signed-in learner, or null. Safe in Server Components. */
export async function getLearner(): Promise<Learner | null> {
  const s = await resolveSession();
  return s.state === "ok" ? s.learner : null;
}

export async function requireLearnerSession() {
  const s = await resolveSession();
  if (s.state === "ok") return s;
  if (s.state === "revoked" && s.reason === "SIGNED_IN_ELSEWHERE") {
    throw new CourseError(401, "Your account was signed in on another device.", "SIGNED_IN_ELSEWHERE");
  }
  if (s.state === "revoked" && s.reason === "LOCKED") {
    throw new CourseError(423, "This account is temporarily locked. Contact support.", "LOCKED");
  }
  throw learnerUnauthorized();
}

export async function requireLearner(): Promise<Learner> {
  return (await requireLearnerSession()).learner;
}

export async function logoutCurrentSession() {
  const store = await cookies();
  const token = store.get(LEARNER_COOKIE)?.value;
  if (token) {
    await db.learnerSession.updateMany({
      where: { tokenHash: sha256(token), revokedAt: null },
      data: { revokedAt: new Date(), revokedReason: "LOGOUT" },
    });
  }
  store.delete(LEARNER_COOKIE);
}

/** Admin action: sign a learner out everywhere (S3). */
export async function revokeAllSessions(learnerId: string, reason: KickReason = "ADMIN") {
  return db.learnerSession.updateMany({
    where: { learnerId, revokedAt: null },
    data: { revokedAt: new Date(), revokedReason: reason },
  });
}
