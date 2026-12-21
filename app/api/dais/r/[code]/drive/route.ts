import { badRequest, route } from "@/lib/live-command/http";
import { chairRoom } from "@/lib/dais/chair-auth";
import { driveEnabled } from "@/lib/dais/drive";
import { savePapers } from "@/lib/dais/drive-save";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
type Ctx = { params: Promise<{ code: string }> };

/** Save the room's papers (drafts, finals, links) and chat files to Drive, under Day N / Papers and Day N / Chat files. */
export const POST = route<Ctx>(async (request, ctx) => {
  const room = await chairRoom(request, (await ctx.params).code);
  if (!driveEnabled()) throw badRequest("Google Drive is not connected yet. Ask the site admin to set it up.");
  return savePapers(room);
});
