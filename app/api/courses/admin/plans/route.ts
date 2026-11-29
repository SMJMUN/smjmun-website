import { requireCourseAdmin } from "@/lib/courses/admin";
import { createPlan } from "@/lib/courses/content";
import { parseBody, route } from "@/lib/courses/http";
import { planCreateSchema } from "@/lib/courses/validations";

export const POST = route(async (request) => {
  const admin = await requireCourseAdmin();
  const plan = await createPlan(admin.email, await parseBody(request, planCreateSchema));
  return { ok: true, plan: { id: plan.id } };
});
