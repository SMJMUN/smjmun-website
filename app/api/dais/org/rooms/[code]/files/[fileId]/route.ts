import { db } from "@/lib/db";
import { forbidden, notFound, route } from "@/lib/live-command/http";
import { contentDisposition } from "@/lib/live-command/documents";
import { canReadChats, canSeeRoom, loadRoom, requireOrganizer } from "@/lib/dais/server";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ code: string; fileId: string }> };

/** A room file for the monitor: papers for anyone overseeing the room, chat attachments for the Secretariat General only. */
export const GET = route<Ctx>(async (request, ctx) => {
  const { code, fileId } = await ctx.params;
  const a = await requireOrganizer();
  const room = await loadRoom(code);
  if (!canSeeRoom(a, room)) throw forbidden("You don't oversee this committee.");
  const isPaper = room.state.docs.some((d) => d.file?.id === fileId || d.final?.file?.id === fileId);
  if (!isPaper && !canReadChats(a, room)) throw forbidden("Only the Secretariat General can open chat attachments.");
  const f = await db.daisFile.findFirst({ where: { id: fileId, roomId: room.id } });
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
