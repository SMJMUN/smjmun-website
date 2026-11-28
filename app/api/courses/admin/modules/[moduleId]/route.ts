import { db } from "@/lib/db";
import { requireCourseAdmin } from "@/lib/courses/admin";
import { deleteModule } from "@/lib/courses/content";
import { parseBody, route } from "@/lib/courses/http";
import { moduleUpdateSchema } from "@/lib/courses/validations";

type Ctx = { params: Promise<{ moduleId: string }> };

export const PATCH = route<Ctx>(async (request, ctx) => {
  await requireCourseAdmin();
  const { moduleId } = await ctx.params;
  const { title } = await parseBody(request, moduleUpdateSchema);
  await db.courseModule.update({ where: { id: moduleId }, data: { title } });
  return { ok: true };
});

export const DELETE = route<Ctx>(async (_r, ctx) => {
  await requireCourseAdmin();
  const { moduleId } = await ctx.params;
  await deleteModule(moduleId);
  return { ok: true };
});
