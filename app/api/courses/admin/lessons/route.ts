import { requireCourseAdmin } from "@/lib/courses/admin";
import { createLesson } from "@/lib/courses/content";
import { parseBody, route } from "@/lib/courses/http";
import { lessonCreateSchema } from "@/lib/courses/validations";

export const POST = route(async (request) => {
  await requireCourseAdmin();
  const { courseId, moduleId, title } = await parseBody(request, lessonCreateSchema);
  const l = await createLesson(courseId, moduleId, title);
  return { ok: true, lesson: { id: l.id } };
});
