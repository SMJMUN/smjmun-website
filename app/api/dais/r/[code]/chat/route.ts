import { after } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { driveEnabled } from "@/lib/dais/drive";
import { savePapers } from "@/lib/dais/drive-save";
import { badRequest, forbidden, parseBody, route } from "@/lib/live-command/http";
import { canPost } from "@/lib/dais/chat";
import { assertMemberActive, loadRoom, tokenFrom, verifyToken } from "@/lib/dais/server";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ code: string }> };

const schema = z.object({
  thread: z.string().regex(/^(all|org|dais:[\w-]{1,40}|dm:[cs]:[\w-]{1,40}\|[cs]:[\w-]{1,40}|g:[\w-]{1,40})$/),
  body: z.string().max(2000).default(""),
  gif: z.string().url().max(500).regex(/^https:\/\/media\d*\.giphy\.com\//).optional(),
  fileId: z.string().max(40).optional(),
  fileName: z.string().max(150).optional(),
});

/** Send a chat message (received by others through the state poll). */
export const POST = route<Ctx>(async (request, ctx) => {
  const { code } = await ctx.params;
  const body = await parseBody(request, schema);
  const room = await loadRoom(code);
  const p = verifyToken(tokenFrom(request), room.id);
  assertMemberActive(room.state, p);
  if (p.k === "advisor") throw forbidden("Faculty advisors have a view-only seat.");
  const s = room.state;
  if (p.k === "delegate" && s.members[p.m]?.status !== "in") throw forbidden("Wait for the chair to let you in.");
  const key = p.k === "chair" ? `c:${p.c}` : `s:${p.s}`;
  const why = canPost(s, key, body.thread);
  if (why) throw forbidden(why);
  const text = body.body.trim();
  if (!text && !body.gif && !body.fileId) throw badRequest("Type a message.");
  const fromName =
    p.k === "chair"
      ? p.o === 1 && !s.chairs.some((c) => c.id === p.c)
        ? "Organizer"
        : `${s.chairs.find((c) => c.id === p.c)?.name ?? "The"} · Chair`
      : s.seats.find((x) => x.id === p.s)?.name ?? "Delegate";
  const msg = await db.daisMessage.create({
    data: { roomId: room.id, thread: body.thread, fromKey: key, fromName, body: text, gif: body.gif ?? null, fileId: body.fileId ?? null, fileName: body.fileName ?? null },
  });
  // A file was sent: file it in Drive (Day N / Chat files) once the reply has gone out.
  if (msg.fileId && driveEnabled()) {
    after(async () => {
      try { await savePapers(await loadRoom(code)); } catch (e) { console.error("drive chat files:", (e as Error).message); }
    });
  }
  return { id: msg.id };
});
