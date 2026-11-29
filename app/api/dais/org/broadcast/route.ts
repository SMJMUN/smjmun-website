import { z } from "zod";
import { db } from "@/lib/db";
import { badRequest, parseBody, route } from "@/lib/live-command/http";
import { uid } from "@/lib/dais/engine";
import { applyActions, canBroadcast, requireOrganizer, roomsWhere } from "@/lib/dais/server";

export const dynamic = "force-dynamic";

const schema = z.object({
  text: z.string().trim().min(1).max(500),
  /** room codes; omit to send to every room you can broadcast to that is in session */
  codes: z.array(z.string().max(12)).max(200).optional(),
  from: z.string().trim().max(80).optional(),
});

/**
 * Committee Head / organizer announcement: "Lunch in 10 minutes". Shows as a
 * banner on every chair and delegate screen in the chosen rooms, and is
 * posted to each room's "Everyone" chat so it stays on record.
 */
export const POST = route(async (request) => {
  const a = await requireOrganizer();
  const body = await parseBody(request, schema);
  const rows = await db.daisRoom.findMany({
    where: { AND: [roomsWhere(a), body.codes ? { code: { in: body.codes.map((c) => c.toUpperCase()) } } : { phase: { in: ["rollcall", "live"] } }] },
    select: { id: true, code: true, ownerEmail: true, conferenceId: true, lcCommitteeId: true },
  });
  const targets = rows.filter((r) => canBroadcast(a, r));
  if (!targets.length) throw badRequest(body.codes ? "You can't send announcements to those committees." : "No committee is in session right now.");
  const from = body.from || a.user.name || "Organizers";
  const id = uid("an");
  const results = await Promise.allSettled(
    targets.map(async (r) => {
      await applyActions(r.code, null, [{ type: "announce.set", id, text: body.text, from }], { system: true });
      await db.daisMessage.create({ data: { roomId: r.id, thread: "all", fromKey: "c:org", fromName: `📣 ${from}`, body: body.text } });
      return r.code;
    })
  );
  const sent = results.filter((x) => x.status === "fulfilled").map((x) => (x as PromiseFulfilledResult<string>).value);
  const failed = targets.map((t) => t.code).filter((c) => !sent.includes(c));
  return { sent, failed };
});
