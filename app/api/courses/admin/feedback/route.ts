import { requireCourseAdmin } from "@/lib/courses/admin";
import { adminFeedback } from "@/lib/courses/community";
import { route } from "@/lib/courses/http";

/** ?courseId=… for one course, or all courses without it. */
export const GET = route(async (request) => {
  await requireCourseAdmin();
  return adminFeedback(new URL(request.url).searchParams.get("courseId"));
});
