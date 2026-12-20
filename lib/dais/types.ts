/**
 * SMJ Dais — room state shape. The whole live state of one committee room is a
 * single JSON document (DaisRoom.state). The same pure engine (engine.ts)
 * applies actions in the browser (instant UI) and on the server (authority).
 * All times are server epoch milliseconds; durations are milliseconds unless
 * a field name says "sec".
 */

export type Att = "A" | "P" | "PV";

export interface Seat {
  id: string;
  name: string;
  iso: string | null; // flag code, null for custom allocations (initials avatar)
  observer: boolean;
  /** delegate allotted to this seat (imported by the organizer) */
  person?: string;
  school?: string;
}

export interface Chair {
  id: string;
  name: string;
  /** Executive Board position, e.g. "Chairperson", "Vice-Chair", "Rapporteur" */
  role?: string;
}

/** A pausable countdown. remaining = dur - used - (at ? now - at : 0). */
export interface Timer {
  dur: number;
  at: number | null;
  used: number;
}

export interface Slot {
  seat: string;
  timer: Timer;
  /** ms added on top of the base speaking time (add time / yielded time) */
  extra: number;
  /** speech id, used for notes and the record */
  sp: string;
  /** seat that yielded its time to this speaker */
  from?: string;
  /** ms of `extra` that came from a yield (shown as "+1:30 yielded") */
  yielded?: number;
  /** this speaker yielded to questions or comments (GSL): the yield record */
  yieldTo?: { id: string; kind: "questions" | "comments" };
}

/** GSL yields (SMJMUN rules: yields happen only in the GSL). */
export type YieldKind = "next" | "chair" | "questions" | "comments";
/** Points raised from the floor. */
export type PointKind = "ppp" | "ppi" | "poi" | "poc";
/** When a delegate owes a source for a Point of Information. */
export type SourceDue = { day: number } | { at: number };
export type PointStatus = "ok" | "pending" | "given" | "deducted" | "remarked" | "waived";

export interface SpeakerList {
  queue: string[];
  cur: Slot | null;
  /** base speaking time per speaker, seconds */
  sec: number;
  /** proposer pinned to speak last (moderated caucus) */
  pin?: string | null;
}

export type MotionType = "mod" | "unmod" | "tour" | "cotw" | "custom" | "suspend" | "close" | "challenge" | "qa" | "ofoa" | "pres" | "censure" | "emergency";
export const CORE_MOTIONS = ["cotw", "tour", "unmod", "mod"] as const;
/** Motion types SMJMUN uses (cotw and tour stay in the engine for old rooms). */
export const SMJ_MOTIONS = ["unmod", "mod"] as const;
/** SMJMUN motions added in founder review 2 (step 6). */
export const SMJ_EXTRA_MOTIONS = ["challenge", "qa", "ofoa", "pres", "censure", "emergency"] as const;
/** Form of government asked for a Presidential Statement. */
export type Gov = "pm" | "president" | "monarch" | "other";
export type CoreMotion = (typeof CORE_MOTIONS)[number];

export interface Motion {
  id: string;
  type: MotionType;
  topic: string;
  name: string; // custom motion name
  by: string | null; // proposing seat
  total: number; // seconds
  per: number; // seconds per speaker
  order: "az" | "za" | "room";
  at: number;
  /** other delegations: challenged (challenge), target (qa, censure), [for, against] (ofoa) */
  with?: string[];
  /** Q&A: most questions the committee can ask (1–5) */
  n?: number;
  /** Presidential Statement: form of government, leader, statement text */
  gov?: Gov;
  leader?: string;
  text?: string;
  /** challenge: did the challenged delegation accept? (denied: the EB pushes or cancels) */
  answer?: "accepted" | "denied" | null;
}

/** One question in a Q&A session (each delegation asks once, plus one follow-up if the chair allows). */
export interface QaAsk {
  id: string;
  seat: string;
  follow: boolean;
  at: number;
}

/** Emergency Debate: a special session (max 3 hours) with its own rules. */
export interface Emergency {
  motion: string;
  topic: string;
  timer: Timer;
  at: number;
  day: number;
  endedAt: number | null;
}

/** A Presidential Statement typed by a delegate, read and approved by the EB. */
export interface PresDraft {
  id: string;
  seat: string;
  gov: Gov;
  leader: string;
  text: string;
  status: "pending" | "approved" | "changes" | "used";
  remark: string;
  at: number;
}

export type Floor =
  | { k: "gsl" }
  | { k: "mod"; m: Motion; list: SpeakerList; total: Timer }
  | { k: "unmod"; m: Motion; timer: Timer }
  | { k: "cotw"; m: Motion; timer: Timer; cur: string | null; curAt: number | null; spoke: Record<string, number>; sp: string | null; base: number }
  | { k: "tour"; m: Motion; list: SpeakerList; done: string[] }
  | { k: "custom"; m: Motion; timer: Timer | null }
  | { k: "suspend"; m: Motion; timer: Timer | null }
  | { k: "qa"; m: Motion; target: string; max: number; asks: QaAsk[] };

/** Side timer card: right of reply, or time yielded to another delegation. */
export interface Aside {
  kind: "rtr" | "yield";
  seat: string;
  from: string | null;
  timer: Timer;
  sp: string;
}

/** wp = working paper, dr = draft resolution, js = joint statement, decl = declaration (Emergency Debate) */
export type DocKind = "wp" | "dr" | "js" | "decl";
export type DocStatus = "pending" | "submitted" | "introduced" | "passed" | "failed" | "vetoed" | "rejected";

export interface Doc {
  id: string;
  kind: DocKind;
  code: string;
  title: string;
  /** signatories (shown with settings.docs.sponsorsLabel) */
  sponsors: string[];
  /** authors: a delegate can author only one draft resolution; authors are never signatories */
  authors?: string[];
  /** joint statement: why the delegations are making it */
  subject?: string;
  /** reason the EB rejected it (e.g. off-topic) */
  reason?: string;
  link: string | null;
  file: { id: string; name: string; size: number } | null;
  status: DocStatus;
  by: string | null; // submitting seat (delegate devices)
  at: number;
  /** Final text after amendments (the original file/link above is kept as-is). */
  final?: { file: { id: string; name: string; size: number } | null; link: string | null; at: number; by: string | null } | null;
}

// ─── Amendments to a draft resolution ──────────────────────────────

export type AmendOp = "add" | "replace" | "delete";
export type AmendUnit = "word" | "line" | "paragraph";
export type AmendStatus = "pending" | "voting" | "passed" | "failed" | "withdrawn";

export interface Amendment {
  id: string;
  doc: string; // draft resolution id
  code: string; // "A1", "A2"… per draft resolution
  by: string | null; // proposing seat
  clause: string; // e.g. "Operative 3.2"
  op: AmendOp;
  unit: AmendUnit;
  /** text being replaced or deleted (as it stands in the draft) */
  from: string;
  /** new text to add or replace with */
  to: string;
  status: AmendStatus;
  /** friendly = the authors accepted it (no vote); normal = the authors refused, so it goes to a vote */
  kind?: "friendly" | "normal";
  /** author who answered for the authors */
  answeredBy?: string | null;
  remark: string;
  result: { yes: number; no: number; abs: number; how: "vote" | "count" } | null;
  day: number;
  at: number;
  decidedAt: number | null;
}

// ─── Appeals, impeachment, censure (SMJMUN rules) ──────────────────

/** A delegate's complaint to the EB; a plea to follow up repeats an earlier appeal. 2 per delegate per day. */
export interface Appeal {
  id: string;
  seat: string;
  kind: "appeal" | "plea";
  /** the appeal a plea follows up */
  parent: string | null;
  text: string;
  /** what the EB did about it */
  response: string;
  respondedBy: string | null;
  respondedAt: number | null;
  day: number;
  at: number;
}

/** Remove a chair: 2/3 of the committee, then the Secretariat General decides. */
export interface Impeachment {
  id: string;
  chair: string;
  chairName: string;
  by: string | null;
  reason: string;
  status: "raised" | "failed" | "sent" | "accepted" | "declined";
  vote: { yes: number; no: number; abs: number; needed: number } | null;
  decision: { by: string; note: string; newName: string; at: number } | null;
  day: number;
  at: number;
}

/** Censure: by the EB (with a reason) or by a motion passed by 2/3, which the EB can overrule. */
export interface Censure {
  id: string;
  seat: string;
  reason: string;
  how: "eb" | "motion";
  by: string | null;
  status: "voting" | "passed" | "failed" | "active" | "overruled" | "lifted";
  vote: { yes: number; no: number; abs: number; needed: number } | null;
  /** censured until the end of this conference day; null = until the EB lifts it */
  until: number | null;
  day: number;
  at: number;
  endedAt: number | null;
}

/** Record of an Executive Board change (impeachment accepted). */
export interface EbChange {
  chair: string;
  from: string;
  to: string;
  impeach: string | null;
  at: number;
  day: number;
}

// ─── Awards (marks, nominations, founder approval) ─────────────────

export interface AwardNomination {
  id: string;
  award: string; // "Best Delegate"…
  seat: string;
  remark: string;
}

export interface Awards {
  /** mark columns, e.g. ["Day 1", "Day 2", "Day 3"] or rubric criteria */
  cols: string[];
  /** seat → column → mark */
  marks: Record<string, Record<string, number>>;
  /** add the live scoreboard score to the marks total */
  useScore: boolean;
  locked: boolean; // marks finalised
  noms: AwardNomination[];
  status: "draft" | "submitted" | "approved" | "returned";
  note: string; // founder's note when returning / approving
  submittedAt: number | null;
  reviewedAt: number | null;
  reviewedBy: string;
}

export interface Announcement {
  id: string;
  text: string;
  from: string;
  at: number;
  /** chairs who acknowledged it ("Got it"), so organizers see it landed */
  acks?: { chair: string; name: string; at: number }[];
}

/**
 * Room microphone. The moderator's laptop streams the committee room's audio
 * to organizers. It is always started by a chair, and the console shows an
 * "on air" badge while it runs; organizers can only ask for it.
 */
export interface RoomMic {
  on: boolean;
  by: string; // chair name who turned it on
  at: number;
  /** organizer asked to listen (time of the request), cleared on answer */
  req: { by: string; at: number } | null;
}

export interface Intro {
  doc: string;
  mins: [number, number, number]; // reading, presentation, Q&A
  stage: number; // -1 = planning, 0..2 stages
  timer: Timer;
}

export type Ballot = "Y" | "YR" | "A" | "P" | "NR" | "N";

export interface Vote {
  id: string;
  doc: string | null;
  /** amendment being voted on (simple majority, no veto, no rights/pass) */
  amend?: string | null;
  title: string;
  phase: "setup" | "ballot" | "rights" | "result";
  seq: string[]; // voting order (second round passers appended)
  second: string[]; // seats voting again after a Pass
  idx: number;
  ballots: Record<string, Ballot>;
  vetoes: string[];
  devices: boolean;
  revealed: boolean;
  rights: { list: string[]; idx: number; sec: number; timer: Timer };
  result: VoteResult | null;
  at: number;
}

export interface VoteResult {
  outcome: "passed" | "failed" | "vetoed" | "noquorum";
  yes: number;
  no: number;
  abs: number;
  rights: number;
  needed: number;
  veto: boolean;
  at: number;
}

export type LogEntry =
  | { t: "speech"; id: string; seat: string; mode: "gsl" | "mod" | "tour" | "cotw" | "rtr" | "yield" | "rights"; ms: number; at: number; seg: string; allot?: number; day?: number }
  | { t: "motion"; id: string; type: MotionType; title: string; by: string | null; outcome: "pending" | "passed" | "failed" | "withdrawn"; at: number; seg: string; detail: string; total?: number; per?: number; topic?: string; day?: number; with?: string[] }
  /** a question in a Q&A session or after a Presidential Statement */
  | { t: "ask"; id: string; seat: string; target: string; follow: boolean; motion: string; at: number; seg: string; day?: number }
  | { t: "doc"; id: string; doc: string; kind: DocKind; seats: string[]; at: number; day?: number }
  | { t: "yield"; id: string; kind: YieldKind; seat: string; to: string[]; sp: string; ms: number; at: number; seg: string; day?: number }
  /** by = seat that raised the point; on = seat it was raised on (owes the source for a POI) */
  | { t: "point"; id: string; kind: PointKind; by: string | null; on: string | null; source: string | null; due: SourceDue | null; status: PointStatus; marks: number; note: string; at: number; settledAt?: number; seg: string; day?: number }
  /** EB remark on a delegate outside a speech (yield questions, unmod, points); pts also went into adj */
  | { t: "remark"; id: string; seat: string; text: string; pts: number; ctx: string; ref: string | null; by: string; at: number; seg: string; day?: number }
  | { t: "vote"; id: string; doc: string | null; title: string; outcome: VoteResult["outcome"]; at: number; amend?: string | null; ballots?: Record<string, Ballot>; yes?: number; no?: number; abs?: number; day?: number };

export interface Segment {
  id: string;
  kind: Floor["k"] | "intro" | "vote";
  title: string;
  by: string | null;
  at: number;
  end: number | null;
  day?: number;
  /** motion that opened this segment (caucuses, tour de table…) */
  motion?: string;
}

export interface QualityFactor {
  id: string;
  name: string;
  on: boolean;
}

export type ScoreKey =
  | "attendance" | "gsl" | "caucus" | "time" | "motionRaised" | "motionPassed" | "rtr" | "wp" | "dr" | "drPassed" | "js" | "decl";

export interface Settings {
  access: { chat: boolean; ownStatus: boolean; noApproval: boolean; delegateDocs: boolean };
  sound: { gavel: boolean; knockAt: number };
  clock: { startOnNext: boolean };
  motions: {
    order: CoreMotion[];
    enabled: Record<CoreMotion, boolean>;
    names: Record<MotionType, string>;
    /** chair = the EB decides, no vote */
    thresholds: Record<MotionType, "simple" | "two3" | "chair">;
    proposer: "last" | "first" | "none";
    cotwTimer: boolean;
  };
  docs: {
    wp: { one: string; many: string; abbr: string; max: number };
    dr: { one: string; many: string; abbr: string; max: number };
    js: { one: string; many: string; abbr: string; max: number };
    decl: { one: string; many: string; abbr: string; max: number };
    approve: boolean;
    sponsorsLabel: string;
  };
  voting: {
    threshold: "simple" | "two3" | "consensus";
    abstain: boolean;
    countAbstain: boolean;
    withRights: boolean;
    pass: boolean;
    devices: boolean;
    veto: "off" | "p5" | "unanimous" | "custom";
    vetoCustom: string[];
    quorum: 0 | 0.25 | 0.34 | 0.5;
  };
  points: {
    src: Record<ScoreKey, { on: boolean; pts: number }>;
    blend: number; // % objective (0..100)
    quality: { on: boolean; factors: QualityFactor[]; max: number };
    /** ask the EB for marks after each GSL / mod caucus speech */
    ask: boolean;
    /** marks for a Point of Parliamentary Inquiry or Clarification (ROP) */
    pointMarks: number;
    /** marks taken off when a Point of Information source never arrives */
    sourcePenalty: number;
  };
}

export interface Note {
  text: string;
  r: Record<string, number>;
  at: number;
}

export interface Member {
  kind: "chair" | "delegate" | "advisor";
  name: string;
  seat: string | null;
  chair: string | null;
  status: "in" | "waiting" | "out";
  at: number;
}

export interface ChatGroup {
  id: string;
  name: string;
  members: string[]; // participant keys: "c:<chairId>" | "s:<seatId>"
}

export interface RoomState {
  v: 1;
  phase: "setup" | "rollcall" | "live" | "ended";
  committee: { short: string; full: string; icon: string | null; topic: string };
  chairs: Chair[];
  seats: Seat[];
  /** attendance for the conference day the committee is on (see day) */
  att: Record<string, Att>;
  /** attendance saved for the other conference days, keyed by day number */
  attDays?: Record<string, Record<string, Att>>;
  everPresent: string[];
  devices: boolean | null;
  moderator: string | null; // chair id holding the gavel
  floor: Floor;
  gsl: SpeakerList;
  aside: Aside | null;
  motions: Motion[];
  docs: Doc[];
  intro: Intro | null;
  vote: Vote | null;
  settings: Settings;
  log: LogEntry[];
  segs: Segment[];
  notes: Record<string, Record<string, Note>>;
  adj: { id: string; seat: string; pts: number; reason: string; at: number; by: string }[];
  members: Record<string, Member>;
  groups: ChatGroup[];
  /** conference day the committee is on (1, 2, 3…) */
  day: number;
  amends: Amendment[];
  appeals: Appeal[];
  impeach: Impeachment[];
  censures: Censure[];
  ebChanges: EbChange[];
  /** the Emergency Debate in progress (endedAt set once it is over) */
  emergency: Emergency | null;
  presDrafts: PresDraft[];
  awards: Awards;
  announce: Announcement | null;
  mic: RoomMic;
  /** the session is being recorded to Drive; written by the server (syncRoomRec), never by an action */
  rec: { on: boolean; at: number };
  /** conference / event the committee belongs to (organizer grouping) */
  event: string;
  /** last speech id per speaker mode, used to show "+time" etc. */
  counter: number;
}

export type Actor =
  | { kind: "chair"; member: string; chair: string; organizer?: boolean }
  | { kind: "delegate"; member: string; seat: string }
  | { kind: "advisor"; member: string }
  | { kind: "system" };
