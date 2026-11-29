import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireCommittee, type CommitteeContext } from "@/lib/live-command/access";
import { logActivity } from "@/lib/live-command/activity";
import { badRequest, conflict, notFound, route } from "@/lib/live-command/http";
import {
  getLiveState,
  runControlAction,
  runDelegateAction,
  type ControlAction,
  type DelegateAction,
} from "@/lib/live-command/live";

type Ctx = { params: Promise<{ committeeId: string }> };

/**
 * Live state. Pass ?since=<version> to receive a tiny "unchanged" response
 * when nothing has changed (cheap polling on serverless).
 */
export const GET = route<Ctx>(async (request, ctx) => {
  const { committeeId } = await ctx.params;
  const c = await requireCommittee(committeeId, "view");
  const since = new URL(request.url).searchParams.get("since");
  if (since !== null && Number(since) === c.committee.liveVersion) {
    return NextResponse.json(
      { unchanged: true, version: c.committee.liveVersion, serverNow: new Date().toISOString() },
      { headers: { "Cache-Control": "no-store" } }
    );
  }
  return NextResponse.json(await getLiveState(c), { headers: { "Cache-Control": "no-store" } });
});

const id = z.string().min(1).max(64);
const text = (max: number) => z.string().trim().max(max);
const seconds = z.number().int().min(1).max(4 * 60 * 60);
const motionType = z.enum([
  "MODERATED_CAUCUS", "UNMODERATED_CAUCUS", "OPEN_GSL", "SET_SPEAKING_TIME", "EXTEND_CAUCUS",
  "INTRODUCE_DOCUMENT", "CLOSE_DEBATE", "SUSPEND_MEETING", "ADJOURN_MEETING", "OTHER",
]);
const list = z.enum(["GSL", "CAUCUS"]);

const controlSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("startSession"), title: text(120).nullish() }),
  z.object({ action: z.literal("endSession") }),
  z.object({ action: z.literal("setMode"), mode: z.enum(["ROLL_CALL", "GSL", "IDLE", "SUSPENDED"]) }),
  z.object({ action: z.literal("attendance"), participantId: id, status: z.enum(["PRESENT", "PRESENT_AND_VOTING", "ABSENT", "EXCUSED"]) }),
  z.object({ action: z.literal("attendanceAll"), status: z.enum(["PRESENT", "ABSENT"]), onlyUnmarked: z.boolean() }),
  z.object({ action: z.literal("addSpeaker"), participantId: id, list }),
  z.object({ action: z.literal("removeSpeaker"), entryId: id }),
  z.object({ action: z.literal("moveSpeaker"), entryId: id, direction: z.enum(["up", "down", "top"]) }),
  z.object({ action: z.literal("acceptRequest"), entryId: id }),
  z.object({ action: z.literal("declineRequest"), entryId: id }),
  z.object({ action: z.literal("nextSpeaker"), list }),
  z.object({ action: z.literal("endSpeaker"), list }),
  z.object({ action: z.literal("setSpeakingTime"), seconds: z.number().int().min(10).max(1800) }),
  z.object({
    action: z.literal("timer"),
    kind: z.enum(["SPEAKER", "CAUCUS"]),
    op: z.enum(["start", "pause", "reset", "set", "add"]),
    seconds: seconds.optional(),
    label: text(80).nullish(),
  }),
  z.object({
    action: z.literal("startCaucus"),
    moderated: z.boolean(),
    topic: text(300).nullish(),
    totalSec: z.number().int().min(30).max(4 * 60 * 60),
    speakingSec: z.number().int().min(10).max(1800).nullish(),
    motionId: id.nullish(),
  }),
  z.object({ action: z.literal("extendCaucus"), seconds }),
  z.object({ action: z.literal("endCaucus") }),
  z.object({
    action: z.literal("recordMotion"),
    type: motionType,
    topic: text(300).nullish(),
    totalSec: seconds.nullish(),
    speakingSec: z.number().int().min(10).max(1800).nullish(),
    details: text(1000).nullish(),
    proposerId: id.nullish(),
  }),
  z.object({ action: z.literal("entertainMotion"), motionId: id }),
  z.object({ action: z.literal("ruleMotion"), motionId: id, ruling: text(300).nullish() }),
  z.object({ action: z.literal("resolveMotion"), motionId: id, outcome: z.enum(["PASSED", "FAILED"]) }),
  z.object({ action: z.literal("clearMotions") }),
  z.object({
    action: z.literal("openVote"),
    title: text(200),
    type: z.enum(["PROCEDURAL", "SUBSTANTIVE"]),
    threshold: z.enum(["SIMPLE_MAJORITY", "TWO_THIRDS", "UNANIMOUS"]),
    motionId: id.nullish(),
    documentId: id.nullish(),
    applyVeto: z.boolean().optional(),
  }),
  z.object({ action: z.literal("recordBallot"), participantId: id, choice: z.enum(["YES", "NO", "ABSTAIN"]).nullable() }),
  z.object({ action: z.literal("closeVote") }),
  z.object({ action: z.literal("cancelVote") }),
  z.object({ action: z.literal("notice"), text: text(500).nullable() }),
]);

const delegateSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("requestSpeak"), list, note: text(200).nullish() }),
  z.object({ action: z.literal("withdrawSpeak"), entryId: id }),
  z.object({
    action: z.literal("submitMotion"),
    type: motionType,
    topic: text(300).nullish(),
    totalSec: seconds.nullish(),
    speakingSec: z.number().int().min(10).max(1800).nullish(),
    details: text(1000).nullish(),
  }),
  z.object({ action: z.literal("withdrawMotion"), motionId: id }),
  z.object({ action: z.literal("vote"), choice: z.enum(["YES", "NO", "ABSTAIN"]) }),
]);

const staffSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("verifyRoster"), verified: z.boolean() }),
  z.object({ action: z.literal("raiseIssue"), message: text(1000).min(3, "Describe the issue"), participantId: id.nullish() }),
  z.object({
    action: z.literal("reviewDocument"),
    documentId: id,
    status: z.enum(["SUBMITTED", "UNDER_REVIEW", "APPROVED", "REJECTED", "INTRODUCED", "PASSED", "FAILED", "PUBLISHED"]).optional(),
    visibility: z.enum(["COMMITTEE", "STAFF"]).optional(),
    reviewNote: text(1000).nullish(),
  }),
]);

/** Attach the fresh live state so the client needs no follow-up request. */
async function withState(c: CommitteeContext, result: object) {
  return { ...result, state: await getLiveState(c) };
}

const CONTROL = new Set(controlSchema.options.map((o) => o.shape.action.value as string));
const DELEGATE = new Set(delegateSchema.options.map((o) => o.shape.action.value as string));
const STAFF = new Set(staffSchema.options.map((o) => o.shape.action.value as string));

export const POST = route<Ctx>(async (request, ctx) => {
  const { committeeId } = await ctx.params;
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    throw badRequest("Invalid JSON body.");
  }
  const name = (raw as { action?: unknown })?.action;
  if (typeof name !== "string") throw badRequest("Missing action.");

  if (CONTROL.has(name)) {
    const c = await requireCommittee(committeeId, "control");
    const result = await runControlAction(c, controlSchema.parse(raw) as ControlAction);
    return withState(c, result);
  }
  if (DELEGATE.has(name)) {
    const c = await requireCommittee(committeeId, "delegate");
    const result = await runDelegateAction(c, delegateSchema.parse(raw) as DelegateAction);
    return withState(c, result);
  }
  if (STAFF.has(name)) {
    const c = await requireCommittee(committeeId, "staff");
    const a = staffSchema.parse(raw);
    const actor = c.access.user.email;
    const committee = c.committee;

    if (a.action === "verifyRoster") {
      await db.lcCommittee.update({
        where: { id: committee.id },
        data: {
          rosterVerifiedAt: a.verified ? new Date() : null,
          rosterVerifiedBy: a.verified ? actor : null,
          liveVersion: { increment: 1 },
        },
      });
      await logActivity({
        conferenceId: committee.conferenceId, committeeId: committee.id, actor,
        type: "ROSTER_VERIFIED",
        message: a.verified ? `Roster & country assignments verified for ${committee.name}` : `Roster verification withdrawn for ${committee.name}`,
      });
      return withState(c, { ok: true });
    }
    if (a.action === "raiseIssue") {
      if (a.participantId) {
        const p = await db.lcParticipant.findFirst({ where: { id: a.participantId, committeeId: committee.id } });
        if (!p) throw notFound("Delegate");
      }
      await db.lcIssue.create({
        data: {
          conferenceId: committee.conferenceId,
          committeeId: committee.id,
          participantId: a.participantId ?? null,
          message: a.message,
          raisedBy: actor,
        },
      });
      await db.lcCommittee.update({ where: { id: committee.id }, data: { liveVersion: { increment: 1 } } });
      await logActivity({
        conferenceId: committee.conferenceId, committeeId: committee.id, actor,
        type: "ISSUE_RAISED", message: `Issue flagged in ${committee.name}: ${a.message}`,
      });
      return withState(c, { ok: true, message: "Issue flagged to the Organizer." });
    }
    // reviewDocument
    const doc = await db.lcDocument.findFirst({ where: { id: a.documentId, committeeId: committee.id } });
    if (!doc) throw notFound("Document");
    if (!a.status && !a.visibility && a.reviewNote === undefined) throw badRequest("Nothing to update.");
    if (a.status && ["PASSED", "FAILED"].includes(a.status)) {
      const voting = await db.lcVote.findFirst({ where: { documentId: doc.id, status: "OPEN" } });
      if (voting) throw conflict("A vote on this document is in progress.");
    }
    await db.lcDocument.update({
      where: { id: doc.id },
      data: {
        ...(a.status ? { status: a.status } : {}),
        ...(a.visibility ? { visibility: a.visibility } : {}),
        ...(a.reviewNote !== undefined ? { reviewNote: a.reviewNote || null } : {}),
      },
    });
    await db.lcCommittee.update({ where: { id: committee.id }, data: { liveVersion: { increment: 1 } } });
    await logActivity({
      conferenceId: committee.conferenceId, committeeId: committee.id, actor, type: "DOCUMENT_REVIEW",
      message: `Document "${doc.title}" updated${a.status ? ` — status ${a.status.toLowerCase().replace("_", " ")}` : ""}${a.visibility ? ` — visible to ${a.visibility === "COMMITTEE" ? "whole committee" : "staff only"}` : ""}`,
    });
    return withState(c, { ok: true });
  }
  throw badRequest(`Unknown action "${name}".`);
});
