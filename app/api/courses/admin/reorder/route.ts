import { requireCourseAdmin } from "@/lib/courses/admin";
import { reorder } from "@/lib/courses/content";
import { parseBody, route } from "@/lib/courses/http";
import { reorderSchema } from "@/lib/courses/validations";

export const POST = route(async (request) => {
  await requireCourseAdmin();
  await reorder(await parseBody(request, reorderSchema));
  return { ok: true };
});
