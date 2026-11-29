import { requireLearner } from "@/lib/courses/auth";
import { parseBody, route } from "@/lib/courses/http";
import { createOrder } from "@/lib/courses/orders";
import { limit } from "@/lib/courses/rate-limit";
import { orderSchema } from "@/lib/courses/validations";

export const POST = route(async (request) => {
  const learner = await requireLearner();
  limit(`order:${learner.id}`, 10, 10 * 60_000);
  const { courseId, planId } = await parseBody(request, orderSchema);
  return createOrder(learner, courseId, planId);
});
