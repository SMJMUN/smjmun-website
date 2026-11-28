import { requireCourseAdmin } from "@/lib/courses/admin";
import { parseBody, route } from "@/lib/courses/http";
import { videoStatusSchema } from "@/lib/courses/validations";
import { deleteVideoAsAdmin, reportClientStatus } from "@/lib/courses/videos";

type Ctx = { params: Promise<{ videoId: string }> };

/** Upload progress from the admin's browser (UPLOADING / PROCESSING). */
export const PATCH = route<Ctx>(async (request, ctx) => {
  await requireCourseAdmin();
  const { videoId } = await ctx.params;
  const { status } = await parseBody(request, videoStatusSchema);
  const v = await reportClientStatus(videoId, status);
  return { ok: true, status: v.status };
});

export const DELETE = route<Ctx>(async (_r, ctx) => {
  const admin = await requireCourseAdmin();
  const { videoId } = await ctx.params;
  await deleteVideoAsAdmin(admin.email, videoId);
  return { ok: true };
});
