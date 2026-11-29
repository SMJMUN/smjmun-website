import { requireCourseAdmin } from "@/lib/courses/admin";
import { COVER_MAX_BYTES, removeCourseCover, setCourseCover } from "@/lib/courses/content";
import { badRequest, route } from "@/lib/courses/http";

type Ctx = { params: Promise<{ courseId: string }> };

/** Upload a course cover: raw image bytes, Content-Type image/jpeg|png|webp. */
export const POST = route<Ctx>(async (request, ctx) => {
  const admin = await requireCourseAdmin();
  const { courseId } = await ctx.params;
  if (Number(request.headers.get("content-length") ?? 0) > COVER_MAX_BYTES) {
    throw badRequest("The image is larger than 3 MB. Export a smaller JPG (1600×900 is ideal).");
  }
  const contentType = (request.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  const url = await setCourseCover(admin.email, courseId, await request.arrayBuffer(), contentType);
  return { ok: true, coverImageUrl: url };
});

export const DELETE = route<Ctx>(async (_r, ctx) => {
  const admin = await requireCourseAdmin();
  const { courseId } = await ctx.params;
  await removeCourseCover(admin.email, courseId);
  return { ok: true };
});
