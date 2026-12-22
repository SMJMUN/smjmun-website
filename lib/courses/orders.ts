import type { CourseOrder, Enrollment, Learner } from "@prisma/client";
import { db } from "@/lib/db";
import { generateHdfcOrderId } from "@/lib/payment/generate-order-id";
import { appUrl, paymentProviderName } from "./config";
import { extendEnrollment } from "./enrollment";
import { sendReceiptEmail } from "./emails";
import { badRequest, CourseError, forbidden, notFound } from "./http";

/** Plan §6.4. */

const REUSE_WINDOW_MS = 30 * 60 * 1000;
const PENDING_HDFC = new Set(["NEW", "PENDING", "PENDING_VBV", "STARTED", "AUTHORIZING", "NOT_FOUND"]);
const FAILED_HDFC = new Set([
  "AUTHORIZATION_FAILED",
  "AUTHENTICATION_FAILED",
  "JUSPAY_DECLINED",
  "CANCELLED",
  "AUTO_REFUNDED",
]);

interface GatewayStatus {
  status: string;
  orderId: string;
  amountPaise: number | null;
  paymentId: string | null;
}

// ─── Gateway (HDFC or dev mock) ────────────────────────────────────

async function gatewayCreate(order: CourseOrder, learner: Learner): Promise<string> {
  const returnUrl = `${appUrl()}/courses/checkout/${order.id}`;
  if (paymentProviderName() === "mock") return `/courses/checkout/${order.id}/mock-pay`;
  const [firstName, ...rest] = (learner.name ?? "Learner").trim().split(/\s+/);
  // Loaded on demand so an HDFC SDK problem can't take down pages like /courses/my.
  const { createHdfcOrder } = await import("@/lib/hdfc/create-order");
  const session = await createHdfcOrder({
    orderId: order.hdfcOrderId,
    amount: order.amountPaise / 100,
    returnUrl,
    customerEmail: learner.email,
    customerPhone: learner.phone ?? "",
    firstName: firstName || "Learner",
    lastName: rest.join(" ") || "-",
  });
  const url = session.payment_links?.web;
  if (!url) throw new Error("HDFC did not return a payment URL.");
  return url;
}

async function gatewayStatus(order: CourseOrder): Promise<GatewayStatus> {
  if (paymentProviderName() === "mock" || order.paymentUrl?.endsWith("/mock-pay")) {
    if (process.env.NODE_ENV === "production") throw new Error("Mock payments are disabled in production.");
    const s = order.hdfcStatus ?? "";
    const charged = s === "MOCK_CHARGED" || s === "MOCK_CHARGED_WRONG_AMOUNT";
    return {
      status: charged ? "CHARGED" : s === "MOCK_FAILED" ? "AUTHORIZATION_FAILED" : "PENDING",
      orderId: order.hdfcOrderId,
      amountPaise: s === "MOCK_CHARGED_WRONG_AMOUNT" ? order.amountPaise - 100 : order.amountPaise,
      paymentId: charged ? `mock_txn_${order.id.slice(-8)}` : null,
    };
  }
  try {
    const { checkHdfcOrderStatus } = await import("@/lib/hdfc/check-order-status");
    const r = await checkHdfcOrderStatus(order.hdfcOrderId);
    return {
      status: r.status,
      orderId: r.order_id,
      amountPaise: typeof r.amount === "number" ? Math.round(r.amount * 100) : null,
      paymentId: r.txn_id ?? r.id ?? null,
    };
  } catch (e) {
    // The user never reached the payment page, or HDFC is down: keep it pending.
    console.error("[courses] HDFC status check failed", order.hdfcOrderId, e);
    return { status: "NOT_FOUND", orderId: order.hdfcOrderId, amountPaise: null, paymentId: null };
  }
}

// ─── Create ────────────────────────────────────────────────────────

export async function createOrder(learner: Learner, courseId: string, planId: string) {
  const plan = await db.coursePlan.findUnique({ where: { id: planId }, include: { course: true } });
  if (!plan || plan.courseId !== courseId) throw notFound("Plan");
  if (plan.course.status !== "PUBLISHED") throw badRequest("This course is not open for purchase.");
  if (!plan.isActive) throw badRequest("This plan is no longer available. Please choose another.");
  if (!learner.name?.trim() || !learner.phone?.trim()) {
    throw new CourseError(400, "Please add your name and phone number before paying.", "PROFILE_REQUIRED");
  }

  // T1: double-click on Buy → reuse the open order.
  const open = await db.courseOrder.findFirst({
    where: {
      learnerId: learner.id,
      planId,
      status: { in: ["CREATED", "PENDING"] },
      createdAt: { gt: new Date(Date.now() - REUSE_WINDOW_MS) },
      paymentUrl: { not: null },
      flaggedReason: null,
    },
    orderBy: { createdAt: "desc" },
  });
  if (open?.paymentUrl && open.amountPaise === plan.pricePaise) {
    return { orderId: open.id, paymentUrl: open.paymentUrl, reused: true };
  }

  const order = await db.courseOrder.create({
    data: {
      learnerId: learner.id,
      courseId,
      planId,
      amountPaise: plan.pricePaise,
      currency: plan.currency,
      durationDaysSnapshot: plan.durationDays,
      planNameSnapshot: plan.name,
      hdfcOrderId: generateHdfcOrderId(),
    },
  });

  let paymentUrl: string;
  try {
    paymentUrl = await gatewayCreate(order, learner);
  } catch (e) {
    console.error("[courses] create payment failed", e);
    await db.courseOrder.update({ where: { id: order.id }, data: { status: "FAILED", hdfcStatus: "CREATE_FAILED" } });
    throw new CourseError(502, "We couldn't start the payment. Please try again in a minute.", "GATEWAY");
  }
  await db.courseOrder.update({ where: { id: order.id }, data: { paymentUrl, status: "PENDING" } });
  return { orderId: order.id, paymentUrl, reused: false };
}

// ─── Verify ────────────────────────────────────────────────────────

export type VerifyOutcome = "paid" | "pending" | "failed" | "flagged" | "refunded" | "abandoned";

export async function verifyOrder(orderId: string, learnerId: string | null): Promise<{ outcome: VerifyOutcome; order: CourseOrder; enrollment?: Enrollment | null }> {
  const order = await db.courseOrder.findUnique({ where: { id: orderId } });
  if (!order) throw notFound("Order");
  if (learnerId && order.learnerId !== learnerId) throw forbidden("This order belongs to another account.");

  if (order.status === "PAID") {
    const enrollment = await db.enrollment.findUnique({
      where: { learnerId_courseId: { learnerId: order.learnerId, courseId: order.courseId } },
    });
    return { outcome: "paid", order, enrollment };
  }
  if (order.status === "REFUNDED") return { outcome: "refunded", order };
  if (order.flaggedReason) return { outcome: "flagged", order };

  const g = await gatewayStatus(order);

  if (g.status === "CHARGED") {
    // T5: price only from the snapshot; any mismatch → flagged, no access.
    if (g.orderId !== order.hdfcOrderId || g.amountPaise === null || g.amountPaise !== order.amountPaise) {
      const flagged = await db.courseOrder.update({
        where: { id: order.id },
        data: {
          hdfcStatus: g.status,
          paymentId: g.paymentId,
          flaggedReason: `AMOUNT_MISMATCH: expected ${order.amountPaise} paise, gateway reported ${g.amountPaise ?? "unknown"}`,
        },
      });
      console.error("[courses] order flagged", order.id, flagged.flaggedReason);
      return { outcome: "flagged", order: flagged };
    }
    return markPaidAndEnroll(order.id, { paymentId: g.paymentId, hdfcStatus: g.status });
  }

  if (FAILED_HDFC.has(g.status)) {
    const failed = await db.courseOrder.update({ where: { id: order.id }, data: { status: "FAILED", hdfcStatus: g.status } });
    return { outcome: "failed", order: failed };
  }

  // Pending (or unknown status): keep checking; after 24 h → ABANDONED.
  const ageMs = Date.now() - order.createdAt.getTime();
  const abandoned = ageMs > 24 * 3600 * 1000;
  const updated = await db.courseOrder.update({
    where: { id: order.id },
    data: {
      hdfcStatus: PENDING_HDFC.has(g.status) ? g.status : g.status || "UNKNOWN",
      status: abandoned ? "ABANDONED" : order.status === "CREATED" ? "CREATED" : "PENDING",
    },
  });
  return { outcome: abandoned ? "abandoned" : "pending", order: updated };
}

/**
 * One transaction; the `status != PAID` gate makes it idempotent (T3: the
 * redirect and the cron can race — only one extends the access).
 */
export async function markPaidAndEnroll(orderId: string, info: { paymentId: string | null; hdfcStatus: string }) {
  const now = new Date();
  const result = await db.$transaction(async (tx) => {
    const gate = await tx.courseOrder.updateMany({
      where: { id: orderId, status: { not: "PAID" } },
      data: { status: "PAID", paidAt: now, paymentId: info.paymentId, hdfcStatus: info.hdfcStatus },
    });
    const order = await tx.courseOrder.findUniqueOrThrow({ where: { id: orderId } });
    if (gate.count === 0) {
      const enrollment = await tx.enrollment.findUnique({
        where: { learnerId_courseId: { learnerId: order.learnerId, courseId: order.courseId } },
      });
      return { order, enrollment, fresh: false };
    }
    // T4: a second payment in another tab still counts; flag it for a possible refund.
    const otherRecent = await tx.courseOrder.count({
      where: {
        id: { not: order.id },
        learnerId: order.learnerId,
        courseId: order.courseId,
        status: "PAID",
        paidAt: { gt: new Date(now.getTime() - 60 * 60 * 1000) },
      },
    });
    const finalOrder = otherRecent
      ? await tx.courseOrder.update({ where: { id: order.id }, data: { flaggedReason: "DUPLICATE: another payment for this course in the last hour" } })
      : order;
    const enrollment = await extendEnrollment(
      tx,
      { learnerId: order.learnerId, courseId: order.courseId, durationDays: order.durationDaysSnapshot, source: "PURCHASE" },
      now
    );
    return { order: finalOrder, enrollment, fresh: true };
  });

  if (result.fresh) {
    const [learner, course] = await Promise.all([
      db.learner.findUnique({ where: { id: result.order.learnerId } }),
      db.course.findUnique({ where: { id: result.order.courseId } }),
    ]);
    if (learner && course) {
      sendReceiptEmail({
        email: learner.email,
        name: learner.name,
        courseTitle: course.title,
        courseSlug: course.slug,
        planName: result.order.planNameSnapshot,
        amountPaise: result.order.amountPaise,
        currency: result.order.currency,
        hdfcOrderId: result.order.hdfcOrderId,
        expiresAt: result.enrollment?.expiresAt ?? null,
      }).catch((e) => console.error("[courses] receipt email failed", e));
    }
  }
  return { outcome: "paid" as const, order: result.order, enrollment: result.enrollment };
}

/** Reconcile this learner's open orders (Hobby cron runs only daily). */
export async function reconcileLearnerOrders(learnerId: string) {
  const open = await db.courseOrder.findMany({
    where: {
      learnerId,
      status: { in: ["CREATED", "PENDING"] },
      flaggedReason: null,
      paymentUrl: { not: null },
      createdAt: { gt: new Date(Date.now() - 48 * 3600 * 1000) },
    },
    take: 5,
  });
  const results = await Promise.allSettled(open.map((o) => verifyOrder(o.id, learnerId)));
  return results.filter((r) => r.status === "fulfilled" && r.value.outcome === "paid").length;
}
