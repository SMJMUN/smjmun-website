import { z } from "zod";
import { db } from "@/lib/db";
import { forbidden, notFound, parseBody, route } from "@/lib/live-command/http";
import { conferenceRooms, createOrUpdateRooms } from "@/lib/dais/conference-rooms";
import { requireOrganizer } from "@/lib/dais/server";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ conferenceId: string }> };

async function gate(ctx: Ctx) {
  const { conferenceId } = await ctx.params;
  const a = await requireOrganizer();
  if (!a.isAdmin && !a.organizerOf.has(conferenceId)) throw forbidden("Only this conference's organizers can make its committee rooms.");
  const c = await db.lcConference.findUnique({ where: { id: conferenceId }, select: { id: true } });
  if (!c) throw notFound("Conference");
  return { conferenceId, a };
}

/** The Chamber rooms already made for this conference's committees. */
export const GET = route<Ctx>(async (_req, ctx) => {
  const { conferenceId } = await gate(ctx);
  return { rooms: await conferenceRooms(conferenceId) };
});

const schema = z.object({
  committeeIds: z.array(z.string().max(64)).max(100).optional(),
  /** create rooms for committees without one */
  create: z.boolean().default(true),
  /** refresh rooms that already exist from the latest allotment */
  update: z.boolean().default(true),
});

/** Create (and/or update) Chamber rooms from the conference's committees and allotment. */
export const POST = route<Ctx>(async (request, ctx) => {
  const { conferenceId, a } = await gate(ctx);
  const body = await parseBody(request, schema);
  const results = await createOrUpdateRooms({ conferenceId, committeeIds: body.committeeIds, owner: a.user.email, create: body.create, update: body.update });
  return { results };
});
