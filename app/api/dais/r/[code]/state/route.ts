import { NextResponse, after } from "next/server";
import { db } from "@/lib/db";
import { route } from "@/lib/live-command/http";
import { canSee, type ChatMsg } from "@/lib/dais/chat";
import { sweepNowAndThen } from "@/lib/dais/drive-save";
import { assertMemberActive, loadRoom, roomVersion, tokenFrom, touchPresence, verifyToken, viewFor } from "@/lib/dais/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
type Ctx = { params: Promise<{ code: string }> };

/**
 * Poll: ?v=<client version>&c=<last chat id>. Returns the state only when it
 * changed, plus any new chat messages the caller may see. An unchanged poll
 * costs one small query (cached ~350 ms per instance).
 */
export const GET = route<Ctx>(async (request, ctx) => {
  const { code } = await ctx.params;
  const url = new URL(request.url);
  const since = Number(url.searchParams.get("v") ?? -1);
  const lastChat = Number(url.searchParams.get("c") ?? -1);
  const head = await roomVersion(code);
  const p = verifyToken(tokenFrom(request), head.id);
  void touchPresence(p.m);
  after(sweepNowAndThen);

  const needState = since !== head.version;
  const [room, rows] = await Promise.all([
    needState ? loadRoom(code) : null,
    lastChat >= 0
      ? db.daisMessage.findMany({ where: { roomId: head.id, id: { gt: lastChat } }, orderBy: { id: "asc" }, take: 300 })
      : null,
  ]);
  let msgs: ChatMsg[] | undefined;
  const out: Record<string, unknown> = { v: room?.version ?? head.version, now: Date.now() };
  if (room) {
    assertMemberActive(room.state, p);
    out.state = viewFor(room.state, p);
  }
  if (rows) {
    const key = p.k === "chair" ? `c:${p.c}` : p.k === "delegate" ? `s:${p.s}` : "";
    // group membership lives in the room state; load it only when a group message arrived
    const stateForGroups = room?.state ?? (key && rows.some((r) => r.thread.startsWith("g:")) ? (await loadRoom(code)).state : null);
    msgs = rows
      .filter((r) => (key ? canSee(stateForGroups, key, r.thread) : r.thread === "all"))
      .map((r) => ({ id: r.id, thread: r.thread, fromKey: r.fromKey, fromName: r.fromName, body: r.body, gif: r.gif, fileId: r.fileId, fileName: r.fileName, at: r.createdAt.getTime() }));
    out.msgs = msgs;
    out.c = rows.length ? rows[rows.length - 1].id : lastChat;
  }
  return NextResponse.json(out, { headers: { "Cache-Control": "no-store" } });
});
