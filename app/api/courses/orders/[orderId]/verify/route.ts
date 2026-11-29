import { db } from "@/lib/db";
import { requireLearner } from "@/lib/courses/auth";
import { route } from "@/lib/courses/http";
import { verifyOrder } from "@/lib/courses/orders";
import { limit } from "@/lib/courses/rate-limit";

type Ctx = { params: Promise<{ orderId: string }> };

export const POST = route<Ctx>(async (_request, ctx) => {
  const { orderId } = await ctx.params;
  const learner = await requireLearner();
  limit(`verify-order:${learner.id}`, 40, 5 * 60_000);
  const { outcome, order, enrollment } = await verifyOrder(orderId, learner.id);
  const course = await db.course.findUnique({ where: { id: order.courseId }, select: { slug: true, title: true } });
  return {
    outcome,
    order: {
      id: order.id,
      hdfcOrderId: order.hdfcOrderId,
      amountPaise: order.amountPaise,
      currency: order.currency,
      planName: order.planNameSnapshot,
      status: order.status,
      paymentUrl: order.status === "PENDING" || order.status === "CREATED" ? order.paymentUrl : null,
    },
    course,
    accessUntil: enrollment?.expiresAt?.toISOString() ?? null,
    lifetime: outcome === "paid" && enrollment?.expiresAt === null,
  };
});
