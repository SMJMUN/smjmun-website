import { db } from "@/lib/db";

type Ctx = { params: Promise<{ courseId: string }> };

/**
 * Public course cover image. URLs carry ?v=<version>, so the response can be
 * cached for a long time; uploading a new cover changes the URL.
 */
export async function GET(_request: Request, ctx: Ctx) {
  const { courseId } = await ctx.params;
  const img = await db.courseCoverImage.findUnique({ where: { courseId } });
  if (!img) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(img.bytes), {
    headers: {
      "content-type": img.contentType,
      "cache-control": "public, max-age=31536000, immutable",
      "x-content-type-options": "nosniff",
    },
  });
}
