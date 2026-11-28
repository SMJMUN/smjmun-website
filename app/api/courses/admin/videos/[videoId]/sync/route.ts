import { requireCourseAdmin } from "@/lib/courses/admin";
import { CourseError, route } from "@/lib/courses/http";
import { syncVideo } from "@/lib/courses/videos";

type Ctx = { params: Promise<{ videoId: string }> };

/** U2: pull the status from the provider (missed webhook / manual retry). */
export const POST = route<Ctx>(async (_r, ctx) => {
  await requireCourseAdmin();
  const { videoId } = await ctx.params;
  try {
    const v = await syncVideo(videoId);
    return { ok: true, status: v.status };
  } catch (e) {
    if (e instanceof CourseError) throw e;
    console.error("[courses] sync failed", e);
    throw new CourseError(502, "Couldn't reach the video service. Try again in a minute.", "PROVIDER");
  }
});
