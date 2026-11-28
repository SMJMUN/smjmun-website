import { requireCourseAdmin } from "@/lib/courses/admin";
import { runOrderAction } from "@/lib/courses/admin-actions";
import { parseBody, route } from "@/lib/courses/http";
import { orderActionSchema } from "@/lib/courses/validations";

type Ctx = { params: Promise<{ orderId: string }> };

export const POST = route<Ctx>(async (request, ctx) => {
  const admin = await requireCourseAdmin();
  const { orderId } = await ctx.params;
  return runOrderAction(admin.email, orderId, await parseBody(request, orderActionSchema));
});
