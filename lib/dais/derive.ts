import { P5, findCountry } from "./countries";
import { SCORE_LABELS } from "./defaults";
import type { Ballot, Gov, LogEntry, Motion, MotionType, PointKind, RoomState, ScoreKey, Seat, SourceDue, Timer, Vote, VoteResult, YieldKind } from "./types";

// ─── Timers ───────────────────────────────────────────────────────

export const newTimer = (ms: number): Timer => ({ dur: Math.max(0, Math.round(ms)), at: null, used: 0 });
export const elapsed = (t: Timer, now: number) => t.used + (t.at != null ? Math.max(0, now - t.at) : 0);
export const remaining = (t: Timer, now: number) => t.dur - elapsed(t, now);
export const running = (t: Timer | null | undefined) => !!t && t.at != null;

export function startT(t: Timer, now: number) {
  if (t.at == null) t.at = now;
}
export function pauseT(t: Timer, now: number) {
  if (t.at != null) {
    t.used += Math.max(0, now - t.at);
    t.at = null;
  }
}
export function resetT(t: Timer) {
  t.used = 0;
  t.at = null;
}

export function fmt(ms: number): string {
  const neg = ms < 0;
  const s = Math.ceil(Math.abs(ms) / 1000);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${neg ? "-" : ""}${m}:${String(r).padStart(2, "0")}`;
}

export function fmtSec(sec: number): string {
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const r = sec % 60;
  return r ? `${m}m ${r}s` : `${m}m`;
}

// ─── Seats & quorum ───────────────────────────────────────────────

export const byName = (a: Seat, b: Seat) => a.name.localeCompare(b.name);
export const seatMap = (s: RoomState) => new Map(s.seats.map((x) => [x.id, x]));

export function presentSeats(s: RoomState): Seat[] {
  // a censured delegation is out of the committee: not counted, cannot speak or vote
  return s.seats.filter((x) => (s.att[x.id] === "P" || s.att[x.id] === "PV") && !censureOf(s, x.id)).sort(byName);
}

/** The censure in force on a delegation right now, if any. */
export function censureOf(s: RoomState, seat: string) {
  return (s.censures ?? []).find((c) => c.seat === seat && c.status === "active" && (c.until == null || s.day <= c.until)) ?? null;
}

export const MAX_APPEALS_PER_DAY = 2;
/** Appeals and pleas a delegation has left today. */
export function appealsLeft(s: RoomState, seat: string) {
  return Math.max(0, MAX_APPEALS_PER_DAY - (s.appeals ?? []).filter((a) => a.seat === seat && a.day === s.day).length);
}
/** Delegations that may vote: present, not observers. */
export function votingSeats(s: RoomState): Seat[] {
  return presentSeats(s).filter((x) => !x.observer);
}

export function counts(s: RoomState) {
  const present = presentSeats(s).length;
  return {
    present,
    twoThirds: Math.ceil((present * 2) / 3),
    simple: Math.floor(present / 2) + 1,
    total: s.seats.length,
  };
}

// ─── Motions ──────────────────────────────────────────────────────

const TYPE_FIXED_RANK: Partial<Record<Motion["type"], number>> = { close: -2, suspend: -1, emergency: -0.5, censure: 10, challenge: 20, qa: 21, ofoa: 22, pres: 23, custom: 99 };

export function motionRank(s: RoomState, m: Motion): number {
  const fixed = TYPE_FIXED_RANK[m.type];
  if (fixed != null) return fixed;
  const i = s.settings.motions.order.indexOf(m.type as never);
  return i < 0 ? 50 : i;
}

/** Negative when a is more disruptive than b (should be voted on first). */
export function compareMotions(s: RoomState, a: Motion, b: Motion): number {
  return motionRank(s, a) - motionRank(s, b) || b.total - a.total || b.per - a.per;
}

export function motionLabel(s: RoomState, m: Pick<Motion, "type" | "name">): string {
  if (m.type === "custom") return m.name?.trim() || "Custom motion";
  return s.settings.motions.names[m.type];
}

/**
 * A motion's full text (type, name, agenda and times), case and spacing
 * ignored. The same text can never be raised twice in a committee, on any
 * day, whatever happened to it. Suspending the meeting is exempt (lunch,
 * end of day).
 */
const NO_REPEAT_CHECK: MotionType[] = ["suspend", "pres", "ofoa", "emergency"];

export function motionText(s: RoomState, m: Pick<Motion, "type" | "name" | "topic" | "total" | "per" | "with">) {
  const norm = (x: string | undefined) => (x ?? "").toLowerCase().replace(/\s+/g, " ").trim();
  // speaking time only belongs to a mod caucus or a tour de table
  const per = m.type === "mod" || m.type === "tour" ? m.per || 0 : 0;
  return [m.type, norm(motionLabel(s, m)), norm(m.topic), m.total || 0, per, (m.with ?? []).join(",")].join("|");
}

export type MotionLog = Extract<RoomState["log"][number], { t: "motion" }>;

/** The earlier raising of this same motion, if any (null for suspend). */
export function repeatOf(s: RoomState, m: Pick<Motion, "id" | "type" | "name" | "topic" | "total" | "per" | "with">): MotionLog | null {
  // exempt: suspending (lunch, end of day), and motions that are repeated by design
  if (NO_REPEAT_CHECK.includes(m.type)) return null;
  const key = motionText(s, m);
  for (const e of s.log) {
    if (e.t !== "motion" || e.id === m.id || NO_REPEAT_CHECK.includes(e.type)) continue;
    const k = [e.type, (e.title ?? "").toLowerCase().replace(/\s+/g, " ").trim(), (e.topic ?? "").toLowerCase().replace(/\s+/g, " ").trim(), e.total || 0, e.type === "mod" || e.type === "tour" ? e.per || 0 : 0, (e.with ?? []).join(",")].join("|");
    if (k === key) return e;
  }
  return null;
}

/** "Mod caucus on X was raised by Bhutan on Day 1 and failed." */
export function repeatMessage(s: RoomState, e: MotionLog) {
  const by = e.by ? ` by ${seatName(s, e.by)}` : "";
  const what = e.outcome === "pending" ? "is still on the floor" : e.outcome === "passed" ? "passed" : e.outcome === "failed" ? "failed" : "lapsed";
  return `This motion was already raised${by} on Day ${e.day ?? 1} and ${what}. The same motion cannot be raised again.`;
}

// ─── Step 6: Presidential Statement, Emergency Debate ──────────────

export const MAX_PRES = 3;
export const EMERGENCY_MAX_MODS = 5;
export const GOV_NAMES: Record<Gov, string> = { pm: "Prime Minister", president: "President", monarch: "King / Queen", other: "Head of State" };

/** Presidential Statements a delegation has given in this committee (passed motions). */
export function presUsed(s: RoomState, seat: string, except?: string) {
  return s.log.filter((e) => e.t === "motion" && e.type === "pres" && e.by === seat && e.outcome === "passed" && e.id !== except).length;
}

/** The Emergency Debate in progress, if any. */
export function emergencyOn(s: RoomState) {
  return s.emergency && s.emergency.endedAt == null ? s.emergency : null;
}

export const EMERGENCY_RULES = [
  "Lasts up to 3 hours (no minimum).",
  "No outside observers: only the Secretariat General may attend.",
  "No speakers' list. Each speaker gets 1.5 minutes.",
  "At most 5 moderated caucuses.",
  "Only the Point of Personal Privilege is allowed.",
  "No Presidential Statements.",
  "One fifth of the committee must be present.",
  "The committee writes a Declaration (working papers and resolutions may be used, no introductory clauses): at least 1 author and 3 signatories, approved by the EB, after at least one unmoderated caucus.",
];

/** Today's "motion to begin the formal session", once recorded. */
export function openingMotion(s: RoomState): MotionLog | null {
  return (s.log.find((x) => x.t === "motion" && x.id === `open-${s.day}`) as MotionLog | undefined) ?? null;
}

// ─── Yields and points (GSL / floor) ──────────────────────────────

export const POINT_NAMES: Record<PointKind, string> = {
  ppp: "Point of Personal Privilege",
  ppi: "Point of Parliamentary Inquiry",
  poi: "Point of Information",
  poc: "Point of Clarification",
};
export const YIELD_NAMES: Record<YieldKind, string> = {
  next: "Yield to the next speaker",
  chair: "Yield to the Executive Board",
  questions: "Yield to questions",
  comments: "Yield to comments",
};
export type PointLog = Extract<LogEntry, { t: "point" }>;
export type YieldLog = Extract<LogEntry, { t: "yield" }>;

const listNames = (s: RoomState, ids: string[]) => ids.map((x) => seatName(s, x)).join(", ");

/** One line for the activity feed / report. */
export function yieldText(s: RoomState, e: YieldLog) {
  const who = seatName(s, e.seat);
  if (e.kind === "next") return `${who} yielded ${fmt(e.ms)} to the next speaker${e.to[0] ? `, ${seatName(s, e.to[0])}` : ""}`;
  if (e.kind === "chair") return `${who} yielded to the Executive Board`;
  const kind = e.kind === "questions" ? "questions" : "comments";
  return `${who} yielded to ${kind}${e.to.length ? ` from ${listNames(s, e.to)}` : ""}`;
}

export function pointText(s: RoomState, e: PointLog) {
  const by = e.by ? ` by ${seatName(s, e.by)}` : "";
  const on = e.on ? ` on ${seatName(s, e.on)}` : "";
  const src =
    e.kind !== "poi" ? "" :
    e.status === "given" ? ` · source: ${e.source}` :
    e.status === "pending" ? " · source pending" :
    e.status === "deducted" ? " · source never given, marks deducted" :
    e.status === "remarked" ? " · source never given, remark written" :
    e.status === "waived" ? " · source never given, let go" : "";
  return `${POINT_NAMES[e.kind]}${by}${on}${src}${e.marks > 0 ? ` · +${e.marks}` : ""}`;
}

/** When a pending source is due, in words. */
export function dueText(d: SourceDue | null) {
  if (!d) return "";
  if ("day" in d) return `by the end of Day ${d.day}`;
  return `by ${new Date(d.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
}

/** Points of Information still waiting for a source; overdue ones first. */
export function pendingSources(s: RoomState, now: number) {
  return s.log
    .filter((e): e is PointLog => e.t === "point" && e.status === "pending")
    .map((e) => ({ e, overdue: !!e.due && ("day" in e.due ? s.day > e.due.day : now > e.due.at) }))
    .sort((a, b) => Number(b.overdue) - Number(a.overdue) || a.e.at - b.e.at);
}

export function speakersFit(total: number, per: number) {
  if (per <= 0 || total <= 0) return { n: 0, last: 0 };
  const n = Math.ceil(total / per);
  const last = total - (n - 1) * per;
  return { n, last };
}

export function motionNeeds(s: RoomState, m: Motion) {
  const c = counts(s);
  const th = s.settings.motions.thresholds[m.type] ?? "simple";
  return { th, needed: th === "chair" ? 0 : th === "two3" ? c.twoThirds : c.simple, of: c.present };
}

// ─── Moderated caucus capacity ─────────────────────────────────────

export function modRoom(s: RoomState, now: number) {
  if (s.floor.k !== "mod") return { left: 0, fits: true };
  const f = s.floor;
  const left = remaining(f.total, now);
  const curLeft = f.list.cur ? Math.max(0, remaining(f.list.cur.timer, now)) : 0;
  const committed = curLeft + f.list.queue.length * f.list.sec * 1000;
  return { left, fits: left - committed > 0 };
}

// ─── Voting ───────────────────────────────────────────────────────

export function vetoHolders(s: RoomState): Set<string> {
  const v = s.settings.voting;
  if (v.veto === "off") return new Set();
  if (v.veto === "unanimous") return new Set(s.seats.map((x) => x.id));
  if (v.veto === "custom") return new Set(v.vetoCustom);
  const p5 = new Set(P5.map((n) => findCountry(n)?.iso));
  return new Set(s.seats.filter((x) => x.iso && p5.has(x.iso)).map((x) => x.id));
}

export function tally(vote: Vote) {
  let yes = 0, no = 0, abs = 0, rights = 0, pass = 0;
  for (const b of Object.values(vote.ballots)) {
    if (b === "Y" || b === "YR") yes++;
    if (b === "N" || b === "NR") no++;
    if (b === "A") abs++;
    if (b === "P") pass++;
    if (b === "YR" || b === "NR") rights++;
  }
  return { yes, no, abs, rights, pass, cast: Object.keys(vote.ballots).length };
}

export function neededToPass(s: RoomState, voters: number, t = { yes: 0, no: 0, abs: 0 }) {
  const v = s.settings.voting;
  if (v.threshold === "consensus") return voters;
  const base = v.countAbstain ? t.yes + t.no + t.abs : t.yes + t.no;
  const denom = base > 0 ? base : voters;
  return v.threshold === "two3" ? Math.ceil((denom * 2) / 3) : Math.floor(denom / 2) + 1;
}

export function quorumMet(s: RoomState) {
  const q = s.settings.voting.quorum;
  if (!q) return true;
  const voting = s.seats.filter((x) => !x.observer).length;
  return votingSeats(s).length >= Math.ceil(voting * q);
}

export function computeResult(s: RoomState, vote: Vote, now: number): VoteResult {
  const t = tally(vote);
  const voters = vote.seq.filter((id, i) => vote.seq.indexOf(id) === i).length;
  const v = s.settings.voting;
  if (vote.amend) {
    // Amendments pass by a simple majority; no veto.
    const base = v.countAbstain ? t.yes + t.no + t.abs : t.yes + t.no;
    const needed = Math.floor((base > 0 ? base : voters) / 2) + 1;
    const outcome: VoteResult["outcome"] = !quorumMet(s) ? "noquorum" : t.yes >= needed && t.yes > t.no ? "passed" : "failed";
    return { outcome, yes: t.yes, no: t.no, abs: t.abs, rights: 0, needed, veto: false, at: now };
  }
  const needed = neededToPass(s, voters, t);
  let passed: boolean;
  if (v.threshold === "consensus") passed = t.no === 0 && t.yes > 0;
  else passed = t.yes >= needed && t.yes > t.no;
  let outcome: VoteResult["outcome"] = passed ? "passed" : "failed";
  const veto = vote.vetoes.length > 0;
  if (veto) outcome = "vetoed";
  if (!quorumMet(s)) outcome = "noquorum";
  return { outcome, yes: t.yes, no: t.no, abs: t.abs, rights: t.rights, needed, veto, at: now };
}

export const BALLOT_LABEL: Record<Ballot, string> = {
  Y: "In favour",
  YR: "In favour, with rights",
  A: "Abstain",
  P: "Pass",
  NR: "Against, with rights",
  N: "Against",
};

// ─── Scoreboard ───────────────────────────────────────────────────

export interface ScoreRow {
  seat: Seat;
  speeches: number;
  ms: number;
  objective: number;
  quality: number | null; // average rating normalised 0..100
  score: number;
  breakdown: { key: ScoreKey | "adjust"; label: string; pts: number }[];
  timeline: { at: number; label: string; pts: number }[];
}

export function scoreboard(s: RoomState): ScoreRow[] {
  const p = s.settings.points;
  const src = p.src;
  const pts = (k: ScoreKey) => (src[k].on ? src[k].pts : 0);
  const rows = new Map<string, ScoreRow>();
  for (const seat of s.seats) {
    rows.set(seat.id, { seat, speeches: 0, ms: 0, objective: 0, quality: null, score: 0, breakdown: [], timeline: [] });
  }
  const add = (seatId: string, key: ScoreKey | "adjust", n: number, at: number, label: string) => {
    const r = rows.get(seatId);
    if (!r || !n) return;
    r.objective += n;
    const b = r.breakdown.find((x) => x.key === key);
    if (b) b.pts += n;
    else r.breakdown.push({ key, label: key === "adjust" ? "Manual adjustment" : SCORE_LABELS[key], pts: n });
    r.timeline.push({ at, label, pts: n });
  };

  for (const id of s.everPresent) add(id, "attendance", pts("attendance"), 0, "Attendance (P/PV)");
  const docs = new Map(s.docs.map((d) => [d.id, d]));
  for (const e of s.log) {
    if (e.t === "speech") {
      const r = rows.get(e.seat);
      if (!r) continue;
      r.speeches++;
      r.ms += e.ms;
      const key: ScoreKey = e.mode === "gsl" ? "gsl" : e.mode === "rtr" ? "rtr" : "caucus";
      add(e.seat, key, pts(key), e.at, `${SCORE_LABELS[key]}`);
    } else if (e.t === "motion" && e.by) {
      add(e.by, "motionRaised", pts("motionRaised"), e.at, `Motion raised · ${e.title}`);
      if (e.outcome === "passed") add(e.by, "motionPassed", pts("motionPassed"), e.at, `Motion passed · ${e.title}`);
    } else if (e.t === "doc") {
      const d = docs.get(e.doc);
      for (const seat of e.seats) add(seat, e.kind, pts(e.kind), e.at, `${SCORE_LABELS[e.kind]} · ${d?.code ?? ""}`);
    } else if (e.t === "vote" && e.outcome === "passed" && e.doc) {
      const d = docs.get(e.doc);
      if (d?.kind === "dr") for (const seat of new Set([...(d.authors ?? []), ...d.sponsors])) add(seat, "drPassed", pts("drPassed"), e.at, `DR passed · ${d.code}`);
    }
  }
  if (src.time.on) {
    for (const r of rows.values()) {
      const n = Math.floor(r.ms / 60000) * src.time.pts;
      if (n) add(r.seat.id, "time", n, 0, "Speaking time");
    }
  }
  for (const a of s.adj) add(a.seat, "adjust", a.pts, a.at, a.reason ? `Adjusted · ${a.reason}` : "Manual adjustment");

  // Quality: average of all ratings given to the seat's speeches.
  const factors = p.quality.factors.filter((f) => f.on).map((f) => f.id);
  const speechSeat = new Map<string, string>();
  for (const e of s.log) if (e.t === "speech") speechSeat.set(e.id, e.seat);
  const q = new Map<string, { sum: number; n: number }>();
  for (const [sp, byChair] of Object.entries(s.notes)) {
    const seat = speechSeat.get(sp) ?? currentSpeechSeat(s, sp);
    if (!seat) continue;
    for (const note of Object.values(byChair)) {
      for (const f of factors) {
        const v = note.r[f];
        if (typeof v === "number" && v > 0) {
          const acc = q.get(seat) ?? { sum: 0, n: 0 };
          acc.sum += v;
          acc.n++;
          q.set(seat, acc);
        }
      }
    }
  }
  const maxObj = Math.max(1, ...[...rows.values()].map((r) => r.objective));
  const blend = Math.min(100, Math.max(0, p.blend)) / 100;
  for (const r of rows.values()) {
    const acc = q.get(r.seat.id);
    r.quality = acc ? Math.round((acc.sum / acc.n / Math.max(1, p.quality.max)) * 100) : null;
    if (blend >= 1 || !p.quality.on) r.score = r.objective;
    else {
      const objN = (r.objective / maxObj) * 100;
      r.score = Math.round(blend * objN + (1 - blend) * (r.quality ?? 0));
    }
  }
  return [...rows.values()].sort((a, b) => b.score - a.score || b.ms - a.ms || a.seat.name.localeCompare(b.seat.name));
}

/** Seat of a speech that is still in progress (not yet in the log). */
export function currentSpeechSeat(s: RoomState, sp: string): string | undefined {
  const slots = [s.gsl.cur, s.aside, s.floor.k === "mod" || s.floor.k === "tour" ? s.floor.list.cur : null];
  for (const x of slots) if (x && x.sp === sp) return x.seat;
  if (s.floor.k === "cotw" && s.floor.sp === sp) return s.floor.cur ?? undefined;
  return undefined;
}

// ─── Misc ─────────────────────────────────────────────────────────

export function currentList(s: RoomState) {
  if (s.floor.k === "mod" || s.floor.k === "tour") return s.floor.list;
  if (s.floor.k === "gsl") return s.gsl;
  return null;
}

export function seatName(s: RoomState, id: string | null | undefined) {
  if (!id) return "";
  return s.seats.find((x) => x.id === id)?.name ?? "Unknown";
}

export function docLabel(s: RoomState, kind: "wp" | "dr" | "js", plural = false) {
  const d = s.settings.docs[kind];
  return plural ? d.many : d.one;
}
