import { requireCourseAdmin } from "@/lib/courses/admin";
import { badRequest, CourseError, route } from "@/lib/courses/http";
import { THUMBNAIL_MAX_BYTES, setCustomThumbnail } from "@/lib/courses/videos";
import { BunnyError } from "@/lib/courses/bunny";

type Ctx = { params: Promise<{ videoId: string }> };

/** Custom thumbnail: raw image bytes in the body, Content-Type image/jpeg|png|webp. */
export const POST = route<Ctx>(async (request, ctx) => {
  const admin = await requireCourseAdmin();
  const { videoId } = await ctx.params;
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > THUMBNAIL_MAX_BYTES) throw badRequest("The image is larger than 4 MB. Export a smaller JPG (1280×720 is ideal).");
  const contentType = (request.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  const image = await request.arrayBuffer();
  try {
    const v = await setCustomThumbnail(admin.email, videoId, image, contentType);
    return { ok: true, thumbnailUrl: v.thumbnailUrl };
  } catch (e) {
    if (e instanceof BunnyError) {
      console.error("[courses] set thumbnail failed", e);
      throw new CourseError(502, "Bunny didn't accept the thumbnail. Try a JPG around 1280×720.", "PROVIDER");
    }
    throw e;
  }
});
