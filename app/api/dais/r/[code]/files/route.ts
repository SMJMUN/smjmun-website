import { db } from "@/lib/db";
import { badRequest, forbidden, route } from "@/lib/live-command/http";
import { safeFileName } from "@/lib/live-command/documents";
import { assertMemberActive, loadRoom, tokenFrom, verifyToken } from "@/lib/dais/server";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ code: string }> };

const MAX = 4 * 1024 * 1024; // Vercel request body limit is 4.5 MB

const TYPES: Record<string, { mime: string; magic: number[][] }> = {
  pdf: { mime: "application/pdf", magic: [[0x25, 0x50, 0x44, 0x46]] },
  png: { mime: "image/png", magic: [[0x89, 0x50, 0x4e, 0x47]] },
  jpg: { mime: "image/jpeg", magic: [[0xff, 0xd8, 0xff]] },
  jpeg: { mime: "image/jpeg", magic: [[0xff, 0xd8, 0xff]] },
  gif: { mime: "image/gif", magic: [[0x47, 0x49, 0x46]] },
  webp: { mime: "image/webp", magic: [[0x52, 0x49, 0x46, 0x46]] },
};

/** Upload a PDF (documents) or image (chat). */
export const POST = route<Ctx>(async (request, ctx) => {
  const { code } = await ctx.params;
  const room = await loadRoom(code);
  const p = verifyToken(tokenFrom(request), room.id);
  assertMemberActive(room.state, p);
  if (p.k === "advisor") throw forbidden("Faculty advisors have a view-only seat.");
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw badRequest("Upload the file as multipart form data (max 4 MB).");
  }
  const file = form.get("file");
  if (!(file instanceof File)) throw badRequest("Choose a file.");
  if (file.size > MAX) throw badRequest("Files must be 4 MB or smaller.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  const t = TYPES[ext];
  if (!t) throw badRequest("Upload a PDF or an image (PNG, JPG, GIF, WebP).");
  if (!t.magic.some((sig) => sig.every((b, i) => bytes[i] === b))) throw badRequest(`The file content does not match its .${ext} extension.`);
  const name = safeFileName(file.name);
  const row = await db.daisFile.create({ data: { roomId: room.id, name, mime: t.mime, size: bytes.length, bytes }, select: { id: true } });
  return { id: row.id, name, size: bytes.length, mime: t.mime };
});
