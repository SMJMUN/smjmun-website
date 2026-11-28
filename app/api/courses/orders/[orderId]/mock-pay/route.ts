import { db } from "@/lib/db";
import { requireLearner } from "@/lib/courses/auth";
import { badRequest, forbidden, notFound, parseBody, route } from "@/lib/courses/http";
import { mockPaySchema } from "@/lib/courses/validations";

type Ctx = { params: Promise<{ orderId: string }> };

/** Development-only stand-in for the HDFC payment page. */
export const POST = route<Ctx>(async (request, ctx) => {
  if (process.env.NODE_ENV === "production") throw notFound("Page");
  const { orderId } = await ctx.params;
  const learner = await requireLearner();
  const order = await db.courseOrder.findUnique({ where: { id: orderId } });
  if (!order) throw notFound("Order");
  if (order.learnerId !== learner.id) throw forbidden();
  if (!order.paymentUrl?.endsWith("/mock-pay")) throw badRequest("Not a mock order.");
  const { outcome } = await parseBody(request, mockPaySchema);
  const hdfcStatus = outcome === "success" ? "MOCK_CHARGED" : outcome === "failure" ? "MOCK_FAILED" : "MOCK_CHARGED_WRONG_AMOUNT";
  await db.courseOrder.update({ where: { id: orderId }, data: { hdfcStatus } });
  return { ok: true, redirect: `/courses/checkout/${orderId}` };
});
