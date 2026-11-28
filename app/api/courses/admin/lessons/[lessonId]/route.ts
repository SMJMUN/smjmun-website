import { requireCourseAdmin } from "@/lib/courses/admin";
import { deleteLesson, updateLesson } from "@/lib/courses/content";
import { parseBody, route } from "@/lib/courses/http";
import { lessonUpdateSchema } from "@/lib/courses/validations";

type Ctx = { params: Promise<{ lessonId: string }> };

export const PATCH = route<Ctx>(async (request, ctx) => {
  const admin = await requireCourseAdmin();
  const { lessonId } = await ctx.params;
  const input = await parseBody(request, lessonUpdateSchema);
  await updateLesson(admin.email, lessonId, input);
  return { ok: true };
});

export const DELETE = route<Ctx>(async (_r, ctx) => {
  const admin = await requireCourseAdmin();
  const { lessonId } = await ctx.params;
  await deleteLesson(admin.email, lessonId);
  return { ok: true };
});
