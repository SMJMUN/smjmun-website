import type { Enrollment, EnrollmentSource, Prisma } from "@prisma/client";
import { db } from "@/lib/db";

const IST_OFFSET_MS = 5.5 * 3600 * 1000;
type Tx = Prisma.TransactionClient;

/** 23:59:59.999 IST on the calendar day (in IST) that contains `d` (T12). */
export function endOfDayIST(d: Date): Date {
  const ist = new Date(d.getTime() + IST_OFFSET_MS);
  const end = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate(), 23, 59, 59, 999);
  return new Date(end - IST_OFFSET_MS);
}

export function isEnrollmentActive(e: Pick<Enrollment, "revokedAt" | "expiresAt"> | null | undefined, now = new Date()) {
  return !!e && !e.revokedAt && (e.expiresAt === null || e.expiresAt > now);
}

/**
 * New expiry after adding `durationDays` (null = lifetime).
 * T8: renewing before expiry stacks on the old expiry (no lost days).
 * T9: renewing after expiry starts from today.
 */
export function computeNewExpiry(existing: Pick<Enrollment, "revokedAt" | "expiresAt"> | null, durationDays: number | null, now = new Date()): Date | null {
  if (durationDays === null) return null;
  if (existing && !existing.revokedAt && existing.expiresAt === null) return null; // already lifetime
  const base = isEnrollmentActive(existing, now) && existing!.expiresAt ? existing!.expiresAt : now;
  return endOfDayIST(new Date(base.getTime() + durationDays * 86_400_000));
}

/** Grant or extend access by `durationDays` inside a transaction. */
export async function extendEnrollment(
  tx: Tx,
  input: { learnerId: string; courseId: string; durationDays: number | null; source: EnrollmentSource },
  now = new Date()
): Promise<Enrollment> {
  const existing = await tx.enrollment.findUnique({
    where: { learnerId_courseId: { learnerId: input.learnerId, courseId: input.courseId } },
  });
  const expiresAt = computeNewExpiry(existing, input.durationDays, now);
  if (!existing) {
    return tx.enrollment.create({
      data: { learnerId: input.learnerId, courseId: input.courseId, startsAt: now, expiresAt, source: input.source },
    });
  }
  return tx.enrollment.update({
    where: { id: existing.id },
    data: {
      expiresAt,
      // A purchase on top of an admin grant becomes a purchase.
      source: input.source === "PURCHASE" ? "PURCHASE" : existing.source,
      revokedAt: null,
      revokedReason: null,
      remindedAt: null,
      expiredNoticeAt: null,
    },
  });
}

/** Admin: set an explicit expiry (null = lifetime). */
export async function setEnrollmentExpiry(learnerId: string, courseId: string, expiresAt: Date | null) {
  const now = new Date();
  return db.enrollment.upsert({
    where: { learnerId_courseId: { learnerId, courseId } },
    create: { learnerId, courseId, startsAt: now, expiresAt, source: "ADMIN_GRANT" },
    update: { expiresAt, revokedAt: null, revokedReason: null, remindedAt: null, expiredNoticeAt: null },
  });
}

export async function revokeEnrollment(learnerId: string, courseId: string, reason: string) {
  return db.enrollment.updateMany({
    where: { learnerId, courseId, revokedAt: null },
    data: { revokedAt: new Date(), revokedReason: reason.slice(0, 200) },
  });
}

export type EnrollmentState =
  | { kind: "none" }
  | { kind: "active"; expiresAt: Date | null; source: EnrollmentSource }
  | { kind: "expired"; expiresAt: Date }
  | { kind: "revoked"; reason: string | null };

export function enrollmentState(e: Enrollment | null | undefined, now = new Date()): EnrollmentState {
  if (!e) return { kind: "none" };
  if (e.revokedAt) return { kind: "revoked", reason: e.revokedReason };
  if (e.expiresAt && e.expiresAt <= now) return { kind: "expired", expiresAt: e.expiresAt };
  return { kind: "active", expiresAt: e.expiresAt, source: e.source };
}
