import { requireCourseAdmin } from "@/lib/courses/admin";
import { adminCourseList } from "@/lib/courses/admin-data";
import { createCourse } from "@/lib/courses/content";
import { parseBody, route } from "@/lib/courses/http";
import { courseCreateSchema } from "@/lib/courses/validations";

export const GET = route(async () => {
  await requireCourseAdmin();
  return { courses: await adminCourseList() };
});

export const POST = route(async (request) => {
  const admin = await requireCourseAdmin();
  const input = await parseBody(request, courseCreateSchema);
  const course = await createCourse(admin.email, input);
  return { ok: true, course: { id: course.id, slug: course.slug } };
});
