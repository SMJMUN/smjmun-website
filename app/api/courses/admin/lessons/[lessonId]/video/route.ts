import { requireCourseAdmin } from "@/lib/courses/admin";
import { parseBody, route } from "@/lib/courses/http";
import { uploadStartSchema } from "@/lib/courses/validations";
import { startUpload } from "@/lib/courses/videos";

type Ctx = { params: Promise<{ lessonId: string }> };

/** Creates the provider video and returns short-lived TUS credentials (U8). */
export const POST = route<Ctx>(async (request, ctx) => {
  const admin = await requireCourseAdmin();
  const { lessonId } = await ctx.params;
  const { replace } = await parseBody(request, uploadStartSchema);
  const { video, ticket } = await startUpload(admin.email, lessonId, replace);
  return {
    ok: true,
    videoId: video.id,
    provider: ticket.provider,
    providerVideoId: ticket.providerVideoId,
    libraryId: ticket.libraryId,
    tus: ticket.tus ?? null,
  };
});
