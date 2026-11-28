import { db } from "@/lib/db";
import { notFound, route } from "@/lib/live-command/http";
import { contentDisposition } from "@/lib/live-command/documents";
import { roomVersion, tokenFrom, verifyToken } from "@/lib/dais/server";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ code: string; fileId: string }> };

/** Serve a room file inline (PDF viewer / chat image). Token may be in ?t= for iframes. */
export const GET = route<Ctx>(async (request, ctx) => {
  const { code, fileId } = await ctx.params;
  const head = await roomVersion(code);
  verifyToken(tokenFrom(request), head.id);
  const f = await db.daisFile.findFirst({ where: { id: fileId, roomId: head.id } });
  if (!f) throw notFound("File");
  const download = new URL(request.url).searchParams.get("download") === "1";
  return new Response(Buffer.from(f.bytes), {
    headers: {
      "Content-Type": f.mime,
      "Content-Length": String(f.size),
      "Content-Disposition": contentDisposition(f.name, !download),
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
