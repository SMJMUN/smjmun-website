import { requireCourseAdmin } from "@/lib/courses/admin";
import { adminCourseDetail } from "@/lib/courses/admin-data";
import { deleteCourse, updateCourse } from "@/lib/courses/content";
import { notFound, parseBody, route } from "@/lib/courses/http";
import { courseUpdateSchema } from "@/lib/courses/validations";

type Ctx = { params: Promise<{ courseId: string }> };

export const GET = route<Ctx>(async (_r, ctx) => {
  await requireCourseAdmin();
  const { courseId } = await ctx.params;
  const detail = await adminCourseDetail(courseId);
  if (!detail) throw notFound("Course");
  return detail;
});

export const PATCH = route<Ctx>(async (request, ctx) => {
  const admin = await requireCourseAdmin();
  const { courseId } = await ctx.params;
  const input = await parseBody(request, courseUpdateSchema);
  await updateCourse(admin.email, courseId, input);
  return { ok: true };
});

export const DELETE = route<Ctx>(async (_r, ctx) => {
  const admin = await requireCourseAdmin();
  const { courseId } = await ctx.params;
  await deleteCourse(admin.email, courseId);
  return { ok: true };
});
