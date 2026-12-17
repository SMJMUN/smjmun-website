import { NextResponse, after } from "next/server";
import { z } from "zod";
import { parseBody, route } from "@/lib/live-command/http";
import { applyActions, loadRoom, tokenFrom, viewFor } from "@/lib/dais/server";
import { driveEnabled } from "@/lib/dais/drive";
import { savePapers } from "@/lib/dais/drive-save";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ code: string }> };

const schema = z.object({
  actions: z.array(z.object({ type: z.string().max(40) }).passthrough()).min(1).max(50),
});

/**
 * Apply a batch of actions. The response carries the authoritative state so
 * the client can reconcile its optimistic copy. A rejected action returns
 * 422 with the message, plus the state as of the last accepted action.
 */
export const POST = route<Ctx>(async (request, ctx) => {
  const { code } = await ctx.params;
  const raw = await request.text();
  if (raw.length > 256_000) return NextResponse.json({ error: "Request too large." }, { status: 413 });
  const body = await parseBody(new Request(request.url, { method: "POST", body: raw }), schema);
  const res = await applyActions(code, tokenFrom(request), body.actions);
  // A paper was submitted: file it in Drive (Day N / Papers) once the reply has gone out.
  if (driveEnabled() && body.actions.some((a) => a.type === "doc.submit" || a.type === "doc.final")) {
    after(async () => {
      try { await savePapers(await loadRoom(code)); } catch (e) { console.error("drive papers:", (e as Error).message); }
    });
  }
  const payload = {
    v: res.version,
    now: res.now,
    state: res.payload ? viewFor(res.state, res.payload) : res.state,
    error: res.error?.message,
    code: res.error?.code,
  };
  return NextResponse.json(payload, { status: res.error ? 422 : 200, headers: { "Cache-Control": "no-store" } });
});
