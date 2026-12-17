import { createHash, randomBytes, randomInt, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";
import type { LcUser } from "@prisma/client";
import { db } from "@/lib/db";
import { sendEmail } from "@/lib/email/send-email";
import { getBaseEmailWrapper } from "@/lib/email/templates/base-email-wrapper";
import { LcError, unauthorized } from "./http";

export const SESSION_COOKIE = "lc_session";
const SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000;
const CODE_TTL_MS = 10 * 60 * 1000;
const MAX_CODE_ATTEMPTS = 5;
const MAX_CODES_PER_WINDOW = 5;
const CODE_WINDOW_MS = 15 * 60 * 1000;

export const normalizeEmail = (email: string) => email.trim().toLowerCase();

const sha256 = (value: string) =>
  createHash("sha256").update(value).digest("hex");

function safeEqualHex(a: string, b: string) {
  try {
    return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
  } catch {
    return false;
  }
}

/** Platform administrators (provision Organizer accounts). */
export function adminEmails(): Set<string> {
  return new Set(
    (process.env.LIVE_COMMAND_ADMIN_EMAILS ?? "")
      .split(/[,;\s]+/)
      .map((e) => normalizeEmail(e))
      .filter(Boolean)
  );
}

export const isAdminEmail = (email: string) =>
  adminEmails().has(normalizeEmail(email));

/**
 * Development helper: when SESSION_AUTH_BYPASS is truthy AND we are not in
 * production, the sign-in code is returned in the API response so the flow
 * can be tested without a mailbox. It is never active in production.
 */
export function devCodeExposureEnabled(): boolean {
  if (process.env.NODE_ENV === "production") return false;
  if (process.env.VERCEL_ENV === "production") return false;
  const v = (process.env.SESSION_AUTH_BYPASS ?? "").trim().toLowerCase();
  return v === "true" || v === "1" || v === "yes";
}

/**
 * An email may sign in only if it has some role: platform admin, assigned
 * staff, or an eligible participant record.
 */
export async function emailHasAccess(email: string): Promise<boolean> {
  const e = normalizeEmail(email);
  if (isAdminEmail(e)) return true;
  const [staff, participant] = await Promise.all([
    db.lcStaffAssignment.count({ where: { email: e } }),
    db.lcParticipant.count({
      where: { email: e, eligibility: { not: "EXCLUDED" } },
    }),
  ]);
  return staff + participant > 0;
}

export type RequestCodeResult = { sent: boolean; devCode?: string };

export async function requestLoginCode(rawEmail: string): Promise<RequestCodeResult> {
  const email = normalizeEmail(rawEmail);

  // Generic response for unknown emails (prevents account enumeration).
  if (!(await emailHasAccess(email))) return { sent: false };

  const recent = await db.lcLoginCode.count({
    where: { email, createdAt: { gt: new Date(Date.now() - CODE_WINDOW_MS) } },
  });
  if (recent >= MAX_CODES_PER_WINDOW) {
    throw new LcError(
      429,
      "Too many sign-in codes requested. Please wait 15 minutes and try again.",
      "RATE_LIMITED"
    );
  }

  const code = randomInt(100000, 1000000).toString();
  await db.$transaction([
    db.lcLoginCode.updateMany({
      where: { email, consumed: false },
      data: { consumed: true },
    }),
    db.lcLoginCode.create({
      data: {
        email,
        codeHash: sha256(code),
        expiresAt: new Date(Date.now() + CODE_TTL_MS),
      },
    }),
  ]);

  const html = getBaseEmailWrapper(
    `<h2 style="margin-bottom:16px;color:#18171C;">Your SMJMUN Live Command sign-in code</h2>
     <p style="color:#333;margin-bottom:24px;">Use this code to sign in. It expires in 10 minutes.</p>
     <div style="font-size:32px;font-weight:700;letter-spacing:8px;color:#83090E;margin-bottom:24px;">${code}</div>
     <p style="color:#64748b;font-size:13px;">If you did not request this, you can ignore this email.</p>`,
    "Your SMJMUN Live Command sign-in code"
  );
  const result = await sendEmail({
    to: email,
    subject: "SMJMUN Live Command — sign-in code",
    html,
    type: "LIVE_COMMAND_LOGIN",
  });
  if (!result.success && !devCodeExposureEnabled()) {
    throw new LcError(502, "We could not send the sign-in email. Please try again.");
  }

  return { sent: true, devCode: devCodeExposureEnabled() ? code : undefined };
}

export async function verifyLoginCode(
  rawEmail: string,
  code: string,
  userAgent?: string | null
): Promise<{ user: LcUser; token: string; expiresAt: Date }> {
  const email = normalizeEmail(rawEmail);
  const record = await db.lcLoginCode.findFirst({
    where: { email, consumed: false },
    orderBy: { createdAt: "desc" },
  });
  const invalid = new LcError(400, "Invalid or expired code.", "INVALID_CODE");
  if (!record) throw invalid;
  if (record.expiresAt < new Date()) throw invalid;
  if (record.attempts >= MAX_CODE_ATTEMPTS) {
    throw new LcError(429, "Too many attempts. Request a new code.", "MAX_ATTEMPTS");
  }
  if (!safeEqualHex(sha256(code.trim()), record.codeHash)) {
    await db.lcLoginCode.update({
      where: { id: record.id },
      data: { attempts: { increment: 1 } },
    });
    throw invalid;
  }

  // Access might have been revoked between request and verify.
  if (!(await emailHasAccess(email))) throw invalid;

  // Atomically consume (guards against double submission).
  const consumed = await db.lcLoginCode.updateMany({
    where: { id: record.id, consumed: false },
    data: { consumed: true },
  });
  if (consumed.count !== 1) throw invalid;

  const user = await db.lcUser.upsert({
    where: { email },
    update: { lastLoginAt: new Date() },
    create: { email, lastLoginAt: new Date() },
  });

  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await db.lcAuthSession.create({
    data: {
      tokenHash: sha256(token),
      userId: user.id,
      expiresAt,
      userAgent: userAgent?.slice(0, 300) ?? null,
    },
  });
  // Opportunistic clean-up of expired sessions/codes for this user.
  await db.lcAuthSession.deleteMany({
    where: { userId: user.id, expiresAt: { lt: new Date() } },
  });
  await db.lcLoginCode.deleteMany({
    where: { email, OR: [{ consumed: true }, { expiresAt: { lt: new Date() } }] },
  });

  return { user, token, expiresAt };
}

export function sessionCookieOptions(expiresAt: Date) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  };
}

/** sha256 of the current request's session token, or null. */
export async function currentTokenHash(): Promise<string | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token || token.length > 200) return null;
  return sha256(token);
}

/** Look up the user for a session token hash in ONE round trip. */
export async function userForTokenHash(tokenHash: string): Promise<LcUser | null> {
  const rows = await db.$queryRaw<
    (LcUser & { sessionId: string; expiresAt: Date; lastSeenAt: Date })[]
  >`SELECT u.*, s.id AS "sessionId", s."expiresAt", s."lastSeenAt"
      FROM "LcAuthSession" s JOIN "LcUser" u ON u.id = s."userId"
     WHERE s."tokenHash" = ${tokenHash} LIMIT 1`;
  const row = rows[0];
  if (!row || row.expiresAt < new Date()) return null;
  // Throttled, fire-and-forget last-seen update (never blocks the request).
  if (Date.now() - row.lastSeenAt.getTime() > 5 * 60 * 1000) {
    db.lcAuthSession
      .update({ where: { id: row.sessionId }, data: { lastSeenAt: new Date() } })
      .catch(() => undefined);
  }
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    lastLoginAt: row.lastLoginAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** Returns the signed-in user, or null. Safe for Server Components. */
export async function getCurrentUser(): Promise<LcUser | null> {
  const hash = await currentTokenHash();
  return hash ? userForTokenHash(hash) : null;
}

export async function requireUser(): Promise<LcUser> {
  const user = await getCurrentUser();
  if (!user) throw unauthorized();
  return user;
}

export async function destroyCurrentSession() {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) {
    await db.lcAuthSession.deleteMany({ where: { tokenHash: sha256(token) } });
    const { invalidateAccessCache } = await import("./access");
    invalidateAccessCache(sha256(token));
  }
  store.delete(SESSION_COOKIE);
}
