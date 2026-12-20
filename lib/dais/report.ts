/**
 * SMJ Dais — derived records for the committee report, the per-delegate
 * "record" (why a delegation won or lost) and the awards table. Pure
 * functions over RoomState so the console, the printable report and the
 * organizer overview all show the same numbers.
 */
import { POINT_NAMES, pointText, scoreboard, seatName, yieldText, YIELD_NAMES } from "./derive";
import type { Amendment, Ballot, Doc, LogEntry, MotionType, RoomState, Seat, Segment } from "./types";

type SpeechE = Extract<LogEntry, { t: "speech" }>;
type MotionE = Extract<LogEntry, { t: "motion" }>;
type VoteE = Extract<LogEntry, { t: "vote" }>;
type RemarkE = Extract<LogEntry, { t: "remark" }>;

export const MODE_LABEL: Record<SpeechE["mode"], string> = {
  gsl: "GSL", mod: "Moderated caucus", tour: "Tour de table", cotw: "Consultation", rtr: "Right of reply", yield: "Yielded time", rights: "Explanation of vote",
};

export const OP_LABEL: Record<Amendment["op"], string> = { add: "Add", replace: "Replace", delete: "Delete" };
export const UNIT_LABEL: Record<Amendment["unit"], string> = { word: "word", line: "line", paragraph: "paragraph" };

export interface Remark {
  chair: string;
  text: string;
  ratings: { name: string; v: number }[];
}

export interface SpeechRow {
  id: string;
  mode: SpeechE["mode"];
  ms: number;
  allot: number | null;
  at: number;
  day: number;
  where: string; // segment title
  remarks: Remark[];
}

/** A debate segment opened by a motion where delegates could speak. */
export interface DebateRow {
  seg: Segment;
  motion: MotionE | null;
  type: MotionType | "gsl";
  day: number;
  speeches: SpeechE[];
}

const dayOf = (e: { day?: number }) => e.day ?? 1;

function remarksFor(s: RoomState, sp: string): Remark[] {
  const byChair = s.notes[sp];
  if (!byChair) return [];
  const factors = s.settings.points.quality.factors;
  return Object.entries(byChair)
    .filter(([, n]) => n.text.trim() || Object.values(n.r).some((v) => v > 0))
    .map(([chairId, n]) => ({
      chair: s.chairs.find((c) => c.id === chairId)?.name ?? (chairId === "org" ? "Secretariat General" : "Chair"),
      text: n.text.trim(),
      ratings: factors.filter((f) => (n.r[f.id] ?? 0) > 0).map((f) => ({ name: f.name, v: n.r[f.id] })),
    }));
}

/** Every caucus / tour / consultation that happened, with who spoke in it. */
export function debates(s: RoomState): DebateRow[] {
  const motions = new Map<string, MotionE>();
  for (const e of s.log) if (e.t === "motion") motions.set(e.id, e);
  const bySeg = new Map<string, SpeechE[]>();
  for (const e of s.log) if (e.t === "speech") (bySeg.get(e.seg) ?? bySeg.set(e.seg, []).get(e.seg)!).push(e);
  return s.segs
    .filter((g) => g.kind === "mod" || g.kind === "tour" || g.kind === "cotw")
    .map((g) => {
      const m = g.motion ? motions.get(g.motion) ?? null : null;
      return { seg: g, motion: m, type: g.kind as MotionType, day: g.day ?? 1, speeches: bySeg.get(g.id) ?? [] };
    });
}

export interface DelegateRecord {
  seat: Seat;
  rank: number;
  score: number;
  quality: number | null;
  attended: boolean;
  speeches: SpeechRow[];
  totalMs: number;
  /** average share of the allotted time actually used, 0..100 (timed speeches only) */
  usePct: number | null;
  debatesSpoke: number;
  debatesTotal: number;
  perDebate: { title: string; day: number; spoke: boolean; ms: number; allot: number | null; raisedBy: boolean }[];
  motionsRaised: { title: string; detail: string; outcome: MotionE["outcome"]; day: number }[];
  docs: { code: string; title: string; status: Doc["status"]; role: "author" | "signatory" | "submitted" }[];
  amends: { code: string; doc: string; clause: string; op: string; status: Amendment["status"] }[];
  votes: { title: string; ballot: Ballot | null; outcome: VoteE["outcome"]; day: number }[];
  byDay: { day: number; speeches: number; ms: number }[];
  marks: number | null;
  /** yields, points and EB remarks outside speeches, oldest first */
  floor: FloorRow[];
}

export interface FloorRow {
  day: number;
  at: number;
  what: string;
  /** EB remarks tied to this (yield remarks, source remark…) */
  remarks: { text: string; pts: number; by: string }[];
  pts: number;
}

export function delegateRecord(s: RoomState, seatId: string, rows = scoreboard(s)): DelegateRecord | null {
  const seat = s.seats.find((x) => x.id === seatId);
  if (!seat) return null;
  const segTitle = new Map(s.segs.map((g) => [g.id, g.title]));
  const speechesE = s.log.filter((e): e is SpeechE => e.t === "speech" && e.seat === seatId);
  const speeches: SpeechRow[] = speechesE.map((e) => ({
    id: e.id, mode: e.mode, ms: e.ms, allot: e.allot ?? null, at: e.at, day: dayOf(e), where: segTitle.get(e.seg) ?? "", remarks: remarksFor(s, e.id),
  }));
  const timed = speeches.filter((x) => x.allot && x.allot > 0);
  const usePct = timed.length ? Math.round((timed.reduce((a, x) => a + Math.min(1, x.ms / x.allot!), 0) / timed.length) * 100) : null;
  const ds = debates(s);
  const perDebate = ds.map((d) => {
    const mine = d.speeches.filter((x) => x.seat === seatId);
    return {
      title: d.seg.title, day: d.day, spoke: mine.length > 0, ms: mine.reduce((a, x) => a + x.ms, 0),
      allot: mine.some((x) => x.allot) ? mine.reduce((a, x) => a + (x.allot ?? 0), 0) : null, raisedBy: d.seg.by === seatId,
    };
  });
  const motionsRaised = s.log
    .filter((e): e is MotionE => e.t === "motion" && e.by === seatId)
    .map((e) => ({ title: e.title, detail: e.detail, outcome: e.outcome, day: dayOf(e) }));
  const docs = s.docs
    .filter((d) => d.by === seatId || d.sponsors.includes(seatId) || (d.authors ?? []).includes(seatId))
    .map((d) => ({
      code: d.code, title: d.title, status: d.status,
      role: ((d.authors ?? []).includes(seatId) ? "author" : d.sponsors.includes(seatId) ? "signatory" : "submitted") as "author" | "signatory" | "submitted",
    }));
  const docCode = new Map(s.docs.map((d) => [d.id, d.code]));
  const amends = s.amends
    .filter((a) => a.by === seatId)
    .map((a) => ({ code: a.code, doc: docCode.get(a.doc) ?? "", clause: a.clause, op: `${OP_LABEL[a.op]} ${UNIT_LABEL[a.unit]}`, status: a.status }));
  const votes = s.log
    .filter((e): e is VoteE => e.t === "vote")
    .map((e) => ({ title: e.title, ballot: e.ballots?.[seatId] ?? null, outcome: e.outcome, day: dayOf(e) }));
  const days = new Map<number, { day: number; speeches: number; ms: number }>();
  for (const x of speeches) {
    const d = days.get(x.day) ?? { day: x.day, speeches: 0, ms: 0 };
    d.speeches++;
    d.ms += x.ms;
    days.set(x.day, d);
  }
  const i = rows.findIndex((r) => r.seat.id === seatId);
  const aw = awardsTable(s, rows).find((r) => r.seat.id === seatId);
  const floor = floorRows(s, seatId);
  return {
    seat,
    rank: i + 1,
    score: rows[i]?.score ?? 0,
    quality: rows[i]?.quality ?? null,
    attended: s.everPresent.includes(seatId),
    speeches,
    totalMs: speeches.reduce((a, x) => a + x.ms, 0),
    usePct,
    debatesSpoke: perDebate.filter((d) => d.spoke).length,
    debatesTotal: perDebate.length,
    perDebate,
    motionsRaised,
    docs,
    amends,
    votes,
    byDay: [...days.values()].sort((a, b) => a.day - b.day),
    marks: aw?.marks ?? null,
    floor,
  };
}

/** The chair's name at that time: an impeached member keeps their own remarks (nothing is skipped from reports). */
export function chairNameAt(s: RoomState, id: string | null, at: number) {
  if (!id) return "Executive Board";
  const later = (s.ebChanges ?? []).filter((c) => c.chair === id && c.at > at).sort((a, b) => a.at - b.at)[0];
  if (later) return later.from;
  return s.chairs.find((c) => c.id === id)?.name ?? (id === "org" ? "Secretariat General" : "Executive Board");
}

/** A delegate's yields, points and EB remarks (founder review: both sides of a yield are recorded). */
export function floorRows(s: RoomState, seatId: string): FloorRow[] {
  const out: FloorRow[] = [];
  const used = new Set<string>();
  const remarksOn = (ref: string) =>
    s.log
      .filter((e): e is RemarkE => e.t === "remark" && e.seat === seatId && e.ref === ref)
      .map((e) => (used.add(e.id), { text: e.text, pts: e.pts, by: chairNameAt(s, e.by, e.at) }));
  for (const e of s.log) {
    if (e.t === "yield" && (e.seat === seatId || e.to.includes(seatId))) {
      const mine = e.seat === seatId;
      const what = mine
        ? yieldText(s, e)
        : e.kind === "next"
          ? `Got ${Math.round(e.ms / 1000)} s yielded by ${seatName(s, e.seat)}`
          : `${e.kind === "questions" ? "Asked a question in" : e.kind === "comments" ? "Commented in" : "In"} ${seatName(s, e.seat)}’s ${YIELD_NAMES[e.kind].toLowerCase()}`;
      const remarks = remarksOn(e.id);
      out.push({ day: e.day ?? 1, at: e.at, what, remarks, pts: remarks.reduce((a, r) => a + r.pts, 0) });
    } else if (e.t === "ask" && (e.seat === seatId || e.target === seatId)) {
      // Q&A session / questions to the head of state after a Presidential Statement
      const m = s.log.find((x) => x.t === "motion" && x.id === e.motion);
      const where = m && m.t === "motion" ? m.title : "Q&A session";
      const what = e.seat === seatId ? `Asked ${seatName(s, e.target)} a ${e.follow ? "follow-up" : "question"} (${where})` : `Answered a ${e.follow ? "follow-up" : "question"} from ${seatName(s, e.seat)} (${where})`;
      out.push({ day: e.day ?? 1, at: e.at, what, remarks: remarksOn(e.id), pts: 0 });
    } else if (e.t === "point" && (e.by === seatId || e.on === seatId)) {
      const what = e.by === seatId ? `Raised a ${pointText(s, { ...e, by: null })}` : `${POINT_NAMES[e.kind]} raised on them by ${e.by ? seatName(s, e.by) : "a delegate"}${e.kind === "poi" ? pointText(s, { ...e, by: null, on: null }).replace(POINT_NAMES.poi, "") : ""}`;
      const pts = e.by === seatId && e.marks > 0 ? e.marks : e.on === seatId && e.marks < 0 ? e.marks : 0;
      out.push({ day: e.day ?? 1, at: e.at, what, remarks: remarksOn(e.id), pts });
    }
  }
  for (const e of s.log) {
    if (e.t === "remark" && e.seat === seatId && !used.has(e.id)) {
      out.push({ day: e.day ?? 1, at: e.at, what: e.ctx, remarks: [{ text: e.text, pts: e.pts, by: chairNameAt(s, e.by, e.at) }], pts: e.pts });
    }
  }
  // appeals, impeachments and censures (founder review: records are kept)
  for (const a of s.appeals ?? []) {
    if (a.seat !== seatId) continue;
    out.push({ day: a.day, at: a.at, what: `${a.kind === "plea" ? "Plea to follow up" : "Appeal"}: “${a.text}”${a.response ? ` · EB action: ${a.response}` : " · not answered"}`, remarks: [], pts: 0 });
  }
  for (const im of s.impeach ?? []) {
    if (im.by !== seatId) continue;
    out.push({ day: im.day, at: im.at, what: `Raised impeachment of ${im.chairName} (${im.status})`, remarks: [], pts: 0 });
  }
  for (const c of s.censures ?? []) {
    if (c.seat === seatId) out.push({ day: c.day, at: c.at, what: `Censured${c.how === "motion" ? ` (motion by ${c.by ? seatName(s, c.by) : "a delegate"})` : " by the Executive Board"}: ${c.reason} · ${c.status}${c.status === "active" ? (c.until == null ? ", until lifted" : `, until end of Day ${c.until}`) : ""}`, remarks: [], pts: 0 });
    else if (c.by === seatId) out.push({ day: c.day, at: c.at, what: `Moved to censure ${seatName(s, c.seat)} (${c.status})`, remarks: [], pts: 0 });
  }
  return out.sort((a, b) => a.at - b.at);
}

// ─── Awards ───────────────────────────────────────────────────────

export interface AwardRow {
  seat: Seat;
  cells: Record<string, number | null>;
  marks: number | null; // sum of mark columns (null = nothing entered)
  score: number; // live scoreboard score
  total: number;
  rank: number;
}

export function awardsTable(s: RoomState, rows = scoreboard(s)): AwardRow[] {
  const aw = s.awards;
  const score = new Map(rows.map((r) => [r.seat.id, r.score]));
  const out = s.seats
    .filter((x) => !x.observer || aw.marks[x.id])
    .map((seat) => {
      const m = aw.marks[seat.id] ?? {};
      const cells: Record<string, number | null> = {};
      let sum = 0;
      let any = false;
      for (const c of aw.cols) {
        const v = typeof m[c] === "number" ? m[c] : null;
        cells[c] = v;
        if (v != null) {
          sum += v;
          any = true;
        }
      }
      const sc = score.get(seat.id) ?? 0;
      const marks = any ? Math.round(sum * 100) / 100 : null;
      const total = Math.round(((marks ?? 0) + (aw.useScore ? sc : 0)) * 100) / 100;
      return { seat, cells, marks, score: sc, total, rank: 0 };
    });
  // Without any marks yet, rank by the live score so the table is still useful.
  const anyMarks = out.some((r) => r.marks != null);
  const key = (r: AwardRow) => (anyMarks ? r.total : r.score);
  out.sort((a, b) => key(b) - key(a) || b.score - a.score || a.seat.name.localeCompare(b.seat.name));
  let rank = 0;
  let prev: number | null = null;
  out.forEach((r, i) => {
    if (prev === null || key(r) !== prev) rank = i + 1;
    r.rank = rank;
    prev = key(r);
  });
  return out;
}

// ─── Committee report ─────────────────────────────────────────────

export interface DayReport {
  day: number;
  from: number | null;
  to: number | null;
  speeches: number;
  ms: number;
  motions: MotionE[];
  debates: DebateRow[];
  votes: VoteE[];
  amends: Amendment[];
  present: number;
}

export function committeeReport(s: RoomState) {
  const rows = scoreboard(s);
  const ds = debates(s);
  const dayNums = new Set<number>([1]);
  for (const e of s.log) dayNums.add(dayOf(e));
  for (const g of s.segs) dayNums.add(g.day ?? 1);
  for (const a of s.amends) dayNums.add(a.day);
  dayNums.add(s.day);
  const days: DayReport[] = [...dayNums].sort((a, b) => a - b).map((day) => {
    const segs = s.segs.filter((g) => (g.day ?? 1) === day);
    const sp = s.log.filter((e): e is SpeechE => e.t === "speech" && dayOf(e) === day);
    return {
      day,
      from: segs[0]?.at ?? null,
      to: segs.length ? segs[segs.length - 1].end ?? segs[segs.length - 1].at : null,
      speeches: sp.length,
      ms: sp.reduce((a, x) => a + x.ms, 0),
      motions: s.log.filter((e): e is MotionE => e.t === "motion" && dayOf(e) === day),
      debates: ds.filter((d) => d.day === day),
      votes: s.log.filter((e): e is VoteE => e.t === "vote" && dayOf(e) === day),
      amends: s.amends.filter((a) => a.day === day),
      present: new Set(sp.map((x) => x.seat)).size,
    };
  });
  const motions = s.log.filter((e): e is MotionE => e.t === "motion");
  const votes = s.log.filter((e): e is VoteE => e.t === "vote");
  const speeches = s.log.filter((e): e is SpeechE => e.t === "speech");
  const delegates = rows.map((r) => delegateRecord(s, r.seat.id, rows)!).filter(Boolean);
  const silent = delegates.filter((d) => d.attended && d.speeches.length === 0).map((d) => d.seat.name);
  return {
    committee: s.committee,
    chairs: s.chairs.map((c) => c.name),
    phase: s.phase,
    startedAt: s.segs[0]?.at ?? null,
    endedAt: s.phase === "ended" ? s.segs[s.segs.length - 1]?.end ?? null : null,
    totals: {
      seats: s.seats.length,
      attended: s.everPresent.length,
      speeches: speeches.length,
      ms: speeches.reduce((a, x) => a + x.ms, 0),
      motions: motions.length,
      motionsPassed: motions.filter((m) => m.outcome === "passed").length,
      docs: s.docs.length,
      drs: s.docs.filter((d) => d.kind === "dr").length,
      drsPassed: s.docs.filter((d) => d.kind === "dr" && d.status === "passed").length,
      amends: s.amends.length,
      amendsPassed: s.amends.filter((a) => a.status === "passed").length,
      votes: votes.length,
    },
    days,
    docs: s.docs.map((d) => ({ ...d, amends: s.amends.filter((a) => a.doc === d.id) })),
    votes,
    delegates,
    silent,
    // founder: nothing is skipped; an impeached member and their replacement both show
    ebChanges: s.ebChanges ?? [],
    appeals: (s.appeals ?? []).map((a) => ({ ...a, name: seatName(s, a.seat), respondedByName: a.respondedBy ? chairNameAt(s, a.respondedBy, a.respondedAt ?? a.at) : null })),
    impeach: s.impeach ?? [],
    censures: (s.censures ?? []).map((c) => ({ ...c, name: seatName(s, c.seat) })),
    awards: { table: awardsTable(s, rows), noms: s.awards.noms.map((n) => ({ ...n, name: seatName(s, n.seat) })), status: s.awards.status, note: s.awards.note, cols: s.awards.cols },
  };
}

export type CommitteeReport = ReturnType<typeof committeeReport>;

/** One-line live status for the organizer overview. */
export function liveSummary(s: RoomState, now: number) {
  const f = s.floor;
  const present = s.seats.filter((x) => s.att[x.id] === "P" || s.att[x.id] === "PV").length;
  let floor = "General Speakers' List";
  let speaker: string | null = null;
  let left: number | null = null;
  const cur = f.k === "gsl" ? s.gsl.cur : f.k === "mod" || f.k === "tour" ? f.list.cur : null;
  if (cur) {
    speaker = seatName(s, cur.seat);
    if (cur.timer.at != null) left = Math.max(0, cur.timer.dur - cur.timer.used - (now - cur.timer.at));
  }
  if (f.k !== "gsl") floor = s.segs[s.segs.length - 1]?.title ?? f.k;
  if (f.k === "cotw" && f.cur) speaker = seatName(s, f.cur);
  if (s.intro) floor = "Introducing a document";
  if (s.vote) floor = `Voting · ${s.vote.title}`;
  const speeches = s.log.filter((e) => e.t === "speech");
  return {
    phase: s.phase,
    day: s.day,
    floor,
    speaker,
    running: left != null,
    left,
    present,
    seats: s.seats.length,
    motionsPending: s.motions.length,
    speeches: speeches.length,
    ms: speeches.reduce((a, e) => a + (e.t === "speech" ? e.ms : 0), 0),
    docs: s.docs.length,
    amendsPending: s.amends.filter((a) => a.status === "pending" || a.status === "voting").length,
    awards: s.awards.status,
    announce: s.announce,
    rec: s.rec.on,
    mic: { on: s.mic.on, by: s.mic.by, at: s.mic.at, req: !!s.mic.req },
    vote: s.vote ? { title: s.vote.title, cast: Object.keys(s.vote.ballots).length, of: s.vote.seq.length, phase: s.vote.phase } : null,
    // draft resolutions the Secretariat General is told about (approved / debate started)
    drs: s.docs
      .filter((d) => d.kind === "dr" && d.status !== "pending" && d.status !== "rejected")
      .map((d) => ({ id: d.id, code: d.code, title: d.title, debating: s.intro?.doc === d.id || s.vote?.doc === d.id || d.status === "introduced" })),
    // appeals and impeachments: the Secretariat General is told about every one
    appeals: (s.appeals ?? []).map((a) => ({ id: a.id, seat: seatName(s, a.seat), kind: a.kind, text: a.text, response: a.response, day: a.day })),
    impeach: (s.impeach ?? []).map((x) => ({ id: x.id, chairName: x.chairName, status: x.status, reason: x.reason })),
    lastAt: Math.max(s.segs[s.segs.length - 1]?.at ?? 0, ...s.log.slice(-1).map((e) => e.at)),
  };
}
