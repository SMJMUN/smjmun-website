import { Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { invalidateAccessCache, requireOrganizer } from "@/lib/live-command/access";
import { logActivity } from "@/lib/live-command/activity";
import { importRegistrations, syncCommitteesFromSanity } from "@/lib/live-command/conferences";
import { getOrganizerDashboard } from "@/lib/live-command/dashboard";
import { badRequest, notFound, parseBody, route } from "@/lib/live-command/http";
import {
  addManualParticipant,
  addStaff,
  allocateToCommittee,
  assignPortfolio,
  autoAllocateByPreference,
  autoAssignPortfolios,
  bulkAddParticipants,
  deleteCommittee,
  removeStaff,
  resolveParticipantReview,
  saveCommittee,
} from "@/lib/live-command/organizer";

type Ctx = { params: Promise<{ conferenceId: string }> };

async function load(ctx: Ctx) {
  const { conferenceId } = await ctx.params;
  const access = await requireOrganizer(conferenceId);
  return { conferenceId, actor: access.user.email };
}

export const GET = route<Ctx>(async (_req, ctx) => {
  const { conferenceId } = await load(ctx);
  try {
    return await getOrganizerDashboard(conferenceId);
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2025") throw notFound("Conference");
    throw e;
  }
});

const id = z.string().min(1).max(64);
const str = (max: number) => z.string().trim().max(max);

const committeeFields = z.object({
  name: str(120).min(2, "Committee name is required"),
  abbreviation: str(20).nullish(),
  agenda: str(2000).nullish(),
  capacity: z.number().int().min(1).max(1000),
  portfolios: z.array(z.string().max(120)).max(400),
  uniquePortfolios: z.boolean(),
  vetoPortfolios: z.array(z.string().max(120)).max(50),
  defaultSpeakingTimeSec: z.number().int().min(10).max(1800),
  substantiveAbstain: z.boolean(),
  status: z.enum(["SETUP", "READY", "ADJOURNED"]).optional(),
});

const action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("import") }),
  z.object({ action: z.literal("syncCommittees") }),
  z.object({ action: z.literal("allocate"), participantIds: z.array(id).min(1).max(1000), committeeId: id.nullable() }),
  z.object({ action: z.literal("portfolio"), participantId: id, portfolio: str(120).nullable() }),
  z.object({ action: z.literal("autoAllocate") }),
  z.object({ action: z.literal("autoPortfolios"), committeeId: id }),
  z.object({
    action: z.literal("addParticipant"),
    category: z.enum(["DELEGATE", "VIP", "COMPLIMENTARY", "PRESS"]),
    firstName: str(80).min(1, "First name is required"),
    lastName: str(80).min(1, "Last name is required"),
    email: z.string().trim().email().max(254),
    phone: str(30).nullish(),
    institution: str(200).nullish(),
    committeePreference: str(120).nullish(),
    approvalNote: str(500).min(3, "An approval note is required for the audit trail"),
  }),
  z.object({
    action: z.literal("addParticipants"),
    category: z.enum(["DELEGATE", "VIP", "COMPLIMENTARY", "PRESS"]),
    approvalNote: str(500).min(3, "An approval note is required for the audit trail"),
    rows: z
      .array(
        z.object({
          firstName: str(80).min(1, "Every row needs a first name"),
          lastName: str(80),
          email: z.string().trim().email("Every row needs a valid email").max(254),
          phone: str(30).nullish(),
          institution: str(200).nullish(),
          city: str(120).nullish(),
          committeePreference: str(120).nullish(),
          committee: str(120).nullish(),
          portfolio: str(120).nullish(),
          row: z.number().int().min(1).max(100000).nullish(),
        })
      )
      .min(1)
      .max(3000),
  }),
  z.object({ action: z.literal("review"), participantId: id, decision: z.enum(["KEEP", "EXCLUDE", "RESTORE"]), note: str(500).nullish() }),
  z.object({ action: z.literal("saveCommittee"), committeeId: id.nullable(), committee: committeeFields }),
  z.object({ action: z.literal("deleteCommittee"), committeeId: id }),
  z.object({
    action: z.literal("addStaff"),
    email: z.string().trim().email().max(254),
    name: str(120).nullish(),
    role: z.enum(["ORGANIZER", "COMMITTEE_HEAD", "CHAIRPERSON"]),
    committeeIds: z.array(id).max(100),
  }),
  z.object({ action: z.literal("removeStaff"), assignmentId: id }),
  z.object({ action: z.literal("resolveIssue"), issueId: id, resolution: str(500).nullish() }),
]);

export const POST = route<Ctx>(async (request, ctx) => {
  const { conferenceId, actor } = await load(ctx);
  const body = await parseBody(request, action);
  const exists = await db.lcConference.findUnique({ where: { id: conferenceId }, select: { id: true } });
  if (!exists) throw notFound("Conference");
  try {
    return await handle(conferenceId, actor, body);
  } finally {
    // Staff / allocation changes alter who can see what: drop cached access.
    invalidateAccessCache();
  }
});

async function handle(conferenceId: string, actor: string, body: z.infer<typeof action>) {
  switch (body.action) {
    case "import":
      return { summary: await importRegistrations(conferenceId, actor) };
    case "syncCommittees":
      return syncCommitteesFromSanity(conferenceId, actor);
    case "allocate":
      return allocateToCommittee({ conferenceId, participantIds: body.participantIds, committeeId: body.committeeId, actor });
    case "portfolio":
      return assignPortfolio({ conferenceId, participantId: body.participantId, portfolio: body.portfolio, actor });
    case "autoAllocate":
      return autoAllocateByPreference(conferenceId, actor);
    case "autoPortfolios":
      return autoAssignPortfolios(conferenceId, body.committeeId, actor);
    case "addParticipant": {
      const { category, firstName, lastName, email, phone, institution, committeePreference, approvalNote } = body;
      return {
        participant: await addManualParticipant({
          category, firstName, lastName, email, phone, institution, committeePreference, approvalNote, conferenceId, actor,
        }),
      };
    }
    case "addParticipants":
      return bulkAddParticipants({ conferenceId, category: body.category, rows: body.rows, approvalNote: body.approvalNote, actor });
    case "review":
      await resolveParticipantReview({ conferenceId, participantId: body.participantId, action: body.decision, note: body.note, actor });
      return { ok: true };
    case "saveCommittee":
      return saveCommittee(conferenceId, body.committeeId, body.committee, actor);
    case "deleteCommittee":
      await deleteCommittee(conferenceId, body.committeeId, actor);
      return { ok: true };
    case "addStaff":
      return addStaff({ conferenceId, email: body.email, name: body.name, role: body.role, committeeIds: body.committeeIds, actor });
    case "removeStaff":
      await removeStaff(conferenceId, body.assignmentId, actor);
      return { ok: true };
    case "resolveIssue": {
      const issue = await db.lcIssue.findFirst({ where: { id: body.issueId, conferenceId } });
      if (!issue) throw notFound("Issue");
      if (issue.resolvedAt) throw badRequest("This issue is already resolved.");
      await db.lcIssue.update({
        where: { id: issue.id },
        data: { resolvedAt: new Date(), resolvedBy: actor, resolution: body.resolution?.trim() || null },
      });
      await logActivity({
        conferenceId,
        committeeId: issue.committeeId,
        actor,
        type: "ISSUE_RESOLVED",
        message: `Issue resolved: ${issue.message.slice(0, 200)}${body.resolution ? ` — ${body.resolution}` : ""}`,
      });
      return { ok: true };
    }
  }
}
