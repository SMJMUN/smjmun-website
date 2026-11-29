import { requireCourseAdmin } from "@/lib/courses/admin";
import { runEnrollmentAction } from "@/lib/courses/admin-actions";
import { adminLearners } from "@/lib/courses/admin-data";
import { badRequest, parseBody, route } from "@/lib/courses/http";
import { enrollmentActionSchema } from "@/lib/courses/validations";

export const GET = route(async (request) => {
  await requireCourseAdmin();
  const url = new URL(request.url);
  const courseId = url.searchParams.get("courseId");
  if (!courseId) throw badRequest("courseId is required.");
  const q = url.searchParams.get("q")?.trim().slice(0, 100) || null;
  return adminLearners(courseId, q);
});

export const POST = route(async (request) => {
  const admin = await requireCourseAdmin();
  return runEnrollmentAction(admin.email, await parseBody(request, enrollmentActionSchema));
});
