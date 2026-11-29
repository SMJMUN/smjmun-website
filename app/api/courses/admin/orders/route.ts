import { requireCourseAdmin } from "@/lib/courses/admin";
import { adminOrders } from "@/lib/courses/admin-data";
import { badRequest, route } from "@/lib/courses/http";

export const GET = route(async (request) => {
  await requireCourseAdmin();
  const courseId = new URL(request.url).searchParams.get("courseId");
  if (!courseId) throw badRequest("courseId is required.");
  return { orders: await adminOrders(courseId) };
});
