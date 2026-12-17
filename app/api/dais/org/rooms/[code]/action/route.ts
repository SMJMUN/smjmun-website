import { z } from "zod";
import { forbidden, parseBody, route } from "@/lib/live-command/http";
import { applyActions, canSeeRoom, loadRoom, requireOrganizer } from "@/lib/dais/server";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ code: string }> };

const schema = z.union([
  z.object({ type: z.enum(["mic.request", "mic.off", "announce.clear"]) }),
  // the Secretariat General's decision on an impeachment the committee passed
  z.object({ type: z.literal("impeach.decide"), id: z.string().min(1).max(80), accept: z.boolean(), newName: z.string().max(60).optional(), note: z.string().max(500).optional() }),
]);

/**
 * The few things an organizer does to a room from the monitor without taking
 * the chair: ask the chairs to turn on the room mic, stop listening (turns the
 * mic off), clear an announcement banner, decide an impeachment.
 */
export const POST = route<Ctx>(async (request, ctx) => {
  const { code } = await ctx.params;
  const a = await requireOrganizer();
  const body = await parseBody(request, schema);
  const room = await loadRoom(code);
  if (!canSeeRoom(a, room)) throw forbidden("You don't oversee this committee.");
  const r = await applyActions(room.code, null, [{ ...body, by: a.user.name || (body.type === "impeach.decide" ? "Secretariat General" : "") }], { system: true });
  if (r.error) throw forbidden(r.error.message);
  return { ok: true, mic: r.state.mic };
});
