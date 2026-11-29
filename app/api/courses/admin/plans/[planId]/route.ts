import { requireCourseAdmin } from "@/lib/courses/admin";
import { deletePlan, updatePlan } from "@/lib/courses/content";
import { parseBody, route } from "@/lib/courses/http";
import { planUpdateSchema } from "@/lib/courses/validations";

type Ctx = { params: Promise<{ planId: string }> };

export const PATCH = route<Ctx>(async (request, ctx) => {
  const admin = await requireCourseAdmin();
  const { planId } = await ctx.params;
  await updatePlan(admin.email, planId, await parseBody(request, planUpdateSchema));
  return { ok: true };
});

export const DELETE = route<Ctx>(async (_r, ctx) => {
  const admin = await requireCourseAdmin();
  const { planId } = await ctx.params;
  await deletePlan(admin.email, planId);
  return { ok: true };
});
