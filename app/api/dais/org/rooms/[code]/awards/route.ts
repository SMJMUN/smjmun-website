import { z } from "zod";
import { forbidden, parseBody, route } from "@/lib/live-command/http";
import { applyActions, canApproveAwards, loadRoom, requireOrganizer } from "@/lib/dais/server";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ code: string }> };

const schema = z.object({ status: z.enum(["approved", "returned"]), note: z.string().max(1000).optional() });

/** The organizer (founder) approves the chairs' winners, or returns them with a note. */
export const POST = route<Ctx>(async (request, ctx) => {
  const { code } = await ctx.params;
  const a = await requireOrganizer();
  const body = await parseBody(request, schema);
  const room = await loadRoom(code);
  if (!canApproveAwards(a, room)) throw forbidden("Only the conference organizer can approve awards.");
  const res = await applyActions(code, null, [{ type: "awards.review", status: body.status, note: body.note ?? "", by: a.user.name || a.user.email }], { system: true });
  if (res.error) return Response.json({ error: res.error.message, code: res.error.code }, { status: 422 });
  return { awards: res.state.awards };
});
