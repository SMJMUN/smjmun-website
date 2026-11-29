import { db } from "@/lib/db";
import { motionLabel } from "./live";
import { fullName } from "./organizer";

export async function getCommitteeReport(committeeId: string) {
  const committee = await db.lcCommittee.findUniqueOrThrow({
    where: { id: committeeId },
    include: { conference: { select: { id: true, title: true } } },
  });
  const [members, sessions, speakers, motions, votes, documents, caucuses, issues] = await Promise.all([
    db.lcParticipant.findMany({ where: { committeeId }, orderBy: [{ portfolio: "asc" }, { lastName: "asc" }] }),
    db.lcCommitteeSession.findMany({
      where: { committeeId },
      include: { attendance: true },
      orderBy: { number: "asc" },
    }),
    db.lcSpeakerEntry.findMany({ where: { committeeId, status: "SPOKEN" } }),
    db.lcMotion.findMany({ where: { committeeId }, orderBy: { createdAt: "asc" } }),
    db.lcVote.findMany({ where: { committeeId }, orderBy: { openedAt: "asc" } }),
    db.lcDocument.findMany({
      where: { committeeId },
      select: { id: true, title: true, type: true, status: true, participantId: true, createdAt: true },
      orderBy: { createdAt: "asc" },
    }),
    db.lcCaucus.findMany({ where: { committeeId }, orderBy: { startedAt: "asc" } }),
    db.lcIssue.findMany({ where: { committeeId }, orderBy: { createdAt: "asc" } }),
  ]);

  // Participants that spoke/voted but later left the committee still appear in history.
  const knownIds = new Set(members.map((m) => m.id));
  const extraIds = new Set<string>();
  for (const s of speakers) if (!knownIds.has(s.participantId)) extraIds.add(s.participantId);
  for (const ss of sessions) for (const a of ss.attendance) if (!knownIds.has(a.participantId)) extraIds.add(a.participantId);
  const former = extraIds.size
    ? await db.lcParticipant.findMany({ where: { id: { in: [...extraIds] } } })
    : [];
  const everyone = [...members, ...former];
  const label = (id: string | null) => {
    if (!id) return "Chair";
    const p = everyone.find((x) => x.id === id);
    return p ? (p.portfolio ?? fullName(p)) : "Unknown";
  };

  const participation = everyone.map((p) => {
    const turns = speakers.filter((s) => s.participantId === p.id);
    const att = sessions.map((s) => s.attendance.find((a) => a.participantId === p.id)?.status ?? null);
    const present = att.filter((a) => a === "PRESENT" || a === "PRESENT_AND_VOTING").length;
    return {
      participantId: p.id,
      name: fullName(p),
      portfolio: p.portfolio,
      institution: p.institution,
      category: p.category,
      current: knownIds.has(p.id),
      attendance: att,
      sessionsPresent: present,
      attendanceRate: sessions.length ? Math.round((present / sessions.length) * 100) : null,
      gslSpeeches: turns.filter((t) => !t.caucusId).length,
      caucusSpeeches: turns.filter((t) => t.caucusId).length,
      speakingSec: turns.reduce((a, t) => a + (t.durationSec ?? 0), 0),
      motionsProposed: motions.filter((m) => m.proposerId === p.id).length,
      motionsPassed: motions.filter((m) => m.proposerId === p.id && m.status === "PASSED").length,
      documents: documents.filter((d) => d.participantId === p.id).length,
    };
  });

  return {
    committee: {
      id: committee.id,
      name: committee.name,
      agenda: committee.agenda,
      conferenceId: committee.conference.id,
      conferenceTitle: committee.conference.title,
      capacity: committee.capacity,
      status: committee.status,
    },
    totals: {
      delegates: members.length,
      sessions: sessions.length,
      speeches: speakers.length,
      speakingSec: speakers.reduce((a, s) => a + (s.durationSec ?? 0), 0),
      motions: motions.length,
      motionsPassed: motions.filter((m) => m.status === "PASSED").length,
      motionsFailed: motions.filter((m) => m.status === "FAILED").length,
      motionsRejected: motions.filter((m) => m.status === "REJECTED").length,
      votes: votes.filter((v) => v.status === "CLOSED").length,
      documents: documents.length,
      moderatedCaucuses: caucuses.filter((c) => c.moderated).length,
      unmoderatedCaucuses: caucuses.filter((c) => !c.moderated).length,
      openIssues: issues.filter((i) => !i.resolvedAt).length,
    },
    sessions: sessions.map((s) => ({
      number: s.number,
      title: s.title,
      startedAt: s.startedAt.toISOString(),
      endedAt: s.endedAt?.toISOString() ?? null,
      present: s.attendance.filter((a) => a.status === "PRESENT" || a.status === "PRESENT_AND_VOTING").length,
      absent: s.attendance.filter((a) => a.status === "ABSENT").length,
      excused: s.attendance.filter((a) => a.status === "EXCUSED").length,
      marked: s.attendance.length,
    })),
    participation,
    motions: motions.map((m) => ({
      id: m.id,
      label: motionLabel(m),
      proposer: label(m.proposerId),
      status: m.status,
      ruling: m.ruling,
      createdAt: m.createdAt.toISOString(),
    })),
    votes: votes.map((v) => ({
      id: v.id,
      title: v.title,
      type: v.type,
      threshold: v.threshold,
      status: v.status,
      outcome: v.outcome,
      yes: v.yes,
      no: v.no,
      abstain: v.abstain,
      eligible: v.eligibleIds.length,
      openedAt: v.openedAt.toISOString(),
    })),
    documents: documents.map((d) => ({ ...d, submittedBy: label(d.participantId), createdAt: d.createdAt.toISOString() })),
    caucuses: caucuses.map((c) => ({
      moderated: c.moderated,
      topic: c.topic,
      totalDurationSec: c.totalDurationSec,
      speakingTimeSec: c.speakingTimeSec,
      startedAt: c.startedAt.toISOString(),
      endedAt: c.endedAt?.toISOString() ?? null,
    })),
  };
}

export type CommitteeReport = Awaited<ReturnType<typeof getCommitteeReport>>;

// ─── CSV ───────────────────────────────────────────────────────────

function cell(v: unknown) {
  if (v === null || v === undefined) return "";
  let s = String(v);
  // Neutralise spreadsheet formula injection.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows: unknown[][]) {
  return "﻿" + rows.map((r) => r.map(cell).join(",")).join("\r\n");
}

export function csvResponse(name: string, rows: unknown[][]) {
  return new Response(toCsv(rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name.replace(/[^\w.-]+/g, "_")}"`,
      "Cache-Control": "private, no-store",
    },
  });
}

export async function allocationRows(conferenceId: string) {
  const participants = await db.lcParticipant.findMany({
    where: { conferenceId },
    include: { committee: { select: { name: true } } },
    orderBy: [{ committeeId: "asc" }, { portfolio: "asc" }, { lastName: "asc" }],
  });
  return [
    ["Name", "Email", "Phone", "Institution", "City", "Category", "Eligibility", "Registration status", "Registration ID", "Committee preference", "Committee", "Country / portfolio", "Review note"],
    ...participants.map((p) => [
      fullName(p), p.email, p.phone, p.institution, p.city, p.category, p.eligibility,
      p.registrationStatus, p.registrationId, p.committeePreference, p.committee?.name, p.portfolio,
      p.syncIssue ?? p.approvalNote,
    ]),
  ];
}

export function participationRows(r: CommitteeReport) {
  return [
    ["Committee", "Country / portfolio", "Name", "Institution", "Current member", "Sessions present", `of ${r.sessions.length}`, "Attendance %", "GSL speeches", "Caucus speeches", "Speaking time (s)", "Motions proposed", "Motions passed", "Documents"],
    ...r.participation.map((p) => [
      r.committee.name, p.portfolio, p.name, p.institution, p.current ? "Yes" : "No", p.sessionsPresent, r.sessions.length,
      p.attendanceRate, p.gslSpeeches, p.caucusSpeeches, p.speakingSec, p.motionsProposed, p.motionsPassed, p.documents,
    ]),
  ];
}
