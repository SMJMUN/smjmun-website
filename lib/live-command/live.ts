import { randomUUID } from "crypto";
import { Prisma } from "@prisma/client";
import type {
  LcBallotChoice,
  LcCommittee,
  LcMotion,
  LcMotionType,
  LcTimer,
  LcTimerKind,
  LcVote,
} from "@prisma/client";
import { db } from "@/lib/db";
import type { CommitteeContext } from "./access";
import { badRequest, conflict, forbidden, notFound } from "./http";
import {
  fastAddSpeaker, fastBallot, fastEndSpeaker, fastNextSpeaker, fastRemoveSpeaker, fastReviewRequest, fastWithdrawSpeak,
} from "./fast";
import { fullName } from "./organizer";

type Tx = Prisma.TransactionClient;

// ════════════════════════════════════════════════════════════════════
// Timers (server-authoritative; clients render from serverNow)
// ════════════════════════════════════════════════════════════════════

export function timerView(t: LcTimer | undefined | null, now: Date) {
  if (!t) return null;
  const running = !!t.startedAt;
  const elapsed = t.accumulatedMs + (t.startedAt ? now.getTime() - t.startedAt.getTime() : 0);
  return {
    kind: t.kind,
    label: t.label,
    durationMs: t.durationMs,
    elapsedMs: Math.max(0, elapsed),
    remainingMs: Math.max(0, t.durationMs - elapsed),
    overrunMs: Math.max(0, elapsed - t.durationMs),
    running,
    startedAt: t.startedAt?.toISOString() ?? null,
    accumulatedMs: t.accumulatedMs,
  };
}

async function setTimer(
  tx: Tx,
  committeeId: string,
  kind: LcTimerKind,
  opts: { durationMs: number; label?: string | null; run: boolean }
) {
  const data = {
    durationMs: Math.max(0, Math.round(opts.durationMs)),
    accumulatedMs: 0,
    startedAt: opts.run ? new Date() : null,
    label: opts.label ?? null,
  };
  await tx.lcTimer.upsert({
    where: { committeeId_kind: { committeeId, kind } },
    update: data,
    create: { committeeId, kind, ...data },
  });
}

async function timerOp(tx: Tx, committeeId: string, kind: LcTimerKind, op: "start" | "pause" | "reset" | "add", seconds?: number) {
  // Each operation is a single UPDATE (no read-then-write round trip).
  const k = Prisma.sql`${kind}::"LcTimerKind"`;
  const now = Prisma.sql`(now() AT TIME ZONE 'UTC')`;
  let n: number;
  if (op === "start") {
    n = await tx.$executeRaw`UPDATE "LcTimer" SET "startedAt" = ${now} WHERE "committeeId" = ${committeeId} AND kind = ${k} AND "startedAt" IS NULL`;
  } else if (op === "pause") {
    n = await tx.$executeRaw`UPDATE "LcTimer"
      SET "accumulatedMs" = "accumulatedMs" + round(extract(epoch FROM (${now} - "startedAt")) * 1000)::int, "startedAt" = NULL
      WHERE "committeeId" = ${committeeId} AND kind = ${k} AND "startedAt" IS NOT NULL`;
    return;
  } else if (op === "reset") {
    await tx.$executeRaw`UPDATE "LcTimer" SET "accumulatedMs" = 0, "startedAt" = NULL WHERE "committeeId" = ${committeeId} AND kind = ${k}`;
    return;
  } else {
    const ms = Math.round((seconds ?? 0) * 1000);
    n = await tx.$executeRaw`UPDATE "LcTimer" SET "durationMs" = GREATEST(0, "durationMs" + ${ms}) WHERE "committeeId" = ${committeeId} AND kind = ${k}`;
  }
  if (!n && (op === "add" || op === "start")) {
    const exists = await tx.lcTimer.count({ where: { committeeId, kind } });
    if (!exists) throw badRequest("Set the timer duration first.");
  }
}

/** Set both caucus clocks (or any two timers) in ONE statement. */
async function setTimers(
  tx: Tx,
  committeeId: string,
  timers: { kind: LcTimerKind; durationMs: number; label?: string | null; run: boolean }[]
) {
  const rows = timers.map((t) =>
    Prisma.sql`(${randomUUID()}, ${committeeId}, ${t.kind}::"LcTimerKind", ${t.label ?? null}::text, ${Math.max(0, Math.round(t.durationMs))}::int, 0,
      ${t.run ? Prisma.sql`(now() AT TIME ZONE 'UTC')` : Prisma.sql`NULL::timestamp`})`
  );
  await tx.$executeRaw`
    INSERT INTO "LcTimer" (id, "committeeId", kind, label, "durationMs", "accumulatedMs", "startedAt")
    VALUES ${Prisma.join(rows)}
    ON CONFLICT ("committeeId", kind) DO UPDATE
      SET label = EXCLUDED.label, "durationMs" = EXCLUDED."durationMs", "accumulatedMs" = 0, "startedAt" = EXCLUDED."startedAt"`;
}

// ════════════════════════════════════════════════════════════════════
// Motion precedence (configurable once the client confirms the RoP)
// ════════════════════════════════════════════════════════════════════

export const MOTION_PRECEDENCE: Record<LcMotionType, number> = {
  ADJOURN_MEETING: 1,
  SUSPEND_MEETING: 2,
  UNMODERATED_CAUCUS: 3,
  MODERATED_CAUCUS: 4,
  EXTEND_CAUCUS: 5,
  CLOSE_DEBATE: 6,
  INTRODUCE_DOCUMENT: 7,
  SET_SPEAKING_TIME: 8,
  OPEN_GSL: 9,
  OTHER: 10,
};

export function sortByPrecedence<T extends LcMotion>(motions: T[]): T[] {
  return [...motions].sort(
    (a, b) =>
      MOTION_PRECEDENCE[a.type] - MOTION_PRECEDENCE[b.type] ||
      (b.totalDurationSec ?? 0) - (a.totalDurationSec ?? 0) ||
      (b.speakingTimeSec ?? 0) - (a.speakingTimeSec ?? 0) ||
      a.createdAt.getTime() - b.createdAt.getTime()
  );
}

// ════════════════════════════════════════════════════════════════════
// Vote outcome
// ════════════════════════════════════════════════════════════════════

export function computeOutcome(
  vote: Pick<LcVote, "threshold" | "applyVeto" | "type">,
  tally: { yes: number; no: number; abstain: number },
  vetoNo: boolean
): "PASSED" | "FAILED" | "VETOED" {
  if (vote.applyVeto && vote.type === "SUBSTANTIVE" && vetoNo) return "VETOED";
  const cast = tally.yes + tally.no; // abstentions are not counted as votes cast
  if (cast === 0) return "FAILED";
  switch (vote.threshold) {
    case "SIMPLE_MAJORITY":
      return tally.yes * 2 > cast ? "PASSED" : "FAILED";
    case "TWO_THIRDS":
      return tally.yes * 3 >= cast * 2 ? "PASSED" : "FAILED";
    case "UNANIMOUS":
      return tally.no === 0 && tally.yes > 0 ? "PASSED" : "FAILED";
  }
}

// ════════════════════════════════════════════════════════════════════
// Live state (what every committee screen renders)
// ════════════════════════════════════════════════════════════════════

/**
 * Build the full live view in ONE parallel batch of flat queries (no
 * Prisma `include`, which would add a second sequential round trip).
 * The committee row itself is read in the same batch, so the result is
 * always fresh — also right after a mutation.
 */
export async function getLiveState(ctx: CommitteeContext) {
  const now = new Date();
  const id = ctx.committee.id;
  const isStaff = ctx.isStaff;
  const me = ctx.delegate;
  const OPEN_SPEAKER = ["REQUESTED", "QUEUED", "SPEAKING"] as const;

  const [
    c, conference, members, timers, sessionRow, attendanceRows, gsl, caucusRow, caucusSpeakers,
    motions, enactedRows, voteRow, ballotRows, lastVote, documents, staff, issues,
  ] = await Promise.all([
    db.lcCommittee.findUniqueOrThrow({ where: { id } }),
    db.lcConference.findUniqueOrThrow({ where: { id: ctx.committee.conferenceId }, select: { id: true, title: true } }),
    db.lcParticipant.findMany({ where: { committeeId: id }, orderBy: [{ portfolio: "asc" }, { lastName: "asc" }] }),
    db.lcTimer.findMany({ where: { committeeId: id } }),
    db.lcCommitteeSession.findFirst({ where: { committeeId: id, endedAt: null }, orderBy: { number: "desc" } }),
    db.lcAttendance.findMany({ where: { session: { committeeId: id, endedAt: null } } }),
    db.lcSpeakerEntry.findMany({
      where: { committeeId: id, caucusId: null, status: { in: [...OPEN_SPEAKER] } },
      orderBy: [{ position: "asc" }, { createdAt: "asc" }],
    }),
    db.lcCaucus.findFirst({ where: { committeeId: id, endedAt: null }, orderBy: { startedAt: "desc" } }),
    db.lcSpeakerEntry.findMany({
      where: { committeeId: id, caucus: { endedAt: null }, status: { in: [...OPEN_SPEAKER, "SPOKEN"] } },
      orderBy: [{ position: "asc" }, { createdAt: "asc" }],
    }),
    db.lcMotion.findMany({ where: { committeeId: id }, orderBy: { createdAt: "desc" }, take: 60 }),
    db.lcCaucus.findMany({ where: { committeeId: id, motionId: { not: null } }, select: { motionId: true } }),
    db.lcVote.findFirst({ where: { committeeId: id, status: "OPEN" } }),
    db.lcBallot.findMany({ where: { vote: { committeeId: id, status: "OPEN" } } }),
    db.lcVote.findFirst({ where: { committeeId: id, status: "CLOSED" }, orderBy: { closedAt: "desc" } }),
    db.lcDocument.findMany({
      where: {
        committeeId: id,
        ...(isStaff ? {} : { OR: [{ visibility: "COMMITTEE" }, ...(me ? [{ participantId: me.id }] : [])] }),
      },
      select: {
        id: true, title: true, type: true, status: true, visibility: true, participantId: true,
        sponsors: true, reviewNote: true, fileName: true, mimeType: true, sizeBytes: true,
        createdAt: true, updatedAt: true, uploadedBy: true,
      },
      orderBy: { createdAt: "desc" },
    }),
    isStaff
      ? db.lcStaffAssignment.findMany({ where: { committeeId: id }, orderBy: { role: "asc" } })
      : db.lcStaffAssignment.findMany({ where: { committeeId: id }, select: { id: true, role: true, name: true, email: false } }),
    isStaff ? db.lcIssue.findMany({ where: { committeeId: id }, orderBy: { createdAt: "desc" }, take: 50 }) : [],
  ]);

  // The committee row is authoritative for what is currently active.
  const session = sessionRow && sessionRow.id === c.currentSessionId ? { ...sessionRow, attendance: attendanceRows } : null;
  const caucus = caucusRow && caucusRow.id === c.activeCaucusId
    ? { ...caucusRow, speakers: caucusSpeakers.filter((e) => e.caucusId === caucusRow.id) }
    : null;
  const vote = voteRow && voteRow.id === c.activeVoteId
    ? { ...voteRow, ballots: ballotRows.filter((b) => b.voteId === voteRow.id) }
    : null;

  const enacted = new Set(enactedRows.map((r) => r.motionId));
  const byId = new Map(members.map((m) => [m.id, m]));
  const label = (pid: string) => {
    const m = byId.get(pid);
    return m ? (m.portfolio ?? fullName(m)) : "Former delegate";
  };
  const attendance = new Map(session?.attendance.map((a) => [a.participantId, a.status]) ?? []);

  const speakerView = (e: { id: string; participantId: string; status: string; position: number; startedAt: Date | null; requestNote: string | null; durationSec?: number | null }) => ({
    id: e.id,
    participantId: e.participantId,
    label: label(e.participantId),
    name: byId.get(e.participantId) ? fullName(byId.get(e.participantId)!) : null,
    status: e.status,
    startedAt: e.startedAt?.toISOString() ?? null,
    note: isStaff || e.participantId === me?.id ? e.requestNote : null,
    durationSec: e.durationSec ?? null,
  });
  const visibleRequest = (e: { status: string; participantId: string }) =>
    e.status !== "REQUESTED" || isStaff || e.participantId === me?.id;

  const timerMap = Object.fromEntries(timers.map((t) => [t.kind, timerView(t, now)]));

  const motionView = (m: LcMotion) => ({
    id: m.id,
    type: m.type,
    topic: m.topic,
    totalDurationSec: m.totalDurationSec,
    speakingTimeSec: m.speakingTimeSec,
    details: m.details,
    proposerId: m.proposerId,
    proposer: m.proposerId ? label(m.proposerId) : "Chair",
    fromDelegate: m.fromDelegate,
    status: m.status,
    ruling: m.ruling,
    voteId: m.voteId,
    createdAt: m.createdAt.toISOString(),
    mine: !!me && m.proposerId === me.id,
    enacted: enacted.has(m.id),
  });
  const open = sortByPrecedence(motions.filter((m) => ["SUBMITTED", "PENDING", "VOTING"].includes(m.status)))
    .filter((m) => isStaff || m.status !== "SUBMITTED" || m.proposerId === me?.id);
  const resolved = motions.filter((m) => !["SUBMITTED", "PENDING", "VOTING"].includes(m.status)).slice(0, 15);

  // Vote view: tallies hidden from delegates while the vote is open.
  let voteView = null;
  if (vote) {
    const myBallot = me ? vote.ballots.find((b) => b.participantId === me.id) : undefined;
    voteView = {
      id: vote.id,
      title: vote.title,
      type: vote.type,
      threshold: vote.threshold,
      allowAbstain: vote.allowAbstain,
      applyVeto: vote.applyVeto,
      motionId: vote.motionId,
      documentId: vote.documentId,
      eligibleCount: vote.eligibleIds.length,
      castCount: vote.ballots.length,
      openedAt: vote.openedAt.toISOString(),
      tally: isStaff
        ? {
            yes: vote.ballots.filter((b) => b.choice === "YES").length,
            no: vote.ballots.filter((b) => b.choice === "NO").length,
            abstain: vote.ballots.filter((b) => b.choice === "ABSTAIN").length,
          }
        : null,
      ballots: isStaff
        ? vote.eligibleIds.map((pid) => ({
            participantId: pid,
            label: label(pid),
            choice: vote.ballots.find((b) => b.participantId === pid)?.choice ?? null,
            veto: !!byId.get(pid)?.portfolio && c.vetoPortfolios.some((v) => v.toLowerCase() === byId.get(pid)!.portfolio!.toLowerCase()),
          }))
        : null,
      myEligible: !!me && vote.eligibleIds.includes(me.id),
      myChoice: myBallot?.choice ?? null,
      myCanAbstain:
        !!me && vote.allowAbstain && attendance.get(me.id) !== "PRESENT_AND_VOTING",
    };
  }

  const roster = members.map((m) => ({
    participantId: m.id,
    name: fullName(m),
    portfolio: m.portfolio,
    category: m.category,
    attendance: attendance.get(m.id) ?? null,
    ...(isStaff
      ? {
          email: m.email,
          institution: m.institution,
          eligibility: m.eligibility,
          syncIssue: m.syncIssue,
          registrationStatus: m.registrationStatus,
        }
      : {}),
  }));

  const counts = { PRESENT: 0, PRESENT_AND_VOTING: 0, ABSENT: 0, EXCUSED: 0 } as Record<string, number>;
  for (const s of attendance.values()) counts[s] = (counts[s] ?? 0) + 1;

  return {
    serverNow: now.toISOString(),
    version: c.liveVersion,
    committee: {
      id: c.id,
      name: c.name,
      abbreviation: c.abbreviation,
      agenda: c.agenda,
      status: c.status,
      liveMode: c.liveMode,
      notice: c.notice,
      capacity: c.capacity,
      defaultSpeakingTimeSec: c.defaultSpeakingTimeSec,
      substantiveAbstain: c.substantiveAbstain,
      vetoPortfolios: c.vetoPortfolios,
      portfolios: isStaff ? c.portfolios : [],
      rosterVerifiedAt: c.rosterVerifiedAt?.toISOString() ?? null,
      rosterVerifiedBy: isStaff ? c.rosterVerifiedBy : null,
      conferenceId: conference.id,
      conferenceTitle: conference.title,
    },
    session: session
      ? { id: session.id, number: session.number, title: session.title, startedAt: session.startedAt.toISOString() }
      : null,
    roster,
    attendanceSummary: {
      PRESENT: counts.PRESENT ?? 0,
      PRESENT_AND_VOTING: counts.PRESENT_AND_VOTING ?? 0,
      ABSENT: counts.ABSENT ?? 0,
      EXCUSED: counts.EXCUSED ?? 0,
      unmarked: session ? members.length - attendance.size : members.length,
      total: members.length,
      present: (counts.PRESENT ?? 0) + (counts.PRESENT_AND_VOTING ?? 0),
    },
    gsl: {
      current: gsl.filter((e) => e.status === "SPEAKING").map(speakerView)[0] ?? null,
      queue: gsl.filter((e) => e.status === "QUEUED").map(speakerView),
      requests: gsl.filter((e) => e.status === "REQUESTED").filter(visibleRequest).map(speakerView),
    },
    caucus: caucus
      ? {
          id: caucus.id,
          moderated: caucus.moderated,
          topic: caucus.topic,
          totalDurationSec: caucus.totalDurationSec,
          speakingTimeSec: caucus.speakingTimeSec,
          startedAt: caucus.startedAt.toISOString(),
          current: caucus.speakers.filter((e) => e.status === "SPEAKING").map(speakerView)[0] ?? null,
          queue: caucus.speakers.filter((e) => e.status === "QUEUED").map(speakerView),
          requests: caucus.speakers.filter((e) => e.status === "REQUESTED").filter(visibleRequest).map(speakerView),
          spokenCount: caucus.speakers.filter((e) => e.status === "SPOKEN").length,
        }
      : null,
    timers: { SPEAKER: timerMap.SPEAKER ?? null, CAUCUS: timerMap.CAUCUS ?? null },
    motions: { open: open.map(motionView), resolved: resolved.map(motionView) },
    vote: voteView,
    lastVote: lastVote
      ? {
          id: lastVote.id,
          title: lastVote.title,
          type: lastVote.type,
          outcome: lastVote.outcome,
          yes: lastVote.yes,
          no: lastVote.no,
          abstain: lastVote.abstain,
          closedAt: lastVote.closedAt?.toISOString() ?? null,
        }
      : null,
    documents: documents.map((d) => ({
      ...d,
      mine: !!me && d.participantId === me.id,
      submittedBy: d.participantId ? label(d.participantId) : "Committee staff",
      uploadedBy: isStaff ? d.uploadedBy : undefined,
      createdAt: d.createdAt.toISOString(),
      updatedAt: d.updatedAt.toISOString(),
    })),
    staff,
    issues,
    viewer: {
      email: ctx.access.user.email,
      roles: [...ctx.roles],
      canControl: ctx.canControl,
      isStaff,
      canAllocate: ctx.canAllocate,
      delegate: me
        ? {
            participantId: me.id,
            name: fullName(me),
            portfolio: me.portfolio,
            category: me.category,
            attendance: attendance.get(me.id) ?? null,
          }
        : null,
    },
  };
}

export type LiveState = Awaited<ReturnType<typeof getLiveState>>;

// ════════════════════════════════════════════════════════════════════
// Mutations
// ════════════════════════════════════════════════════════════════════

/**
 * Lock the committee row for the rest of the transaction AND bump its live
 * version in a single statement (an UPDATE takes the row lock). If the
 * action fails the transaction rolls back, so the bump disappears too.
 */
async function lock(tx: Tx, committeeId: string): Promise<LcCommittee> {
  const rows = await tx.$queryRaw<LcCommittee[]>`
    UPDATE "LcCommittee" SET "liveVersion" = "liveVersion" + 1
     WHERE id = ${committeeId}
     RETURNING *`;
  if (!rows[0]) throw notFound("Committee");
  return rows[0];
}

/** SQL expression for "now" as a UTC timestamp (Prisma stores timestamps in UTC). */
const NOW_UTC = Prisma.sql`(now() AT TIME ZONE 'UTC')`;

const requireSession = (c: LcCommittee) => {
  if (!c.currentSessionId) throw conflict("Start a committee session first.");
  return c.currentSessionId;
};

async function log(tx: Tx, c: LcCommittee, actor: string, type: string, message: string) {
  await tx.lcActivity.create({
    data: { conferenceId: c.conferenceId, committeeId: c.id, actor, type, message: message.slice(0, 1000) },
  });
}

async function member(tx: Tx, c: LcCommittee, participantId: string) {
  const p = await tx.lcParticipant.findFirst({ where: { id: participantId, committeeId: c.id } });
  if (!p) throw notFound("Delegate in this committee");
  if (p.eligibility === "EXCLUDED") throw badRequest("This participant is excluded.");
  return p;
}

const who = (p: { portfolio: string | null; firstName: string; lastName: string }) =>
  p.portfolio ?? fullName(p);

async function nextPosition(tx: Tx, committeeId: string, caucusId: string | null) {
  const last = await tx.lcSpeakerEntry.findFirst({
    where: { committeeId, caucusId },
    orderBy: { position: "desc" },
  });
  return (last?.position ?? 0) + 1;
}

/** Close the current speech (if any) in ONE statement; returns who spoke. */
async function finishCurrentSpeaker(tx: Tx, committeeId: string, caucusId: string | null) {
  const rows = await tx.$queryRaw<{ participantId: string }[]>`
    UPDATE "LcSpeakerEntry"
       SET status = 'SPOKEN',
           "endedAt" = ${NOW_UTC},
           "durationSec" = CASE WHEN "startedAt" IS NULL THEN NULL
                                ELSE round(extract(epoch FROM (${NOW_UTC} - "startedAt")))::int END
     WHERE "committeeId" = ${committeeId}
       AND "caucusId" IS NOT DISTINCT FROM ${caucusId}::text
       AND status = 'SPEAKING'
     RETURNING "participantId"`;
  return rows[0] ?? null;
}

async function addToList(
  tx: Tx,
  c: LcCommittee,
  participantId: string,
  list: "GSL" | "CAUCUS",
  status: "QUEUED" | "REQUESTED",
  note?: string | null
) {
  const p = await member(tx, c, participantId);
  if (p.category === "PRESS") throw badRequest("Press participants cannot be added to speakers' lists.");
  let caucusId: string | null = null;
  if (list === "CAUCUS") {
    if (!c.activeCaucusId) throw conflict("There is no active caucus.");
    const caucus = await tx.lcCaucus.findUniqueOrThrow({ where: { id: c.activeCaucusId } });
    if (!caucus.moderated) throw conflict("Unmoderated caucuses do not have a speakers' list.");
    caucusId = caucus.id;
  }
  const dup = await tx.lcSpeakerEntry.findFirst({
    where: { committeeId: c.id, caucusId, participantId, status: { in: ["REQUESTED", "QUEUED", "SPEAKING"] } },
  });
  if (dup) {
    throw conflict(
      `${who(p)} is already ${dup.status === "REQUESTED" ? "requesting to speak" : dup.status === "SPEAKING" ? "speaking" : "on the list"}.`
    );
  }
  return tx.lcSpeakerEntry.create({
    data: {
      committeeId: c.id,
      caucusId,
      participantId,
      status,
      position: await nextPosition(tx, c.id, caucusId),
      requestNote: note?.trim() || null,
    },
  });
}

async function eligibleVoters(tx: Tx, c: LcCommittee) {
  const sessionId = requireSession(c);
  const present = await tx.lcAttendance.findMany({
    where: {
      sessionId,
      status: { in: ["PRESENT", "PRESENT_AND_VOTING"] },
      participant: { committeeId: c.id, eligibility: { not: "EXCLUDED" }, category: { not: "PRESS" } },
    },
  });
  return present.map((a) => a.participantId);
}

/** Leave voting mode: back to the active caucus, the GSL, or idle — one statement. */
async function restoreModeAfterVote(tx: Tx, c: LcCommittee, onlyIfVoting = false) {
  await tx.$executeRaw`
    UPDATE "LcCommittee" cm SET "activeVoteId" = NULL,
      "liveMode" = CASE
        WHEN ${onlyIfVoting}::boolean AND cm."liveMode" <> 'VOTING' THEN cm."liveMode"
        WHEN cm."activeCaucusId" IS NOT NULL THEN
          (SELECT CASE WHEN z.moderated THEN 'MODERATED_CAUCUS' ELSE 'UNMODERATED_CAUCUS' END::"LcLiveMode"
             FROM "LcCaucus" z WHERE z.id = cm."activeCaucusId")
        WHEN cm."currentSessionId" IS NOT NULL THEN 'GSL'::"LcLiveMode"
        ELSE 'IDLE'::"LcLiveMode" END
    WHERE cm.id = ${c.id}`;
}

/** Apply automatic effects of a passed motion. */
async function applyPassedMotion(tx: Tx, c: LcCommittee, m: LcMotion, actor: string) {
  if (m.type === "SET_SPEAKING_TIME" && m.speakingTimeSec) {
    await tx.lcCommittee.update({ where: { id: c.id }, data: { defaultSpeakingTimeSec: m.speakingTimeSec } });
    await log(tx, c, actor, "SPEAKING_TIME", `GSL speaking time set to ${m.speakingTimeSec}s`);
  } else if (m.type === "EXTEND_CAUCUS" && m.totalDurationSec && c.activeCaucusId) {
    await tx.lcCaucus.update({
      where: { id: c.activeCaucusId },
      data: { totalDurationSec: { increment: m.totalDurationSec } },
    });
    await timerOp(tx, c.id, "CAUCUS", "add", m.totalDurationSec);
  } else if (m.type === "SUSPEND_MEETING") {
    await tx.lcCommittee.update({ where: { id: c.id }, data: { liveMode: "SUSPENDED" } });
  } else if (m.type === "OPEN_GSL" && !c.activeCaucusId) {
    await tx.lcCommittee.update({ where: { id: c.id }, data: { liveMode: "GSL" } });
  }
}

async function tallyVote(tx: Tx, c: LcCommittee, voteId: string) {
  const veto = c.vetoPortfolios.map((v) => v.toLowerCase());
  const [r] = await tx.$queryRaw<{ yes: number; no: number; abstain: number; veto_no: boolean }[]>`
    SELECT count(*) FILTER (WHERE b.choice = 'YES')::int AS yes,
           count(*) FILTER (WHERE b.choice = 'NO')::int AS no,
           count(*) FILTER (WHERE b.choice = 'ABSTAIN')::int AS abstain,
           COALESCE(bool_or(b.choice = 'NO' AND lower(p.portfolio) = ANY(${veto}::text[])), false) AS veto_no
      FROM "LcBallot" b JOIN "LcParticipant" p ON p.id = b."participantId"
     WHERE b."voteId" = ${voteId}`;
  return { tally: { yes: r.yes, no: r.no, abstain: r.abstain }, vetoNo: r.veto_no };
}

export interface ActionResult {
  ok: true;
  message?: string;
  [k: string]: unknown;
}

// ─── Chair / organizer actions ─────────────────────────────────────

export type ControlAction =
  | { action: "startSession"; title?: string | null }
  | { action: "endSession" }
  | { action: "setMode"; mode: "ROLL_CALL" | "GSL" | "IDLE" | "SUSPENDED" }
  | { action: "attendance"; participantId: string; status: "PRESENT" | "PRESENT_AND_VOTING" | "ABSENT" | "EXCUSED" }
  | { action: "attendanceAll"; status: "PRESENT" | "ABSENT"; onlyUnmarked: boolean }
  | { action: "addSpeaker"; participantId: string; list: "GSL" | "CAUCUS" }
  | { action: "removeSpeaker"; entryId: string }
  | { action: "moveSpeaker"; entryId: string; direction: "up" | "down" | "top" }
  | { action: "acceptRequest"; entryId: string }
  | { action: "declineRequest"; entryId: string }
  | { action: "nextSpeaker"; list: "GSL" | "CAUCUS" }
  | { action: "endSpeaker"; list: "GSL" | "CAUCUS" }
  | { action: "setSpeakingTime"; seconds: number }
  | { action: "timer"; kind: "SPEAKER" | "CAUCUS"; op: "start" | "pause" | "reset" | "set" | "add"; seconds?: number; label?: string | null }
  | { action: "startCaucus"; moderated: boolean; topic?: string | null; totalSec: number; speakingSec?: number | null; motionId?: string | null }
  | { action: "extendCaucus"; seconds: number }
  | { action: "endCaucus" }
  | { action: "recordMotion"; type: LcMotionType; topic?: string | null; totalSec?: number | null; speakingSec?: number | null; details?: string | null; proposerId?: string | null }
  | { action: "entertainMotion"; motionId: string }
  | { action: "ruleMotion"; motionId: string; ruling?: string | null }
  | { action: "resolveMotion"; motionId: string; outcome: "PASSED" | "FAILED" }
  | { action: "clearMotions" }
  | { action: "openVote"; title: string; type: "PROCEDURAL" | "SUBSTANTIVE"; threshold: "SIMPLE_MAJORITY" | "TWO_THIRDS" | "UNANIMOUS"; motionId?: string | null; documentId?: string | null; applyVeto?: boolean }
  | { action: "recordBallot"; participantId: string; choice: LcBallotChoice | null }
  | { action: "closeVote" }
  | { action: "cancelVote" }
  | { action: "notice"; text: string | null };

export async function runControlAction(ctx: CommitteeContext, a: ControlAction): Promise<ActionResult> {
  const actor = ctx.access.user.email;
  const fast = await fastControl(ctx, a, actor);
  if (fast) return fast;
  return db.$transaction(
    async (tx) => {
      const c = await lock(tx, ctx.committee.id); // also bumps liveVersion
      if (c.status === "ADJOURNED" && a.action !== "notice") {
        throw conflict("This committee is adjourned. An Organizer can reopen it from committee settings.");
      }
      return control(tx, c, a, actor);
    },
    { timeout: 20000, maxWait: 10000 }
  );
}

/**
 * The Chair's most frequent clicks (attendance, roll call, timer buttons)
 * are each executed as ONE SQL statement — validation, write, version bump
 * and audit log together — instead of an interactive transaction with
 * many round trips. Returns null for actions without a fast path.
 */
async function fastControl(ctx: CommitteeContext, a: ControlAction, actor: string): Promise<ActionResult | null> {
  const cid = ctx.committee.id;

  switch (a.action) {
    case "acceptRequest":
    case "declineRequest":
      await fastReviewRequest(cid, a.entryId, a.action === "acceptRequest");
      return { ok: true };
    case "removeSpeaker":
      await fastRemoveSpeaker(cid, a.entryId);
      return { ok: true };
    case "addSpeaker":
      await fastAddSpeaker({ committeeId: cid, participantId: a.participantId, list: a.list, status: "QUEUED", byDelegate: false });
      return { ok: true };
    case "nextSpeaker":
      return fastNextSpeaker(cid, a.list, actor);
    case "endSpeaker":
      return fastEndSpeaker(cid, a.list, actor);
    case "recordBallot":
      return fastBallot({ committeeId: cid, participantId: a.participantId, choice: a.choice, actor, byDelegate: false });
  }

  if (a.action === "attendance") {
    const rows = await db.$queryRaw<{ c: number; p: number; n: number }[]>`
      WITH c AS (
        SELECT id, "currentSessionId" AS s FROM "LcCommittee"
         WHERE id = ${cid} AND "currentSessionId" IS NOT NULL AND status <> 'ADJOURNED'
      ), p AS (
        SELECT id FROM "LcParticipant"
         WHERE id = ${a.participantId} AND "committeeId" = ${cid} AND eligibility <> 'EXCLUDED'
      ), up AS (
        INSERT INTO "LcAttendance" (id, "sessionId", "participantId", status, "markedBy", "markedAt")
        SELECT ${randomUUID()}, c.s, p.id, ${a.status}::"LcAttendanceStatus", ${actor}, ${NOW_UTC} FROM c, p
        ON CONFLICT ("sessionId", "participantId")
          DO UPDATE SET status = EXCLUDED.status, "markedBy" = EXCLUDED."markedBy", "markedAt" = EXCLUDED."markedAt"
        RETURNING 1
      ), b AS (
        UPDATE "LcCommittee" SET "liveVersion" = "liveVersion" + 1
         WHERE id = ${cid} AND EXISTS (SELECT 1 FROM up) RETURNING 1
      )
      SELECT (SELECT count(*) FROM c)::int AS c, (SELECT count(*) FROM p)::int AS p, (SELECT count(*) FROM b)::int AS n`;
    const r = rows[0];
    if (!r.c) throw conflict("Start a committee session first.");
    if (!r.p) throw notFound("Delegate in this committee");
    return { ok: true };
  }

  if (a.action === "attendanceAll") {
    const onConflict = a.onlyUnmarked
      ? Prisma.sql`DO NOTHING`
      : Prisma.sql`DO UPDATE SET status = EXCLUDED.status, "markedBy" = EXCLUDED."markedBy", "markedAt" = EXCLUDED."markedAt"`;
    const label = a.status === "PRESENT" ? "present" : "absent";
    const rows = await db.$queryRaw<{ c: number; n: number }[]>`
      WITH c AS (
        SELECT id, "conferenceId", "currentSessionId" AS s FROM "LcCommittee"
         WHERE id = ${cid} AND "currentSessionId" IS NOT NULL AND status <> 'ADJOURNED'
      ), ins AS (
        INSERT INTO "LcAttendance" (id, "sessionId", "participantId", status, "markedBy", "markedAt")
        SELECT gen_random_uuid()::text, c.s, p.id, ${a.status}::"LcAttendanceStatus", ${actor}, ${NOW_UTC}
          FROM c JOIN "LcParticipant" p ON p."committeeId" = c.id AND p.eligibility <> 'EXCLUDED'
        ON CONFLICT ("sessionId", "participantId") ${onConflict}
        RETURNING 1
      ), b AS (
        UPDATE "LcCommittee" SET "liveVersion" = "liveVersion" + 1 WHERE id IN (SELECT id FROM c) RETURNING 1
      ), l AS (
        INSERT INTO "LcActivity" (id, "conferenceId", "committeeId", actor, type, message, "createdAt")
        SELECT gen_random_uuid()::text, c."conferenceId", c.id, ${actor}, 'ROLL_CALL',
               'Marked ' || (SELECT count(*) FROM ins) || ' delegate(s) ' || ${label}, ${NOW_UTC}
          FROM c RETURNING 1
      )
      SELECT (SELECT count(*) FROM c)::int AS c, (SELECT count(*) FROM ins)::int AS n,
             (SELECT count(*) FROM b)::int AS b, (SELECT count(*) FROM l)::int AS l`;
    if (!rows[0].c) throw conflict("Start a committee session first.");
    return { ok: true, message: `Marked ${rows[0].n} delegate(s) ${label}.` };
  }

  if (a.action === "timer" && (a.op === "start" || a.op === "pause" || a.op === "reset")) {
    const set =
      a.op === "start"
        ? Prisma.sql`"startedAt" = ${NOW_UTC}`
        : a.op === "pause"
          ? Prisma.sql`"accumulatedMs" = "accumulatedMs" + round(extract(epoch FROM (${NOW_UTC} - "startedAt")) * 1000)::int, "startedAt" = NULL`
          : Prisma.sql`"accumulatedMs" = 0, "startedAt" = NULL`;
    const guard =
      a.op === "start"
        ? Prisma.sql`AND "startedAt" IS NULL AND "durationMs" > 0`
        : a.op === "pause"
          ? Prisma.sql`AND "startedAt" IS NOT NULL`
          : Prisma.empty;
    const rows = await db.$queryRaw<{ c: number; t: number; exists_: number }[]>`
      WITH c AS (
        SELECT id FROM "LcCommittee" WHERE id = ${cid} AND status <> 'ADJOURNED'
      ), t AS (
        UPDATE "LcTimer" SET ${set}
         WHERE "committeeId" IN (SELECT id FROM c) AND kind = ${a.kind}::"LcTimerKind" ${guard}
        RETURNING 1
      ), b AS (
        UPDATE "LcCommittee" SET "liveVersion" = "liveVersion" + 1
         WHERE id IN (SELECT id FROM c) AND EXISTS (SELECT 1 FROM t) RETURNING 1
      )
      SELECT (SELECT count(*) FROM c)::int AS c, (SELECT count(*) FROM t)::int AS t,
             (SELECT count(*) FROM "LcTimer" WHERE "committeeId" = ${cid} AND kind = ${a.kind}::"LcTimerKind")::int AS exists_`;
    const r = rows[0];
    if (!r.c) throw conflict("This committee is adjourned. An Organizer can reopen it from committee settings.");
    if (a.op === "start" && !r.exists_) throw badRequest("Set the timer duration first.");
    return { ok: true };
  }

  return null;
}

async function control(tx: Tx, c: LcCommittee, a: ControlAction, actor: string): Promise<ActionResult> {
  switch (a.action) {
    // ── Session ──
    case "startSession": {
      if (c.currentSessionId) throw conflict("A session is already in progress.");
      const last = await tx.lcCommitteeSession.findFirst({ where: { committeeId: c.id }, orderBy: { number: "desc" } });
      const number = (last?.number ?? 0) + 1;
      const s = await tx.lcCommitteeSession.create({
        data: { committeeId: c.id, number, title: a.title?.trim() || null },
      });
      await tx.lcCommittee.update({
        where: { id: c.id },
        data: { currentSessionId: s.id, status: "IN_SESSION", liveMode: "ROLL_CALL" },
      });
      await log(tx, c, actor, "SESSION_START", `Session ${number} started${s.title ? `: ${s.title}` : ""}`);
      return { ok: true, message: `Session ${number} started. Take roll call.` };
    }
    case "endSession": {
      const sessionId = requireSession(c);
      if (c.activeVoteId) throw conflict("Close or cancel the active vote before ending the session.");
      if (c.activeCaucusId) await endCaucus(tx, c, actor);
      await finishCurrentSpeaker(tx, c.id, null);
      await tx.lcSpeakerEntry.updateMany({
        where: { committeeId: c.id, status: "REQUESTED" },
        data: { status: "DECLINED" },
      });
      await tx.lcTimer.updateMany({ where: { committeeId: c.id }, data: { startedAt: null, accumulatedMs: 0 } });
      const s = await tx.lcCommitteeSession.update({ where: { id: sessionId }, data: { endedAt: new Date() } });
      await tx.lcCommittee.update({
        where: { id: c.id },
        data: { currentSessionId: null, activeCaucusId: null, liveMode: "IDLE", status: "READY" },
      });
      await log(tx, c, actor, "SESSION_END", `Session ${s.number} ended`);
      return { ok: true, message: `Session ${s.number} ended.` };
    }
    case "setMode": {
      requireSession(c);
      if (c.activeVoteId) throw conflict("A vote is in progress. Close or cancel it first.");
      if (c.activeCaucusId) throw conflict("End the active caucus first.");
      await tx.lcCommittee.update({ where: { id: c.id }, data: { liveMode: a.mode } });
      if (a.mode === "SUSPENDED") {
        await timerOp(tx, c.id, "SPEAKER", "pause");
      }
      await log(tx, c, actor, "MODE", `Committee mode set to ${a.mode.replace("_", " ").toLowerCase()}`);
      return { ok: true };
    }

    // ── Attendance ──
    case "attendance": {
      const sessionId = requireSession(c);
      const p = await member(tx, c, a.participantId);
      await tx.lcAttendance.upsert({
        where: { sessionId_participantId: { sessionId, participantId: p.id } },
        update: { status: a.status, markedBy: actor, markedAt: new Date() },
        create: { sessionId, participantId: p.id, status: a.status, markedBy: actor },
      });
      return { ok: true };
    }
    case "attendanceAll": {
      const sessionId = requireSession(c);
      const members = await tx.lcParticipant.findMany({
        where: { committeeId: c.id, eligibility: { not: "EXCLUDED" } },
      });
      const existing = new Set(
        (await tx.lcAttendance.findMany({ where: { sessionId } })).map((x) => x.participantId)
      );
      let n = 0;
      for (const m of members) {
        if (a.onlyUnmarked && existing.has(m.id)) continue;
        await tx.lcAttendance.upsert({
          where: { sessionId_participantId: { sessionId, participantId: m.id } },
          update: { status: a.status, markedBy: actor, markedAt: new Date() },
          create: { sessionId, participantId: m.id, status: a.status, markedBy: actor },
        });
        n++;
      }
      await log(tx, c, actor, "ROLL_CALL", `Marked ${n} delegate(s) ${a.status.toLowerCase()}`);
      return { ok: true };
    }

    // ── Speakers ──
    case "addSpeaker": {
      requireSession(c);
      await addToList(tx, c, a.participantId, a.list, "QUEUED");
      return { ok: true };
    }
    case "removeSpeaker": {
      const e = await tx.lcSpeakerEntry.findFirst({ where: { id: a.entryId, committeeId: c.id } });
      if (!e) throw notFound("Speaker entry");
      if (!["QUEUED", "REQUESTED"].includes(e.status)) throw conflict("Only queued speakers can be removed.");
      await tx.lcSpeakerEntry.update({ where: { id: e.id }, data: { status: "REMOVED" } });
      return { ok: true };
    }
    case "moveSpeaker": {
      const e = await tx.lcSpeakerEntry.findFirst({ where: { id: a.entryId, committeeId: c.id, status: "QUEUED" } });
      if (!e) throw notFound("Queued speaker");
      const queue = await tx.lcSpeakerEntry.findMany({
        where: { committeeId: c.id, caucusId: e.caucusId, status: "QUEUED" },
        orderBy: [{ position: "asc" }, { createdAt: "asc" }],
      });
      const idx = queue.findIndex((q) => q.id === e.id);
      const order = [...queue];
      if (a.direction === "top") {
        order.splice(idx, 1);
        order.unshift(e);
      } else {
        const swap = a.direction === "up" ? idx - 1 : idx + 1;
        if (swap < 0 || swap >= order.length) return { ok: true };
        [order[idx], order[swap]] = [order[swap], order[idx]];
      }
      for (let i = 0; i < order.length; i++) {
        if (order[i].position !== i + 1) {
          await tx.lcSpeakerEntry.update({ where: { id: order[i].id }, data: { position: i + 1 } });
        }
      }
      return { ok: true };
    }
    case "acceptRequest":
    case "declineRequest": {
      const e = await tx.lcSpeakerEntry.findFirst({ where: { id: a.entryId, committeeId: c.id, status: "REQUESTED" } });
      if (!e) throw notFound("Speaking request");
      if (a.action === "acceptRequest") {
        if (e.caucusId && e.caucusId !== c.activeCaucusId) throw conflict("That caucus has ended.");
        await tx.lcSpeakerEntry.update({
          where: { id: e.id },
          data: { status: "QUEUED", position: await nextPosition(tx, c.id, e.caucusId) },
        });
      } else {
        await tx.lcSpeakerEntry.update({ where: { id: e.id }, data: { status: "DECLINED" } });
      }
      return { ok: true };
    }
    case "nextSpeaker": {
      requireSession(c);
      if (c.activeVoteId) throw conflict("A vote is in progress.");
      let caucusId: string | null = null;
      let seconds = c.defaultSpeakingTimeSec;
      if (a.list === "CAUCUS") {
        if (!c.activeCaucusId) throw conflict("There is no active caucus.");
        const caucus = await tx.lcCaucus.findUniqueOrThrow({ where: { id: c.activeCaucusId } });
        if (!caucus.moderated) throw conflict("Unmoderated caucuses have no speakers.");
        caucusId = caucus.id;
        seconds = caucus.speakingTimeSec ?? seconds;
      } else if (c.activeCaucusId) {
        throw conflict("End the caucus before returning to the General Speakers' List.");
      }
      const finished = await finishCurrentSpeaker(tx, c.id, caucusId);
      if (finished) {
        const p = await tx.lcParticipant.findUnique({ where: { id: finished.participantId } });
        if (p) await log(tx, c, actor, "SPEAKER_DONE", `${who(p)} finished speaking (${a.list === "GSL" ? "GSL" : "moderated caucus"})`);
      }
      const next = await tx.lcSpeakerEntry.findFirst({
        where: { committeeId: c.id, caucusId, status: "QUEUED" },
        orderBy: [{ position: "asc" }, { createdAt: "asc" }],
      });
      if (!next) {
        await setTimer(tx, c.id, "SPEAKER", { durationMs: seconds * 1000, run: false });
        return { ok: true, message: "The speakers' list is empty." };
      }
      const p = await tx.lcParticipant.findUniqueOrThrow({ where: { id: next.participantId } });
      await tx.lcSpeakerEntry.update({ where: { id: next.id }, data: { status: "SPEAKING", startedAt: new Date() } });
      await setTimer(tx, c.id, "SPEAKER", { durationMs: seconds * 1000, label: who(p), run: true });
      if (a.list === "GSL" && c.liveMode !== "GSL") {
        await tx.lcCommittee.update({ where: { id: c.id }, data: { liveMode: "GSL" } });
      }
      return { ok: true, message: `${who(p)} has the floor.` };
    }
    case "endSpeaker": {
      const caucusId = a.list === "CAUCUS" ? c.activeCaucusId : null;
      const finished = await finishCurrentSpeaker(tx, c.id, caucusId);
      await timerOp(tx, c.id, "SPEAKER", "pause");
      if (finished) {
        const p = await tx.lcParticipant.findUnique({ where: { id: finished.participantId } });
        if (p) await log(tx, c, actor, "SPEAKER_DONE", `${who(p)} finished speaking`);
      }
      return { ok: true };
    }
    case "setSpeakingTime": {
      await tx.lcCommittee.update({ where: { id: c.id }, data: { defaultSpeakingTimeSec: a.seconds } });
      await log(tx, c, actor, "SPEAKING_TIME", `GSL speaking time set to ${a.seconds}s`);
      return { ok: true };
    }

    // ── Timers ──
    case "timer": {
      if (a.op === "set") {
        if (!a.seconds || a.seconds < 1) throw badRequest("Enter a duration.");
        await setTimer(tx, c.id, a.kind, { durationMs: a.seconds * 1000, label: a.label, run: false });
      } else if (a.op === "add") {
        await timerOp(tx, c.id, a.kind, "add", a.seconds ?? 30);
        if (a.kind === "CAUCUS" && c.activeCaucusId) {
          await tx.lcCaucus.update({
            where: { id: c.activeCaucusId },
            data: { totalDurationSec: { increment: a.seconds ?? 30 } },
          });
        }
      } else {
        await timerOp(tx, c.id, a.kind, a.op);
      }
      return { ok: true };
    }

    // ── Caucus ──
    case "startCaucus": {
      requireSession(c);
      if (c.activeCaucusId) throw conflict("A caucus is already in progress.");
      if (c.activeVoteId) throw conflict("A vote is in progress.");
      if (a.moderated && (!a.speakingSec || a.speakingSec < 10)) {
        throw badRequest("Moderated caucuses need an individual speaking time of at least 10 seconds.");
      }
      if (a.moderated && a.speakingSec! > a.totalSec) {
        throw badRequest("Individual speaking time cannot exceed the total caucus time.");
      }
      if (a.motionId) {
        const m = await tx.lcMotion.findFirst({ where: { id: a.motionId, committeeId: c.id } });
        if (!m) throw notFound("Motion");
        if (m.status !== "PASSED") throw conflict("Only a passed motion can be enacted.");
        const already = await tx.lcCaucus.findFirst({ where: { motionId: m.id }, select: { id: true } });
        if (already) throw conflict("This motion has already been enacted.");
      }
      // Pause GSL speaker if one has the floor.
      await finishCurrentSpeaker(tx, c.id, null);
      const caucus = await tx.lcCaucus.create({
        data: {
          committeeId: c.id,
          moderated: a.moderated,
          topic: a.topic?.trim() || null,
          totalDurationSec: a.totalSec,
          speakingTimeSec: a.moderated ? a.speakingSec : null,
          motionId: a.motionId ?? null,
        },
      });
      await tx.lcCommittee.update({
        where: { id: c.id },
        data: { activeCaucusId: caucus.id, liveMode: a.moderated ? "MODERATED_CAUCUS" : "UNMODERATED_CAUCUS" },
      });
      await setTimers(tx, c.id, [
        { kind: "CAUCUS", durationMs: a.totalSec * 1000, label: a.moderated ? "Moderated caucus" : "Unmoderated caucus", run: true },
        { kind: "SPEAKER", durationMs: (a.moderated ? a.speakingSec! : c.defaultSpeakingTimeSec) * 1000, run: false },
      ]);
      await log(
        tx, c, actor, "CAUCUS_START",
        `${a.moderated ? "Moderated" : "Unmoderated"} caucus started (${fmtDur(a.totalSec)}${a.moderated ? `, ${a.speakingSec}s per speaker` : ""})${a.topic ? `: ${a.topic}` : ""}`
      );
      return { ok: true };
    }
    case "extendCaucus": {
      if (!c.activeCaucusId) throw conflict("There is no active caucus.");
      await tx.lcCaucus.update({ where: { id: c.activeCaucusId }, data: { totalDurationSec: { increment: a.seconds } } });
      await timerOp(tx, c.id, "CAUCUS", "add", a.seconds);
      await log(tx, c, actor, "CAUCUS_EXTEND", `Caucus extended by ${fmtDur(a.seconds)}`);
      return { ok: true };
    }
    case "endCaucus": {
      if (!c.activeCaucusId) throw conflict("There is no active caucus.");
      if (c.activeVoteId) throw conflict("A vote is in progress.");
      await endCaucus(tx, c, actor);
      return { ok: true };
    }

    // ── Motions ──
    case "recordMotion": {
      requireSession(c);
      if (a.proposerId) await member(tx, c, a.proposerId);
      validateMotion(a.type, a.totalSec ?? null, a.speakingSec ?? null);
      const m = await tx.lcMotion.create({
        data: {
          committeeId: c.id,
          type: a.type,
          topic: a.topic?.trim() || null,
          totalDurationSec: a.totalSec ?? null,
          speakingTimeSec: a.speakingSec ?? null,
          details: a.details?.trim() || null,
          proposerId: a.proposerId ?? null,
          submittedBy: actor,
          fromDelegate: false,
          status: "PENDING",
        },
      });
      await log(tx, c, actor, "MOTION", `Motion recorded: ${motionLabel(m)}`);
      return { ok: true, motionId: m.id };
    }
    case "entertainMotion": {
      const m = await openMotion(tx, c, a.motionId, ["SUBMITTED"]);
      await tx.lcMotion.update({ where: { id: m.id }, data: { status: "PENDING" } });
      await log(tx, c, actor, "MOTION", `Motion entertained: ${motionLabel(m)}`);
      return { ok: true };
    }
    case "ruleMotion": {
      const m = await openMotion(tx, c, a.motionId, ["SUBMITTED", "PENDING"]);
      await tx.lcMotion.update({
        where: { id: m.id },
        data: { status: "REJECTED", ruling: a.ruling?.trim() || "Ruled out of order", resolvedAt: new Date() },
      });
      await log(tx, c, actor, "MOTION", `Motion ruled out of order: ${motionLabel(m)}`);
      return { ok: true };
    }
    case "resolveMotion": {
      const m = await openMotion(tx, c, a.motionId, ["SUBMITTED", "PENDING"]);
      await tx.lcMotion.update({ where: { id: m.id }, data: { status: a.outcome, resolvedAt: new Date() } });
      if (a.outcome === "PASSED") await applyPassedMotion(tx, c, m, actor);
      await log(tx, c, actor, "MOTION", `Motion ${a.outcome.toLowerCase()} (without recorded vote): ${motionLabel(m)}`);
      return { ok: true };
    }
    case "clearMotions": {
      const r = await tx.lcMotion.updateMany({
        where: { committeeId: c.id, status: { in: ["SUBMITTED", "PENDING"] } },
        data: { status: "REJECTED", ruling: "Cleared by the Chair", resolvedAt: new Date() },
      });
      if (r.count) await log(tx, c, actor, "MOTION", `Cleared ${r.count} pending motion(s)`);
      return { ok: true };
    }

    // ── Voting ──
    case "openVote": {
      requireSession(c);
      if (c.activeVoteId) throw conflict("Another vote is already open.");
      const eligible = await eligibleVoters(tx, c);
      if (!eligible.length) {
        throw conflict("No delegates are marked present. Complete roll call before voting.");
      }
      let motion: LcMotion | null = null;
      if (a.motionId) {
        motion = await openMotion(tx, c, a.motionId, ["SUBMITTED", "PENDING"]);
      }
      if (a.documentId) {
        const d = await tx.lcDocument.findFirst({ where: { id: a.documentId, committeeId: c.id } });
        if (!d) throw notFound("Document");
      }
      const type = motion ? "PROCEDURAL" : a.type;
      const vote = await tx.lcVote.create({
        data: {
          committeeId: c.id,
          title: a.title.trim() || (motion ? motionLabel(motion) : "Vote"),
          type,
          threshold: a.threshold,
          allowAbstain: type === "SUBSTANTIVE" && c.substantiveAbstain,
          applyVeto: type === "SUBSTANTIVE" && !!a.applyVeto && c.vetoPortfolios.length > 0,
          motionId: motion?.id ?? null,
          documentId: a.documentId ?? null,
          eligibleIds: eligible,
          openedBy: actor,
        },
      });
      if (motion) await tx.lcMotion.update({ where: { id: motion.id }, data: { status: "VOTING", voteId: vote.id } });
      await tx.lcCommittee.update({ where: { id: c.id }, data: { activeVoteId: vote.id, liveMode: "VOTING" } });
      await timerOp(tx, c.id, "SPEAKER", "pause");
      await log(tx, c, actor, "VOTE_OPEN", `${type === "PROCEDURAL" ? "Procedural" : "Substantive"} vote opened: ${vote.title} (${eligible.length} eligible)`);
      return { ok: true, voteId: vote.id };
    }
    case "recordBallot": {
      if (!c.activeVoteId) throw conflict("No vote is open.");
      const vote = await tx.lcVote.findUniqueOrThrow({ where: { id: c.activeVoteId } });
      await castBallot(tx, c, vote, a.participantId, a.choice, actor);
      return { ok: true };
    }
    case "closeVote": {
      if (!c.activeVoteId) throw conflict("No vote is open.");
      const vote = await tx.lcVote.findUniqueOrThrow({ where: { id: c.activeVoteId } });
      const { tally, vetoNo } = await tallyVote(tx, c, vote.id);
      const outcome = computeOutcome(vote, tally, vetoNo);
      await tx.lcVote.update({
        where: { id: vote.id },
        data: { status: "CLOSED", outcome, closedAt: new Date(), ...tally },
      });
      if (vote.motionId) {
        const passed = outcome === "PASSED";
        const m = await tx.lcMotion.update({
          where: { id: vote.motionId },
          data: { status: passed ? "PASSED" : "FAILED", resolvedAt: new Date() },
        });
        if (passed) await applyPassedMotion(tx, c, m, actor);
      }
      if (vote.documentId) {
        await tx.lcDocument.update({
          where: { id: vote.documentId },
          data: { status: outcome === "PASSED" ? "PASSED" : "FAILED" },
        });
      }
      // Back to the previous mode unless a passed motion just changed it (e.g. suspended).
      await restoreModeAfterVote(tx, c, true);
      await log(
        tx, c, actor, "VOTE_CLOSE",
        `Vote closed — ${vote.title}: ${outcome} (Yes ${tally.yes}, No ${tally.no}, Abstain ${tally.abstain}; ${vote.eligibleIds.length - tally.yes - tally.no - tally.abstain} did not vote)`
      );
      return { ok: true, outcome, ...tally };
    }
    case "cancelVote": {
      if (!c.activeVoteId) throw conflict("No vote is open.");
      const vote = await tx.lcVote.update({
        where: { id: c.activeVoteId },
        data: { status: "CANCELLED", closedAt: new Date() },
      });
      if (vote.motionId) {
        await tx.lcMotion.update({ where: { id: vote.motionId }, data: { status: "PENDING", voteId: null } });
      }
      await restoreModeAfterVote(tx, c);
      await log(tx, c, actor, "VOTE_CANCEL", `Vote cancelled: ${vote.title}`);
      return { ok: true };
    }
    case "notice": {
      await tx.lcCommittee.update({ where: { id: c.id }, data: { notice: a.text?.trim() || null } });
      if (a.text?.trim()) await log(tx, c, actor, "NOTICE", `Notice posted: ${a.text.trim()}`);
      return { ok: true };
    }
  }
}

async function endCaucus(tx: Tx, c: LcCommittee, actor: string) {
  const caucusId = c.activeCaucusId!;
  await finishCurrentSpeaker(tx, c.id, caucusId);
  await tx.lcSpeakerEntry.updateMany({
    where: { caucusId, status: { in: ["QUEUED", "REQUESTED"] } },
    data: { status: "REMOVED" },
  });
  const caucus = await tx.lcCaucus.update({ where: { id: caucusId }, data: { endedAt: new Date() } });
  await setTimers(tx, c.id, [
    { kind: "SPEAKER", durationMs: c.defaultSpeakingTimeSec * 1000, run: false },
    { kind: "CAUCUS", durationMs: 0, run: false },
  ]);
  await tx.lcCommittee.update({
    where: { id: c.id },
    data: { activeCaucusId: null, liveMode: c.currentSessionId ? "GSL" : "IDLE" },
  });
  await log(tx, c, actor, "CAUCUS_END", `${caucus.moderated ? "Moderated" : "Unmoderated"} caucus ended`);
}

async function openMotion(tx: Tx, c: LcCommittee, motionId: string, allowed: string[]) {
  const m = await tx.lcMotion.findFirst({ where: { id: motionId, committeeId: c.id } });
  if (!m) throw notFound("Motion");
  if (!allowed.includes(m.status)) throw conflict(`This motion is ${m.status.toLowerCase()}.`);
  return m;
}

export function validateMotion(type: LcMotionType, totalSec: number | null, speakingSec: number | null) {
  if (type === "MODERATED_CAUCUS") {
    if (!totalSec || !speakingSec) throw badRequest("A moderated caucus motion needs a total time and a speaking time.");
    if (speakingSec > totalSec) throw badRequest("Speaking time cannot exceed the total caucus time.");
  }
  if ((type === "UNMODERATED_CAUCUS" || type === "EXTEND_CAUCUS") && !totalSec) {
    throw badRequest("This motion needs a duration.");
  }
  if (type === "SET_SPEAKING_TIME" && !speakingSec) throw badRequest("Specify the proposed speaking time.");
}

const MOTION_NAMES: Record<LcMotionType, string> = {
  MODERATED_CAUCUS: "Moderated caucus",
  UNMODERATED_CAUCUS: "Unmoderated caucus",
  OPEN_GSL: "Open the General Speakers' List",
  SET_SPEAKING_TIME: "Set speaking time",
  EXTEND_CAUCUS: "Extend caucus",
  INTRODUCE_DOCUMENT: "Introduce document",
  CLOSE_DEBATE: "Close debate",
  SUSPEND_MEETING: "Suspend meeting",
  ADJOURN_MEETING: "Adjourn meeting",
  OTHER: "Other motion",
};

export function motionLabel(m: Pick<LcMotion, "type" | "topic" | "totalDurationSec" | "speakingTimeSec">) {
  const parts = [MOTION_NAMES[m.type]];
  if (m.totalDurationSec) parts.push(fmtDur(m.totalDurationSec));
  if (m.speakingTimeSec) parts.push(`${m.speakingTimeSec}s per speaker`);
  let s = parts.join(", ");
  if (m.topic) s += ` — ${m.topic}`;
  return s;
}

export function fmtDur(sec: number) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m ? (s ? `${m}m ${s}s` : `${m} min`) : `${s}s`;
}

async function castBallot(
  tx: Tx,
  c: LcCommittee,
  vote: LcVote,
  participantId: string,
  choice: LcBallotChoice | null,
  actor: string
) {
  if (vote.status !== "OPEN") throw conflict("This vote is closed.");
  if (!vote.eligibleIds.includes(participantId)) {
    throw forbidden("This delegate is not eligible to vote in this vote.");
  }
  if (choice === null) {
    await tx.lcBallot.deleteMany({ where: { voteId: vote.id, participantId } });
    return;
  }
  if (choice === "ABSTAIN") {
    if (!vote.allowAbstain) throw badRequest("Abstentions are not permitted in this vote.");
    const att = c.currentSessionId
      ? await tx.lcAttendance.findUnique({
          where: { sessionId_participantId: { sessionId: c.currentSessionId, participantId } },
        })
      : null;
    if (att?.status === "PRESENT_AND_VOTING") {
      throw badRequest("Delegates marked Present and Voting cannot abstain on substantive votes.");
    }
  }
  await tx.lcBallot.upsert({
    where: { voteId_participantId: { voteId: vote.id, participantId } },
    update: { choice, recordedBy: actor, castAt: new Date() },
    create: { voteId: vote.id, participantId, choice, recordedBy: actor },
  });
}

// ─── Delegate actions ──────────────────────────────────────────────

export type DelegateAction =
  | { action: "requestSpeak"; list: "GSL" | "CAUCUS"; note?: string | null }
  | { action: "withdrawSpeak"; entryId: string }
  | { action: "submitMotion"; type: LcMotionType; topic?: string | null; totalSec?: number | null; speakingSec?: number | null; details?: string | null }
  | { action: "withdrawMotion"; motionId: string }
  | { action: "vote"; choice: LcBallotChoice };

export async function runDelegateAction(ctx: CommitteeContext, a: DelegateAction): Promise<ActionResult> {
  const me = ctx.delegate;
  if (!me) throw forbidden("Only delegates of this committee can do this.");
  const actor = ctx.access.user.email;

  // Frequent delegate actions: one SQL statement each (re-validated in the database).
  if (a.action === "requestSpeak") {
    await fastAddSpeaker({ committeeId: ctx.committee.id, participantId: me.id, list: a.list, status: "REQUESTED", note: a.note, byDelegate: true });
    return { ok: true, message: "Request sent to the Chair." };
  }
  if (a.action === "withdrawSpeak") {
    await fastWithdrawSpeak(ctx.committee.id, me.id, a.entryId);
    return { ok: true };
  }
  if (a.action === "vote") {
    return fastBallot({ committeeId: ctx.committee.id, participantId: me.id, choice: a.choice, actor, byDelegate: true });
  }
  return db.$transaction(
    async (tx) => {
      const c = await lock(tx, ctx.committee.id);
      const fresh = await tx.lcParticipant.findUnique({ where: { id: me.id } });
      if (!fresh || fresh.committeeId !== c.id || fresh.eligibility === "EXCLUDED") {
        throw forbidden("You are no longer allocated to this committee.");
      }
      if (fresh.category === "PRESS") {
        throw forbidden("Press participants observe proceedings and cannot take part in debate or voting.");
      }
      let result: ActionResult = { ok: true };
      switch (a.action) {
        case "submitMotion": {
          requireSession(c);
          validateMotion(a.type, a.totalSec ?? null, a.speakingSec ?? null);
          const mine = await tx.lcMotion.count({
            where: { committeeId: c.id, proposerId: me.id, status: "SUBMITTED" },
          });
          if (mine >= 3) throw conflict("You already have 3 motions awaiting the Chair. Withdraw one first.");
          const m = await tx.lcMotion.create({
            data: {
              committeeId: c.id,
              type: a.type,
              topic: a.topic?.trim() || null,
              totalDurationSec: a.totalSec ?? null,
              speakingTimeSec: a.speakingSec ?? null,
              details: a.details?.trim() || null,
              proposerId: me.id,
              submittedBy: actor,
              fromDelegate: true,
              status: "SUBMITTED",
            },
          });
          await log(tx, c, actor, "MOTION_SUBMITTED", `${who(fresh)} submitted a motion: ${motionLabel(m)}`);
          result = { ok: true, message: "Motion submitted to the Chair." };
          break;
        }
        case "withdrawMotion": {
          const m = await tx.lcMotion.findFirst({
            where: { id: a.motionId, committeeId: c.id, proposerId: me.id, status: { in: ["SUBMITTED", "PENDING"] } },
          });
          if (!m) throw notFound("Your open motion");
          await tx.lcMotion.update({ where: { id: m.id }, data: { status: "WITHDRAWN", resolvedAt: new Date() } });
          await log(tx, c, actor, "MOTION", `${who(fresh)} withdrew a motion: ${motionLabel(m)}`);
          break;
        }
      }
      return result; // liveVersion already bumped by lock()
    },
    { timeout: 20000, maxWait: 10000 }
  );
}
