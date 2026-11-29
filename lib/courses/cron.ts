import { db } from "@/lib/db";
import { sendAccessEndedEmail, sendExpiryReminderEmail } from "./emails";
import { verifyOrder } from "./orders";
import { cleanupVideos, syncStuckVideos } from "./videos";

/**
 * /api/cron/courses. Every task is idempotent and bounded, so running it
 * daily (Vercel Hobby) or every 15 minutes (Pro) are both fine.
 */
export async function runCoursesCron() {
  const out: Record<string, unknown> = {};
  const step = async (name: string, fn: () => Promise<unknown>) => {
    try {
      out[name] = await fn();
    } catch (e) {
      console.error(`[courses cron] ${name} failed`, e);
      out[name] = { error: e instanceof Error ? e.message : String(e) };
    }
  };
  await step("orders", reconcileOrders);
  await step("videosSynced", syncStuckVideos);
  await step("videosCleaned", cleanupVideos);
  await step("reminders", sendReminders);
  await step("pruned", prune);
  return out;
}

/** T2 / T13: reconcile CREATED/PENDING orders older than 15 minutes. */
async function reconcileOrders() {
  const orders = await db.courseOrder.findMany({
    where: {
      status: { in: ["CREATED", "PENDING"] },
      flaggedReason: null,
      createdAt: { lt: new Date(Date.now() - 15 * 60_000) },
    },
    orderBy: { createdAt: "asc" },
    take: 100,
  });
  const tally: Record<string, number> = {};
  for (const o of orders) {
    try {
      if (!o.paymentUrl && Date.now() - o.createdAt.getTime() > 24 * 3600_000) {
        await db.courseOrder.update({ where: { id: o.id }, data: { status: "ABANDONED" } });
        tally.abandoned = (tally.abandoned ?? 0) + 1;
        continue;
      }
      const r = await verifyOrder(o.id, null);
      tally[r.outcome] = (tally[r.outcome] ?? 0) + 1;
    } catch (e) {
      console.error("[courses cron] reconcile failed", o.id, e);
      tally.error = (tally.error ?? 0) + 1;
    }
  }
  return tally;
}

/** Expiry reminders: 3 days before, and once access has ended. */
async function sendReminders() {
  const now = new Date();
  const soon = new Date(now.getTime() + 3 * 86400_000);
  const [upcoming, ended] = await Promise.all([
    db.enrollment.findMany({
      where: { revokedAt: null, remindedAt: null, expiresAt: { gt: now, lte: soon } },
      include: { learner: true, course: true },
      take: 200,
    }),
    db.enrollment.findMany({
      where: { revokedAt: null, expiredNoticeAt: null, expiresAt: { lte: now, gt: new Date(now.getTime() - 3 * 86400_000) } },
      include: { learner: true, course: true },
      take: 200,
    }),
  ]);
  let sent = 0;
  for (const e of upcoming) {
    // Claim first so concurrent runs never double-send.
    const claim = await db.enrollment.updateMany({ where: { id: e.id, remindedAt: null }, data: { remindedAt: now } });
    if (claim.count === 1) {
      await sendExpiryReminderEmail({ email: e.learner.email, courseTitle: e.course.title, courseSlug: e.course.slug, expiresAt: e.expiresAt! });
      sent++;
    }
  }
  for (const e of ended) {
    const claim = await db.enrollment.updateMany({ where: { id: e.id, expiredNoticeAt: null }, data: { expiredNoticeAt: now, remindedAt: e.remindedAt ?? now } });
    if (claim.count === 1) {
      await sendAccessEndedEmail({ email: e.learner.email, courseTitle: e.course.title, courseSlug: e.course.slug });
      sent++;
    }
  }
  return { sent };
}

async function prune() {
  const now = Date.now();
  const [events, codes, sessions] = await Promise.all([
    db.bunnyWebhookEvent.deleteMany({ where: { receivedAt: { lt: new Date(now - 30 * 86400_000) } } }),
    db.learnerLoginCode.deleteMany({ where: { createdAt: { lt: new Date(now - 86400_000) } } }),
    db.learnerSession.deleteMany({ where: { expiresAt: { lt: new Date(now - 60 * 86400_000) } } }),
  ]);
  return { events: events.count, codes: codes.count, sessions: sessions.count };
}
