import { requireCourseAdmin } from "@/lib/courses/admin";
import { createModule } from "@/lib/courses/content";
import { parseBody, route } from "@/lib/courses/http";
import { moduleCreateSchema } from "@/lib/courses/validations";

export const POST = route(async (request) => {
  await requireCourseAdmin();
  const { courseId, title } = await parseBody(request, moduleCreateSchema);
  const m = await createModule(courseId, title);
  return { ok: true, module: { id: m.id } };
});
