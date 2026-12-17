/**
 * SMJ Dais — pure action reducer. Runs in the browser (optimistic, instant UI)
 * and on the server (authoritative). It must stay deterministic: ids it
 * creates come from state.counter, time comes from ctx.now (server clock).
 */
import { findCountry } from "./countries";
import {
  compareMotions, computeResult, elapsed, modRoom, motionLabel, newTimer, pauseT, POINT_NAMES, presentSeats, remaining, repeatMessage, repeatOf, seatName, appealsLeft, censureOf, MAX_APPEALS_PER_DAY, emergencyOn, GOV_NAMES, presUsed, MAX_PRES, EMERGENCY_MAX_MODS,
  resetT, startT, vetoHolders, votingSeats,
} from "./derive";
import { migrate } from "./defaults";
import type {
  Actor, Amendment, Ballot, Doc, Floor, Gov, LogEntry, Motion, MotionType, PointStatus, DocKind, RoomState, Seat, Segment, Settings, Slot, SourceDue, SpeakerList,
  Vote, YieldKind,
} from "./types";

export class EngineError extends Error {
  constructor(message: string, public code = "INVALID") {
    super(message);
  }
}
const fail = (msg: string, code?: string): never => {
  throw new EngineError(msg, code);
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Action = { type: string; [k: string]: any };
export interface Ctx {
  now: number;
  actor: Actor;
}

export const MAX_MOTIONS = 5;
export const OPENING_MOTION = "Motion to begin the formal session";
const MAX_SEATS = 400;

// ─── Input helpers (actions arrive from the network) ───────────────

const str = (v: unknown, max = 200, field = "value"): string => {
  if (typeof v !== "string") fail(`${field} is required.`);
  return (v as string).trim().slice(0, max);
};
const optStr = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const id = (v: unknown, field = "id") => {
  const x = str(v, 40, field);
  if (!/^[\w-]{1,40}$/.test(x)) fail(`Invalid ${field}.`);
  return x;
};
const num = (v: unknown, min: number, max: number, field = "value") => {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) fail(`${field} must be a number.`);
  return Math.min(max, Math.max(min, Math.round(n)));
};

const nid = (s: RoomState) => `x${(++s.counter).toString(36)}`;

function seatOf(s: RoomState, seatId: unknown): Seat {
  const sid = id(seatId, "delegation");
  const seat = s.seats.find((x) => x.id === sid);
  if (!seat) fail("That delegation is not in this committee.");
  return seat as Seat;
}

function requirePresent(s: RoomState, seat: Seat) {
  if (censureOf(s, seat.id)) fail(`${seat.name} is censured and cannot take part right now.`, "CENSURED");
  const a = s.att[seat.id];
  if (a !== "P" && a !== "PV") fail(`${seat.name} is marked absent. Mark them present in Roll Call first.`, "ABSENT");
}

// ─── Segments & log ───────────────────────────────────────────────

function openSeg(s: RoomState, kind: Segment["kind"], title: string, by: string | null, now: number) {
  closeSeg(s, now);
  const seg: Segment = { id: nid(s), kind, title, by, at: now, end: null, day: s.day };
  s.segs.push(seg);
  return seg;
}
function closeSeg(s: RoomState, now: number) {
  const last = s.segs[s.segs.length - 1];
  if (last && last.end == null) last.end = now;
}
const segId = (s: RoomState) => s.segs[s.segs.length - 1]?.id ?? "";

function logSpeech(s: RoomState, slot: { seat: string; timer: { dur: number; at: number | null; used: number }; sp: string }, mode: Extract<LogEntry, { t: "speech" }>["mode"], now: number) {
  pauseT(slot.timer, now);
  const ms = Math.min(elapsed(slot.timer, now), Math.max(slot.timer.dur, 0) + 10 * 60_000);
  if (ms >= 1000) s.log.push({ t: "speech", id: slot.sp, seat: slot.seat, mode, ms, at: now, seg: segId(s), allot: Math.max(0, slot.timer.dur), day: s.day });
}

// ─── Speakers lists ───────────────────────────────────────────────

function listFor(s: RoomState, which?: unknown): { list: SpeakerList; mode: "gsl" | "mod" | "tour" } {
  if (which === "gsl" || (which == null && s.floor.k === "gsl")) return { list: s.gsl, mode: "gsl" };
  if (s.floor.k === "mod") return { list: s.floor.list, mode: "mod" };
  if (s.floor.k === "tour") return { list: s.floor.list, mode: "tour" };
  return fail("There is no speakers list on the floor right now.") as never;
}

function makeSlot(s: RoomState, seat: string, sec: number, extra = 0, from?: string): Slot {
  return { seat, timer: newTimer(sec * 1000 + extra), extra, sp: nid(s), ...(from ? { from } : {}) };
}

function slotFor(s: RoomState, mode: "gsl" | "mod" | "tour", list: SpeakerList, seat: string, now: number, extra = 0, from?: string): Slot {
  const slot = makeSlot(s, seat, list.sec, extra, from);
  if (mode === "mod" && s.floor.k === "mod") {
    const left = Math.max(0, remaining(s.floor.total, now));
    if (left < slot.timer.dur) slot.timer.dur = Math.max(left, 1000);
  }
  return slot;
}

function finishCur(s: RoomState, mode: "gsl" | "mod" | "tour", list: SpeakerList, now: number) {
  if (!list.cur) return;
  logSpeech(s, list.cur, mode, now);
  if (mode === "mod" && s.floor.k === "mod") pauseT(s.floor.total, now);
  if (mode === "tour" && s.floor.k === "tour") s.floor.done.push(list.cur.seat);
  if (list.pin === list.cur.seat) list.pin = null;
  list.cur = null;
}

function advance(s: RoomState, mode: "gsl" | "mod" | "tour", list: SpeakerList, now: number, extra = 0, from?: string) {
  finishCur(s, mode, list, now);
  const next = list.queue.shift();
  if (next) {
    list.cur = slotFor(s, mode, list, next, now, extra, from);
    if (s.settings.clock.startOnNext) startSlot(s, mode, list.cur, now);
  }
}

function startSlot(s: RoomState, mode: "gsl" | "mod" | "tour", slot: Slot, now: number) {
  startT(slot.timer, now);
  if (mode === "mod" && s.floor.k === "mod") startT(s.floor.total, now);
}

function pauseSlot(s: RoomState, mode: string, slot: Slot, now: number) {
  pauseT(slot.timer, now);
  if (mode === "mod" && s.floor.k === "mod") pauseT(s.floor.total, now);
}

function addToList(s: RoomState, mode: "gsl" | "mod" | "tour", list: SpeakerList, seat: Seat, now: number) {
  requirePresent(s, seat);
  if (list.queue.includes(seat.id)) fail(`${seat.name} is already on the list.`, "DUPLICATE");
  if (mode === "mod" && !modRoom(s, now).fits && list.cur) fail("The caucus has no time left for another speaker.", "QUEUE_FULL");
  if (!list.cur) {
    list.cur = slotFor(s, mode, list, seat.id, now);
    return;
  }
  if (list.pin && list.queue[list.queue.length - 1] === list.pin && seat.id !== list.pin) {
    list.queue.splice(list.queue.length - 1, 0, seat.id);
  } else list.queue.push(seat.id);
}

function finishAside(s: RoomState, now: number) {
  if (!s.aside) return;
  logSpeech(s, s.aside, s.aside.kind, now);
  s.aside = null;
}

// ─── Floor transitions ────────────────────────────────────────────

function leaveFloor(s: RoomState, now: number) {
  const f = s.floor;
  if (f.k === "mod" || f.k === "tour") finishCur(s, f.k, f.list, now);
  if (f.k === "cotw") cotwSwitch(s, f, null, now);
  if ((f.k === "unmod" || f.k === "custom" || f.k === "suspend") && f.timer) pauseT(f.timer, now);
  if (s.gsl.cur) pauseT(s.gsl.cur.timer, now);
}

function backToGsl(s: RoomState, now: number) {
  leaveFloor(s, now);
  const em = emergencyOn(s);
  if (em) {
    // no speakers' list in an Emergency Debate: back to the emergency floor
    const m: Motion = { id: em.motion, type: "emergency", topic: em.topic, name: "", by: null, total: Math.round(em.timer.dur / 1000), per: 0, order: "az", at: em.at };
    s.floor = { k: "custom", m, timer: null };
    openSeg(s, "custom", `Emergency Debate · ${em.topic}`, null, now);
    return;
  }
  s.floor = { k: "gsl" };
  openSeg(s, "gsl", "General Speakers' List", null, now);
}

function cotwSwitch(s: RoomState, f: Extract<Floor, { k: "cotw" }>, next: string | null, now: number) {
  if (f.cur && f.curAt != null) f.spoke[f.cur] = (f.spoke[f.cur] ?? 0) + (now - f.curAt);
  if (f.cur && f.sp) {
    const st = (f.spoke[f.cur] ?? 0) - (f.base ?? 0);
    if (st >= 1000) s.log.push({ t: "speech", id: f.sp, seat: f.cur, mode: "cotw", ms: st, at: now, seg: segId(s), day: s.day });
  }
  f.cur = next;
  f.sp = next ? nid(s) : null;
  f.base = next ? f.spoke[next] ?? 0 : 0;
  f.curAt = next && f.timer.at != null ? now : null;
}

function cotwPauseFlush(f: Extract<Floor, { k: "cotw" }>, now: number) {
  if (f.cur && f.curAt != null) {
    f.spoke[f.cur] = (f.spoke[f.cur] ?? 0) + (now - f.curAt);
    f.curAt = null;
  }
}

function orderSeats(s: RoomState, order: Motion["order"], first: string | null): string[] {
  const present = presentSeats(s);
  let ids: string[];
  if (order === "room") {
    const set = new Set(present.map((x) => x.id));
    ids = s.seats.filter((x) => set.has(x.id)).map((x) => x.id);
  } else {
    ids = present.map((x) => x.id);
    if (order === "za") ids.reverse();
  }
  if (first) {
    const i = ids.indexOf(first);
    if (i > 0) ids = [...ids.slice(i), ...ids.slice(0, i)];
  }
  return ids;
}

function acceptMotion(s: RoomState, m: Motion, now: number, pin?: unknown) {
  const title = motionLabel(s, m);
  if (m.type === "close") {
    // Closure of debate: move straight into voting on the next introduced draft.
    const next = s.docs.find((d) => d.kind === "dr" && d.status === "introduced");
    leaveFloor(s, now);
    s.floor = { k: "gsl" };
    if (next) openVote(s, next.id, now);
    return;
  }
  if (m.type === "censure") {
    // a motion to censure passed by 2/3: the EB still confirms (and says for how long) or overrules it
    const target = m.with?.[0];
    if (target) s.censures.push({ id: nid(s), seat: target, reason: m.topic, how: "motion", by: m.by, status: "passed", vote: null, until: null, day: s.day, at: now, endedAt: null });
    return;
  }
  leaveFloor(s, now);
  const by = m.by && s.seats.some((x) => x.id === m.by) ? m.by : null;
  const here = (x: string) => s.seats.some((y) => y.id === x) && (s.att[x] === "P" || s.att[x] === "PV") && !censureOf(s, x);
  switch (m.type) {
    case "challenge":
    case "ofoa":
    case "pres": {
      // a short speakers' list: challenger + challenged / for + against / the head of state
      const ids = (m.type === "challenge" ? [by, ...(m.with ?? [])] : m.type === "ofoa" ? m.with ?? [] : [by]).filter((x): x is string => !!x && here(x));
      const list: SpeakerList = { queue: [], cur: null, sec: m.per, pin: null };
      s.floor = { k: "mod", m, list, total: newTimer(m.total * 1000) };
      if (ids[0]) list.cur = makeSlot(s, ids[0], m.per);
      list.queue = ids.slice(1);
      if (m.type === "pres" && by) {
        const d = s.presDrafts.find((x) => x.seat === by && x.status === "approved");
        if (d) d.status = "used";
      }
      break;
    }
    case "qa":
      s.floor = { k: "qa", m, target: m.with?.[0] ?? "", max: m.n ?? 5, asks: [] };
      break;
    case "emergency": {
      const timer = newTimer(m.total * 1000);
      startT(timer, now);
      s.emergency = { motion: m.id, topic: m.topic, timer, at: now, day: s.day, endedAt: null };
      s.floor = { k: "custom", m, timer: null };
      break;
    }
    case "mod": {
      const list: SpeakerList = { queue: [], cur: null, sec: m.per, pin: null };
      s.floor = { k: "mod", m, list, total: newTimer(m.total * 1000) };
      // the proposer chooses to speak first or last (asked by the EB when the motion passes)
      const p = pin === "first" || pin === "last" || pin === "none" ? pin : s.settings.motions.proposer;
      if (by && (s.att[by] === "P" || s.att[by] === "PV")) {
        if (p === "first") list.cur = slotFor(s, "mod", list, by, now);
        else if (p === "last") {
          list.queue.push(by);
          list.pin = by;
        }
      }
      break;
    }
    case "unmod":
      s.floor = { k: "unmod", m, timer: newTimer(m.total * 1000) };
      break;
    case "cotw":
      s.floor = { k: "cotw", m, timer: newTimer(m.total * 1000), cur: null, curAt: null, spoke: {}, sp: null, base: 0 };
      break;
    case "tour": {
      const ids = orderSeats(s, m.order, by);
      const list: SpeakerList = { queue: ids.slice(1), cur: null, sec: m.per, pin: null };
      s.floor = { k: "tour", m, list, done: [] };
      if (ids[0]) list.cur = makeSlot(s, ids[0], m.per);
      break;
    }
    case "custom":
      s.floor = { k: "custom", m, timer: m.total > 0 ? newTimer(m.total * 1000) : null };
      break;
    case "suspend":
      s.floor = { k: "suspend", m, timer: m.total > 0 ? newTimer(m.total * 1000) : null };
      break;
  }
  openSeg(s, s.floor.k, m.topic ? `${title} · ${m.topic}` : title, by, now).motion = m.id;
}

function parseMotion(s: RoomState, raw: unknown, now: number): Motion {
  const r = (raw ?? {}) as Record<string, unknown>;
  const type = r.type as MotionType;
  if (!["mod", "unmod", "tour", "cotw", "custom", "suspend", "close", "challenge", "qa", "ofoa", "pres", "censure", "emergency"].includes(type)) fail("Choose a motion type.");
  const by = r.by ? seatOf(s, r.by).id : null;
  const m: Motion = {
    id: id(r.id, "motion id"),
    type,
    topic: optStr(r.topic, 160),
    name: optStr(r.name, 120),
    by,
    total: num(r.total ?? 0, 0, 6 * 3600, "Total time"),
    per: num(r.per ?? 0, 0, 3600, "Speaking time"),
    order: r.order === "za" || r.order === "room" ? r.order : "az",
    at: now,
  };
  if (type === "mod") {
    if (!m.topic) fail("A moderated caucus needs an agenda.");
    if (m.total < 10 || m.per < 5) fail("Set a total time and a speaking time.");
    if (m.per > m.total) fail("Speaking time cannot be longer than the total time.");
  }
  if ((type === "unmod" || type === "cotw") && m.total < 10) fail("Set a total time.");
  if (type === "tour") {
    if (m.per < 5) fail("Set a speaking time per delegate.");
    m.total = m.per * presentSeats(s).length;
  }
  if (type !== "custom") m.name = "";
  const others = (v: unknown) => [...new Set((Array.isArray(v) ? v : []).slice(0, 40).map((x: unknown) => seatOf(s, x).id))] as string[];
  const em = emergencyOn(s);
  if (em) {
    // Emergency Debate rules
    if (type === "pres") fail("There is no Presidential Statement during an Emergency Debate.");
    if (type === "emergency") fail("An Emergency Debate is already in progress.");
    if (type === "mod") {
      const mods = s.segs.filter((g) => g.kind === "mod" && g.at >= em.at).length;
      if (mods >= EMERGENCY_MAX_MODS) fail(`An Emergency Debate allows at most ${EMERGENCY_MAX_MODS} moderated caucuses.`);
    }
  }
  switch (type) {
    case "challenge": {
      // informal debate between two or more delegations: chair approval only, max 3 minutes, not extendable
      if (!by) fail("Who is challenging?");
      m.with = others(r.with).filter((x) => x !== by);
      if (!m.with.length) fail("Choose the delegation(s) being challenged.");
      if (!m.topic) fail("What is the challenge about?");
      m.total = Math.min(m.total || 180, 180);
      if (m.total < 10) fail("Set the time (up to 3 minutes).");
      m.per = Math.min(m.per || 60, m.total);
      m.answer = r.answer === "accepted" || r.answer === "denied" ? r.answer : null;
      break;
    }
    case "qa": {
      if (!by) fail("Who raised the Q&A session?");
      const t = others(r.with).filter((x) => x !== by);
      if (!t.length) fail("Which delegation answers the questions?");
      m.with = [t[0]];
      m.n = num(r.n ?? 5, 1, 5, "Questions");
      m.total = 0;
      m.per = 0;
      break;
    }
    case "ofoa": {
      // before a vote: one speaker for, one against, 60 or 90 seconds (the EB chooses)
      m.per = m.per === 90 ? 90 : 60;
      m.total = m.per * 2;
      const w = (Array.isArray(r.with) ? r.with : []).slice(0, 2).map((x: unknown) => seatOf(s, x).id);
      if (w.length !== 2) fail("Choose who speaks for and who speaks against.");
      if (w[0] === w[1]) fail("The speaker for and the speaker against must be different delegations.");
      m.with = w;
      break;
    }
    case "pres": {
      if (!by) fail("Which delegation gives the Presidential Statement?");
      const gov = (["pm", "president", "monarch", "other"] as Gov[]).find((g) => g === r.gov) ?? fail("Choose the form of government.");
      m.gov = gov;
      m.leader = str(r.leader, 80, "Leader");
      if (m.leader.length < 2) fail("Write the name of the head of state or government.");
      m.text = optStr(r.text, 4000);
      m.per = num(r.per || 90, 10, 600, "Time");
      m.total = m.per;
      if (presUsed(s, by!, m.id) >= MAX_PRES) fail(`${seatName(s, by!)} has given ${MAX_PRES} Presidential Statements, the most allowed.`, "PRES_LIMIT");
      break;
    }
    case "censure": {
      if (!by) fail("Which delegation moves the censure?");
      const t = others(r.with).filter((x) => x !== by);
      if (!t.length) fail("Which delegation should be censured?");
      if (censureOf(s, t[0])) fail(`${seatName(s, t[0])} is already censured.`);
      m.with = [t[0]];
      if (m.topic.length < 3) fail("Write why the delegation should be censured.");
      m.total = 0;
      m.per = 0;
      break;
    }
    case "emergency": {
      if (!m.topic) fail("What is the emergency?");
      if (m.total < 60 || m.total > 3 * 3600) fail("An Emergency Debate lasts up to 3 hours.");
      const members = s.seats.filter((x) => !x.observer).length;
      const need = Math.ceil(members / 5);
      if (presentSeats(s).length < need) fail(`One fifth of the committee (${need}) must be present for an Emergency Debate.`);
      m.per = 0;
      break;
    }
  }
  return m;
}

/** A question in a Q&A session or to the head of state after a Presidential Statement. */
function logAsk(s: RoomState, seat: string, target: string, follow: boolean, motion: string, now: number) {
  const aid = nid(s);
  s.log.push({ t: "ask", id: aid, seat, target, follow, motion, at: now, seg: segId(s), day: s.day });
  return aid;
}

// ─── Documents ────────────────────────────────────────────────────

function docCode(s: RoomState, kind: DocKind) {
  const n = s.docs.filter((d) => d.kind === kind).length + 1;
  return `${s.settings.docs[kind].abbr} 1/${n}`;
}

function markDocSubmitted(s: RoomState, d: Doc, now: number) {
  d.status = "submitted";
  s.log.push({ t: "doc", id: nid(s), doc: d.id, kind: d.kind, seats: [...new Set([...(d.authors ?? []), ...d.sponsors])], at: now, day: s.day });
}

// ─── Voting ───────────────────────────────────────────────────────

function openVote(s: RoomState, docId: string | null, now: number, title?: string) {
  const doc = docId ? s.docs.find((d) => d.id === docId) : null;
  if (docId && !doc) fail("Document not found.");
  s.vote = {
    id: nid(s),
    doc: doc?.id ?? null,
    title: doc ? `${doc.code} · ${doc.title}` : title?.trim() || "Substantive vote",
    phase: "setup",
    seq: [],
    second: [],
    idx: 0,
    ballots: {},
    vetoes: [],
    devices: s.settings.voting.devices,
    revealed: false,
    rights: { list: [], idx: 0, sec: 60, timer: newTimer(60_000) },
    result: null,
    at: now,
  };
}

function needVote(s: RoomState, phase?: Vote["phase"]): Vote {
  if (!s.vote) fail("No vote is open.");
  if (phase && s.vote!.phase !== phase) fail("That is not possible at this stage of the vote.");
  return s.vote!;
}

export function nextBallotIdx(v: Vote): number {
  for (let i = 0; i < v.seq.length; i++) {
    const seat = v.seq[i];
    const isSecond = i > v.seq.indexOf(seat);
    const b = v.ballots[seat];
    if (!b) return i;
    if (isSecond && b === "P") return i;
  }
  return v.seq.length;
}

export function allowedBallots(s: RoomState, v: Vote, seat: string, idx: number): Ballot[] {
  const isSecond = idx > v.seq.indexOf(seat);
  const cfg = s.settings.voting;
  // Amendments: a straight Yes / No (/ Abstain) vote — no pass, no rights.
  if (v.amend) return cfg.abstain && s.att[seat] !== "PV" ? ["Y", "A", "N"] : ["Y", "N"];
  const out: Ballot[] = ["Y"];
  if (cfg.withRights) out.push("YR");
  if (!isSecond && cfg.abstain && s.att[seat] !== "PV") out.push("A");
  if (!isSecond && cfg.pass) out.push("P");
  if (cfg.withRights) out.push("NR");
  out.push("N");
  return out;
}

function castBallot(s: RoomState, v: Vote, seat: string, b: Ballot, idx: number) {
  const ok = allowedBallots(s, v, seat, idx);
  if (!ok.includes(b)) {
    if (b === "A" && s.att[seat] === "PV") fail("Present and voting delegations cannot abstain.");
    fail("That ballot is not allowed for this delegation.");
  }
  const prev = v.ballots[seat];
  const isSecond = idx > v.seq.indexOf(seat);
  // Re-voting on the first occurrence after a Pass: drop the second-round slot.
  if (!isSecond && prev === "P" && b !== "P") {
    const j = v.seq.lastIndexOf(seat);
    if (j > v.seq.indexOf(seat)) v.seq.splice(j, 1);
    v.second = v.second.filter((x) => x !== seat);
  }
  v.ballots[seat] = b;
  if (b === "P" && !v.second.includes(seat)) {
    v.second.push(seat);
    v.seq.push(seat);
  }
  const holders = vetoHolders(s);
  v.vetoes = v.vetoes.filter((x) => x !== seat);
  if ((b === "N" || b === "NR") && holders.has(seat) && !v.amend) v.vetoes.push(seat);
  v.idx = nextBallotIdx(v);
}

function finishVote(s: RoomState, v: Vote, now: number) {
  v.result = computeResult(s, v, now);
  v.phase = "result";
  v.revealed = true;
  s.log = s.log.filter((e) => !(e.t === "vote" && e.id === v.id));
  s.log.push({
    t: "vote", id: v.id, doc: v.doc, title: v.title, outcome: v.result.outcome, at: now, amend: v.amend ?? null,
    ballots: { ...v.ballots }, yes: v.result.yes, no: v.result.no, abs: v.result.abs, day: s.day,
  });
  if (v.amend) {
    const am = s.amends.find((x) => x.id === v.amend);
    if (am) {
      am.status = v.result.outcome === "passed" ? "passed" : "failed";
      am.result = { yes: v.result.yes, no: v.result.no, abs: v.result.abs, how: "vote" };
      am.decidedAt = now;
    }
    return;
  }
  const doc = v.doc ? s.docs.find((d) => d.id === v.doc) : null;
  if (doc) {
    if (v.result.outcome === "passed") doc.status = "passed";
    else if (v.result.outcome === "vetoed") doc.status = "vetoed";
    else if (v.result.outcome === "failed") doc.status = "failed";
  }
}

function undoVoteResult(s: RoomState, v: Vote) {
  s.log = s.log.filter((e) => !(e.t === "vote" && e.id === v.id));
  if (v.amend) {
    const am = s.amends.find((x) => x.id === v.amend);
    if (am && v.result) {
      am.status = "voting";
      am.result = null;
      am.decidedAt = null;
    }
    v.result = null;
    return;
  }
  const doc = v.doc ? s.docs.find((d) => d.id === v.doc) : null;
  if (doc && ["passed", "failed", "vetoed"].includes(doc.status)) doc.status = "introduced";
  v.result = null;
}

// ─── Yields, points, remarks ──────────────────────────────────────

type YieldE = Extract<LogEntry, { t: "yield" }>;
type PointE = Extract<LogEntry, { t: "point" }>;

const chairOf = (actor: Actor) => (actor.kind === "chair" ? actor.chair : "");

/** Delegations named in a yield (no limit), present, without the speaker. */
function seatList(s: RoomState, v: unknown, not: string): string[] {
  if (v == null) return [];
  if (!Array.isArray(v)) fail("Choose the delegations.");
  const out: string[] = [];
  for (const x of (v as unknown[]).slice(0, MAX_SEATS)) {
    const seat = seatOf(s, x);
    if (seat.id === not || out.includes(seat.id)) continue;
    out.push(seat.id);
  }
  return out;
}

function pointOf(s: RoomState, pid: unknown): PointE {
  const k = id(pid, "point");
  const e = s.log.find((x): x is PointE => x.t === "point" && x.id === k);
  if (!e) fail("That point is no longer on record.");
  return e as PointE;
}

/** { day } = by the end of that conference day; { at } = by a clock time. */
function parseDue(v: unknown, fallbackDay: number): SourceDue {
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    if (o.at != null) return { at: num(o.at, 0, 9e15, "Due time") };
    if (o.day != null) return { day: num(o.day, 1, 30, "Due day") };
  }
  return { day: fallbackDay };
}

// ─── Censure ──────────────────────────────────────────────────────

function tally3(a: Action) {
  const yes = num(a.yes ?? 0, 0, 400, "In favour");
  const no = num(a.no ?? 0, 0, 400, "Against");
  const abs = num(a.abs ?? 0, 0, 400, "Abstentions");
  if (yes + no + abs === 0) fail("Enter the vote counts.");
  return { yes, no, abs };
}

/** null = until the EB lifts it; a number = until the end of that day. */
function censureUntil(s: RoomState, v: unknown): number | null {
  if (v == null || v === "lift") return null;
  return num(v, s.day, s.day + 30, "Censured until day");
}

/** A censured delegation leaves the floor: off the speakers' lists and the motions it raised stay. */
function leaveForCensure(s: RoomState, seat: string, now: number) {
  const lists = [s.gsl, ...(s.floor.k === "mod" || s.floor.k === "tour" ? [s.floor.list] : [])];
  for (const l of lists) {
    l.queue = l.queue.filter((x) => x !== seat);
    if (l.cur?.seat === seat) {
      logSpeech(s, l.cur, l === s.gsl ? "gsl" : (s.floor.k as "mod"), now);
      l.cur = null;
    }
  }
  if (s.aside?.seat === seat) s.aside = null;
}

// ─── Settings ─────────────────────────────────────────────────────

const SETTINGS_SECTIONS = ["access", "sound", "clock", "motions", "docs", "voting", "points"] as const;

function patchSettings(s: RoomState, section: unknown, value: unknown) {
  if (!SETTINGS_SECTIONS.includes(section as never)) fail("Unknown settings section.");
  const key = section as keyof Settings;
  if (!value || typeof value !== "object") fail("Invalid settings.");
  const cur = s.settings[key] as unknown as Record<string, unknown>;
  const v = value as Record<string, unknown>;
  for (const [k, val] of Object.entries(v)) {
    if (!(k in cur)) continue;
    const old = cur[k];
    if (typeof old === "boolean") cur[k] = !!val;
    else if (typeof old === "number") cur[k] = typeof val === "number" && Number.isFinite(val) ? val : old;
    else if (typeof old === "string") cur[k] = typeof val === "string" ? val.slice(0, 80) : old;
    else if (Array.isArray(old)) cur[k] = Array.isArray(val) ? val.slice(0, 400) : old;
    else if (old && typeof old === "object" && val && typeof val === "object") cur[k] = JSON.parse(JSON.stringify(val)).constructor === Object ? { ...(old as object), ...(val as object) } : old;
  }
  // sanity
  const st = s.settings;
  st.sound.knockAt = Math.min(120, Math.max(0, Math.round(st.sound.knockAt)));
  st.points.blend = Math.min(100, Math.max(0, Math.round(st.points.blend)));
  st.points.quality.max = Math.min(100, Math.max(2, Math.round(st.points.quality.max)));
  st.points.pointMarks = Math.min(100, Math.max(0, Math.round(st.points.pointMarks)));
  st.points.sourcePenalty = Math.min(100, Math.max(0, Math.round(st.points.sourcePenalty)));
  st.docs.wp.max = Math.max(0, Math.round(st.docs.wp.max));
  st.docs.dr.max = Math.max(0, Math.round(st.docs.dr.max));
  st.docs.js.max = Math.max(0, Math.round(st.docs.js.max));
  if (![0, 0.25, 0.34, 0.5].includes(st.voting.quorum)) st.voting.quorum = 0;
  const order = st.motions.order.filter((x) => ["cotw", "tour", "unmod", "mod"].includes(x));
  st.motions.order = [...new Set(order)].length === 4 ? ([...new Set(order)] as typeof order) : ["cotw", "tour", "unmod", "mod"];
}

// ─── Permissions ──────────────────────────────────────────────────

const MODERATOR_ONLY = /^(q\.|sp\.|gsl\.|aside\.|rtr\.|motion\.|caucus\.|clock\.|cotw\.|intro\.|vote\.(?!cast)|amend\.(vote|record)|session\.(begin|motion)|yield\.|point\.|qa\.|emergency\.|att\.all|day\.set)/;

export function checkPermission(s: RoomState, a: Action, actor: Actor) {
  if (actor.kind === "system") return;
  if (a.type === "awards.review" && !(actor.kind === "chair" && actor.organizer)) fail("Only the Secretariat General can approve awards.", "FORBIDDEN");
  if (a.type === "impeach.decide" && !(actor.kind === "chair" && actor.organizer)) fail("Only the Secretariat General decides an impeachment.", "FORBIDDEN");
  if (actor.kind === "advisor") fail("Faculty advisors have a view-only seat.", "FORBIDDEN");
  if (actor.kind === "delegate") {
    const m = s.members[actor.member];
    if (!m || m.status !== "in") fail("Wait for the chair to let you in.", "FORBIDDEN");
    // appeals and impeachment requests come from any delegate, even a censured one
    if (a.type === "appeal.raise" || a.type === "impeach.raise") return;
    if (censureOf(s, actor.seat)) fail("You have been censured. You cannot take part in this committee session.", "CENSURED");
    if (a.type === "pres.draft") return;
    if (a.type === "att.set") {
      if (!s.settings.access.ownStatus) fail("The chair has turned off self roll call.", "FORBIDDEN");
      if (a.id !== actor.seat) fail("You can only change your own status.", "FORBIDDEN");
      return;
    }
    if (a.type === "vote.cast") {
      if (a.seat !== actor.seat) fail("You can only vote for your own delegation.", "FORBIDDEN");
      if (!s.vote?.devices) fail("Voting happens by roll call in the room.", "FORBIDDEN");
      return;
    }
    if (a.type === "doc.submit" || a.type === "doc.final" || a.type === "amend.raise" || a.type === "amend.edit" || a.type === "amend.withdraw") {
      if (!s.settings.access.delegateDocs) fail("Document submission from devices is turned off.", "FORBIDDEN");
      if (a.type === "doc.final" && a.clear) fail("Only the chair can do that.", "FORBIDDEN");
      return;
    }
    fail("Only the chair can do that.", "FORBIDDEN");
  }
  if (actor.kind === "chair" && !actor.organizer && s.moderator && s.moderator !== actor.chair && MODERATOR_ONLY.test(a.type)) {
    const name = s.chairs.find((c) => c.id === s.moderator)?.name ?? "Another chair";
    fail(`${name} has the gavel. Take the gavel to run the floor.`, "NOT_MODERATOR");
  }
}

// ─── Reducer ──────────────────────────────────────────────────────

export function apply(input: RoomState, a: Action, ctx: Ctx): RoomState {
  const s = migrate(structuredClone(input));
  checkPermission(s, a, ctx.actor);
  reduce(s, a, ctx);
  if (s.log.length > 5000) s.log = s.log.slice(-5000);
  return s;
}

function reduce(s: RoomState, a: Action, { now, actor }: Ctx) {
  switch (a.type) {
    // ── Setup ──────────────────────────────────────────────────────
    case "committee.set": {
      const c = s.committee;
      if ("short" in a) c.short = optStr(a.short, 60);
      if ("full" in a) c.full = optStr(a.full, 120);
      if ("icon" in a) c.icon = a.icon ? optStr(a.icon, 12) : null;
      if ("topic" in a) c.topic = optStr(a.topic, 200);
      return;
    }
    case "chairs.set": {
      const list = Array.isArray(a.chairs) ? a.chairs : [];
      s.chairs = list
        .slice(0, 12)
        .map((c: { id: unknown; name: unknown; role?: unknown }) => {
          const role = optStr(c.role, 40);
          return { id: id(c.id, "chair id"), name: str(c.name, 60, "Chair name"), ...(role ? { role } : {}) };
        })
        .filter((c: { name: string }) => c.name);
      if (s.moderator && !s.chairs.some((c) => c.id === s.moderator)) s.moderator = null;
      return;
    }
    case "chair.add": {
      const name = str(a.name, 60, "Name");
      if (!name) fail("Enter a name.");
      if (s.chairs.length >= 12) fail("A committee can have at most 12 chairs.");
      s.chairs.push({ id: id(a.id, "chair id"), name });
      return;
    }
    case "seats.add": {
      const list = Array.isArray(a.seats) ? a.seats : [];
      const names = new Set(s.seats.map((x) => x.name.toLowerCase()));
      for (const raw of list) {
        if (s.seats.length >= MAX_SEATS) fail(`A committee can have at most ${MAX_SEATS} delegations.`);
        const name = str(raw?.name, 80, "Delegation name");
        if (!name || names.has(name.toLowerCase())) continue;
        const known = findCountry(name);
        const iso = typeof raw?.iso === "string" && /^[a-z-]{2,8}$/.test(raw.iso) ? raw.iso : known?.iso ?? null;
        const seat: Seat = { id: id(raw?.id, "seat id"), name: known?.name ?? name, iso, observer: !!raw?.observer };
        const person = optStr(raw?.person, 80);
        const school = optStr(raw?.school, 120);
        if (person) seat.person = person;
        if (school) seat.school = school;
        s.seats.push(seat);
        names.add(name.toLowerCase());
        if (s.phase !== "setup") s.att[s.seats[s.seats.length - 1].id] = "A";
      }
      return;
    }
    case "seat.remove": {
      const seat = seatOf(s, a.id);
      s.seats = s.seats.filter((x) => x.id !== seat.id);
      delete s.att[seat.id];
      for (const k of Object.keys(s.attDays ?? {})) delete s.attDays![k][seat.id];
      s.gsl.queue = s.gsl.queue.filter((x) => x !== seat.id);
      if (s.gsl.cur?.seat === seat.id) s.gsl.cur = null;
      if (s.floor.k === "mod" || s.floor.k === "tour") {
        s.floor.list.queue = s.floor.list.queue.filter((x) => x !== seat.id);
        if (s.floor.list.cur?.seat === seat.id) s.floor.list.cur = null;
      }
      s.settings.voting.vetoCustom = s.settings.voting.vetoCustom.filter((x) => x !== seat.id);
      return;
    }
    case "seat.observer": {
      const seat = seatOf(s, a.id);
      seat.observer = !!a.on;
      if (seat.observer && s.att[seat.id] === "PV") s.att[seat.id] = "P";
      return;
    }
    case "seat.person": {
      const seat = seatOf(s, a.id);
      if ("person" in a) seat.person = optStr(a.person, 80) || undefined;
      if ("school" in a) seat.school = optStr(a.school, 120) || undefined;
      return;
    }
    case "event.set":
      s.event = optStr(a.event, 80);
      return;
    case "seat.rename": {
      const seat = seatOf(s, a.id);
      const name = str(a.name, 80, "Name");
      if (name) {
        seat.name = name;
        seat.iso = findCountry(name)?.iso ?? seat.iso;
      }
      return;
    }
    case "session.start": {
      if (!s.seats.length) fail("Add at least one delegation.");
      if (!s.committee.short && !s.committee.full) fail("Give the committee a name.");
      s.phase = "rollcall";
      for (const seat of s.seats) s.att[seat.id] ??= "A";
      return;
    }

    // ── Roll call ──────────────────────────────────────────────────
    case "att.set": {
      const seat = seatOf(s, a.id);
      const v = a.v;
      if (v !== "A" && v !== "P" && v !== "PV") fail("Invalid status.");
      if (v === "PV" && seat.observer) fail("Observers cannot be present and voting.");
      s.att[seat.id] = v;
      if (v !== "A" && !s.everPresent.includes(seat.id)) s.everPresent.push(seat.id);
      return;
    }
    case "att.all": {
      const v = a.v;
      if (v !== "A" && v !== "P" && v !== "PV") fail("Invalid status.");
      for (const seat of s.seats) {
        s.att[seat.id] = v === "PV" && seat.observer ? "P" : v;
        if (v !== "A" && !s.everPresent.includes(seat.id)) s.everPresent.push(seat.id);
      }
      return;
    }
    case "devices.set":
      s.devices = !!a.on;
      return;
    case "session.begin": {
      if (!presentSeats(s).length) fail("Mark at least 1 delegate present.");
      if (s.phase === "rollcall" || s.phase === "setup") {
        s.phase = "live";
        const last = s.segs[s.segs.length - 1];
        if (!last || last.end != null || (last.day ?? 1) !== s.day) openSeg(s, "gsl", "General Speakers' List", null, now);
      }
      if (!s.moderator && actor.kind === "chair") s.moderator = actor.chair;
      return;
    }
    case "session.motion": {
      // "Motion to begin the formal session", raised by a delegation before
      // the roll call of each day. It goes to that delegation's record.
      const by = seatOf(s, a.by).id;
      const mid = `open-${s.day}`;
      const e = s.log.find((x) => x.t === "motion" && x.id === mid) as Extract<LogEntry, { t: "motion" }> | undefined;
      if (e) e.by = by;
      else s.log.push({ t: "motion", id: mid, type: "custom", title: OPENING_MOTION, by, outcome: "passed", at: now, seg: segId(s), detail: "", day: s.day });
      return;
    }
    case "session.end":
      leaveFloor(s, now);
      finishAside(s, now);
      closeSeg(s, now);
      s.phase = "ended";
      return;
    case "session.reopen":
      s.phase = "live";
      return;
    case "session.setup":
      if (s.phase !== "rollcall") fail("The session has already begun.");
      s.phase = "setup";
      return;
    case "gavel.take":
      if (actor.kind === "system") {
        const cid = id(a.chair, "chair");
        if (!s.chairs.some((c) => c.id === cid)) fail("Unknown chair.");
        s.moderator = cid;
        return;
      }
      if (actor.kind !== "chair") fail("Only chairs can moderate.");
      s.moderator = (actor as { chair: string }).chair;
      return;

    // ── Speakers lists (GSL / moderated caucus / tour de table) ─────
    case "q.add": {
      const { list, mode } = listFor(s, a.list);
      if (mode === "gsl" && emergencyOn(s)) fail("There is no speakers' list in an Emergency Debate.");
      addToList(s, mode, list, seatOf(s, a.seat), now);
      return;
    }
    case "q.remove": {
      const { list } = listFor(s, a.list);
      const sid = id(a.seat, "delegation");
      list.queue = list.queue.filter((x) => x !== sid);
      if (list.pin === sid) list.pin = null;
      return;
    }
    case "q.move": {
      const { list } = listFor(s, a.list);
      const from = num(a.from, 0, list.queue.length - 1);
      const to = num(a.to, 0, list.queue.length - 1);
      const [x] = list.queue.splice(from, 1);
      list.queue.splice(to, 0, x);
      if (list.pin && list.queue[list.queue.length - 1] !== list.pin) list.pin = null;
      return;
    }
    case "q.clear": {
      const { list } = listFor(s, a.list);
      list.queue = [];
      list.pin = null;
      return;
    }
    case "q.drop": {
      // remove the current (not yet started) speaker without logging a speech
      const { list, mode } = listFor(s, a.list);
      if (list.cur) {
        pauseSlot(s, mode, list.cur, now);
        if (elapsed(list.cur.timer, now) >= 1000) finishCur(s, mode, list, now);
        else list.cur = null;
      }
      const nxt = list.queue.shift();
      if (nxt) list.cur = slotFor(s, mode, list, nxt, now);
      return;
    }
    case "sp.next": {
      const { list, mode } = listFor(s, a.list);
      advance(s, mode, list, now);
      return;
    }
    case "sp.start": {
      const { list, mode } = listFor(s, a.list);
      if (!list.cur) advance(s, mode, list, now);
      if (!list.cur) fail("Add delegates to the list first.");
      if (mode === "mod" && s.floor.k === "mod" && remaining(s.floor.total, now) <= 0) fail("The caucus time has run out. Extend it or end the caucus.");
      startSlot(s, mode, list.cur!, now);
      return;
    }
    case "sp.pause": {
      const { list, mode } = listFor(s, a.list);
      if (list.cur) pauseSlot(s, mode, list.cur, now);
      return;
    }
    case "sp.toggle": {
      const { list, mode } = listFor(s, a.list);
      if (list.cur && list.cur.timer.at != null) pauseSlot(s, mode, list.cur, now);
      else reduce(s, { type: "sp.start", list: a.list }, { now, actor });
      return;
    }
    case "sp.reset": {
      const { list, mode } = listFor(s, a.list);
      if (!list.cur) return;
      pauseSlot(s, mode, list.cur, now);
      if (mode === "mod" && s.floor.k === "mod") s.floor.total.used = Math.max(0, s.floor.total.used - list.cur.timer.used);
      resetT(list.cur.timer);
      return;
    }
    case "sp.addtime": {
      const { list } = listFor(s, a.list);
      if (!list.cur) fail("No one is speaking.");
      const ms = num(a.sec, -600, 600, "Time") * 1000;
      list.cur!.timer.dur = Math.max(1000, list.cur!.timer.dur + ms);
      list.cur!.extra += ms;
      return;
    }
    case "gsl.time": {
      const { list } = listFor(s, a.list);
      list.sec = num(a.sec, 5, 1800, "Speaking time");
      if (list.cur && list.cur.timer.used === 0 && list.cur.timer.at == null) list.cur.timer.dur = list.sec * 1000 + list.cur.extra;
      return;
    }
    case "sp.yield": {
      // SMJMUN rules: yields happen only in the GSL.
      const { list, mode } = listFor(s, a.list);
      const pres = mode === "mod" && s.floor.k === "mod" && s.floor.m.type === "pres";
      if (mode !== "gsl" && !pres) fail("Yields are only allowed in the General Speakers' List.");
      if (pres && a.to !== "questions") fail("After a Presidential Statement the head of state yields to questions.");
      const cur = list.cur;
      if (!cur) fail("No one is speaking.");
      if (cur!.yieldTo) fail("This speaker has already yielded.");
      const left = Math.max(0, remaining(cur!.timer, now));
      const yielder = cur!.seat;
      const kind = a.to === "next" || a.to === "chair" || a.to === "questions" || a.to === "comments" ? (a.to as YieldKind) : fail("Choose how the delegate yields.");
      const yid = nid(s);
      const entry: YieldE = { t: "yield", id: yid, kind, seat: yielder, to: [], sp: cur!.sp, ms: left, at: now, seg: segId(s), day: s.day };
      if (kind === "next") {
        const nxt = list.queue[0];
        if (!nxt) fail("There is no next speaker to yield to.");
        entry.to = [nxt];
        finishCur(s, mode, list, now);
        list.queue.shift();
        list.cur = slotFor(s, mode, list, nxt, now, left, yielder);
        list.cur.yielded = left;
      } else if (kind === "chair") {
        finishCur(s, mode, list, now);
        const nxt = list.queue.shift();
        if (nxt) list.cur = slotFor(s, mode, list, nxt, now);
      } else {
        // questions / comments: the speaker stays on the floor and uses the time left
        entry.to = seatList(s, a.seats, yielder);
        cur!.yieldTo = { id: yid, kind };
      }
      s.log.push(entry);
      return;
    }
    case "yield.who": {
      const e = s.log.find((x): x is YieldE => x.t === "yield" && x.id === a.id);
      if (!e) fail("That yield is no longer on record.");
      if (e!.kind !== "questions" && e!.kind !== "comments") fail("Only yields to questions or comments list delegates.");
      e!.to = seatList(s, a.seats, e!.seat);
      return;
    }

    // ── Points from the floor ──────────────────────────────────────
    case "point.raise": {
      const kind = (["ppp", "ppi", "poi", "poc"] as const).find((k) => k === a.kind) ?? fail("Choose the point.");
      if (kind !== "ppp" && emergencyOn(s)) fail("Only a Point of Personal Privilege is allowed in an Emergency Debate.");
      const by = a.by == null ? null : seatOf(s, a.by).id;
      const on = a.on == null ? null : seatOf(s, a.on).id;
      const source = optStr(a.source, 200) || null;
      let status: PointStatus = "ok";
      let due: SourceDue | null = null;
      if (kind === "poi") {
        if (!on) fail("Who does the Point of Information ask for a source?");
        if (source) status = "given";
        else {
          status = "pending";
          due = parseDue(a.due, s.day + 1);
        }
      }
      const marks = kind === "ppi" || kind === "poc" ? num(a.marks ?? 0, 0, 100, "Marks") : 0;
      const pid = typeof a.id === "string" ? id(a.id, "point") : nid(s);
      if (s.log.some((x) => x.t === "point" && x.id === pid)) fail("That point is already on record.");
      s.log.push({ t: "point", id: pid, kind, by, on, source, due, status, marks, note: optStr(a.note, 500), at: now, seg: segId(s), day: s.day, ...(status === "given" ? { settledAt: now } : {}) });
      if (marks && by) s.adj.push({ id: nid(s), seat: by, pts: marks, reason: `${POINT_NAMES[kind]} (ROP)`, at: now, by: chairOf(actor) });
      return;
    }
    case "point.marks": {
      // marks asked after the point was recorded (the EB's pop-up)
      const e = pointOf(s, a.id);
      if (e.kind !== "ppi" && e.kind !== "poc") fail("Only Parliamentary Inquiry and Clarification carry marks.");
      if (!e.by) fail("Record who raised the point first.");
      const marks = num(a.marks, 0, 100, "Marks");
      const diff = marks - e.marks;
      e.marks = marks;
      if (diff) s.adj.push({ id: nid(s), seat: e.by!, pts: diff, reason: `${POINT_NAMES[e.kind]} (ROP)`, at: now, by: chairOf(actor) });
      return;
    }
    case "point.source": {
      const e = pointOf(s, a.id);
      if (e.kind !== "poi") fail("Only a Point of Information asks for a source.");
      e.source = str(a.source, 200, "Source");
      if (!e.source) fail("Write the source.");
      e.status = "given";
      e.settledAt = now;
      return;
    }
    case "point.due": {
      const e = pointOf(s, a.id);
      if (e.status !== "pending") fail("That source is not pending.");
      e.due = parseDue(a.due, s.day + 1);
      return;
    }
    case "point.settle": {
      // source never came: take marks off, write a remark, or let it go
      const e = pointOf(s, a.id);
      if (e.status !== "pending") fail("That source is not pending.");
      const how = a.how === "deduct" || a.how === "remark" || a.how === "waive" ? a.how : fail("Choose what to do.");
      const text = optStr(a.remark, 500);
      const owner = e.on!;
      if (how === "deduct") {
        const pts = num(a.pts ?? s.settings.points.sourcePenalty, 1, 100, "Marks");
        s.adj.push({ id: nid(s), seat: owner, pts: -pts, reason: `No source for a Point of Information${text ? ` · ${text}` : ""}`.slice(0, 200), at: now, by: chairOf(actor) });
        e.status = "deducted";
        e.marks = -pts;
      } else if (how === "remark") {
        if (!text) fail("Write the remark.");
        e.status = "remarked";
      } else e.status = "waived";
      if (text) e.note = text;
      if (text && how !== "deduct") s.log.push({ t: "remark", id: nid(s), seat: owner, text, pts: 0, ctx: "Point of Information: source not given", ref: e.id, by: chairOf(actor), at: now, seg: segId(s), day: s.day });
      e.settledAt = now;
      return;
    }

    // ── Appeals, impeachment, censure ──────────────────────────────
    case "appeal.raise": {
      // a delegate's complaint to the EB (no vote); plea = follow-up to an earlier appeal
      const seat = actor.kind === "delegate" ? seatOf(s, actor.seat) : seatOf(s, a.seat);
      if (appealsLeft(s, seat.id) <= 0) fail(`${seat.name} has used both appeals for today (max ${MAX_APPEALS_PER_DAY} a day).`, "APPEAL_LIMIT");
      const text = str(a.text, 1000, "Appeal");
      if (text.length < 3) fail("Write what the appeal is about.");
      let parent: string | null = null;
      if (a.parent != null) {
        const p = s.appeals.find((x) => x.id === a.parent && x.seat === seat.id);
        if (!p) fail("Choose your earlier appeal to follow up.");
        parent = p!.id;
      }
      const aid = typeof a.id === "string" ? id(a.id, "appeal") : nid(s);
      if (s.appeals.some((x) => x.id === aid)) fail("Duplicate appeal.");
      s.appeals.push({ id: aid, seat: seat.id, kind: parent ? "plea" : "appeal", parent, text, response: "", respondedBy: null, respondedAt: null, day: s.day, at: now });
      return;
    }
    case "appeal.respond": {
      if (actor.kind !== "chair" && actor.kind !== "system") fail("Only the Executive Board can answer an appeal.", "FORBIDDEN");
      const ap = s.appeals.find((x) => x.id === a.id) ?? fail("Appeal not found.");
      const text = str(a.response, 1000, "Action");
      if (!text) fail("Write what you did about the appeal.");
      Object.assign(ap, { response: text, respondedBy: chairOf(actor) || null, respondedAt: now });
      return;
    }
    case "impeach.raise": {
      const chair = s.chairs.find((c) => c.id === a.chair) ?? fail("Choose the member of the Executive Board.");
      const by = actor.kind === "delegate" ? actor.seat : a.by == null ? null : seatOf(s, a.by).id;
      const reason = str(a.reason, 1000, "Reason");
      if (reason.length < 3) fail("Write why the delegates want the change.");
      const iid = typeof a.id === "string" ? id(a.id, "impeachment") : nid(s);
      if (s.impeach.some((x) => x.id === iid)) fail("Duplicate impeachment.");
      if (s.impeach.some((x) => x.chair === (chair as { id: string }).id && (x.status === "raised" || x.status === "sent"))) fail("An impeachment of this member is already open.");
      s.impeach.push({ id: iid, chair: (chair as { id: string }).id, chairName: (chair as { name: string }).name, by, reason, status: "raised", vote: null, decision: null, day: s.day, at: now });
      return;
    }
    case "impeach.record": {
      // the committee's 2/3 vote; if it passes, the request goes to the Secretariat General
      const im = s.impeach.find((x) => x.id === a.id) ?? fail("Impeachment not found.");
      if (im.status !== "raised") fail("That impeachment has already been voted on.");
      const v = tally3(a);
      // 2/3 of the delegations present (or of the votes, if roll call was not taken today)
      const needed = Math.ceil(((presentSeats(s).length || v.yes + v.no + v.abs) * 2) / 3);
      im.vote = { ...v, needed };
      im.status = v.yes >= needed && v.yes > 0 ? "sent" : "failed";
      return;
    }
    case "impeach.decide": {
      const im = s.impeach.find((x) => x.id === a.id) ?? fail("Impeachment not found.");
      if (im.status !== "sent") fail("Only an impeachment the committee passed can be decided.");
      const note = optStr(a.note, 500);
      const by = optStr(a.by, 80) || "Secretariat General";
      if (a.accept) {
        const newName = str(a.newName, 60, "New member");
        if (newName.length < 2) fail("Enter the name of the new member of the Executive Board.");
        const chair = s.chairs.find((c) => c.id === im.chair);
        // nothing is skipped from the records: the old name stays in ebChanges and the impeachment
        if (chair) {
          s.ebChanges.push({ chair: chair.id, from: chair.name, to: newName, impeach: im.id, at: now, day: s.day });
          chair.name = newName;
        }
        im.status = "accepted";
        im.decision = { by, note, newName, at: now };
      } else {
        im.status = "declined";
        im.decision = { by, note, newName: "", at: now };
      }
      return;
    }
    case "censure.raise": {
      if (actor.kind !== "chair" && actor.kind !== "system") fail("Only the Executive Board records a censure.", "FORBIDDEN");
      const seat = seatOf(s, a.seat);
      const reason = str(a.reason, 500, "Reason");
      if (reason.length < 3) fail("Write why the delegate is censured.");
      if (censureOf(s, seat.id)) fail(`${seat.name} is already censured.`);
      const how = a.how === "motion" ? "motion" : "eb";
      const by = how === "motion" && a.by != null ? seatOf(s, a.by).id : null;
      if (by === seat.id) fail("A delegate cannot move to censure themselves.");
      const cid = typeof a.id === "string" ? id(a.id, "censure") : nid(s);
      if (s.censures.some((x) => x.id === cid)) fail("Duplicate censure.");
      s.censures.push({ id: cid, seat: seat.id, reason, how, by, status: how === "eb" ? "active" : "voting", vote: null, until: how === "eb" ? censureUntil(s, a.until) : null, day: s.day, at: now, endedAt: null });
      if (how === "eb") leaveForCensure(s, seat.id, now);
      return;
    }
    case "censure.record": {
      const c = s.censures.find((x) => x.id === a.id) ?? fail("Censure not found.");
      if (c.status !== "voting") fail("That censure has already been voted on.");
      const v = tally3(a);
      const needed = Math.ceil(((presentSeats(s).filter((x) => x.id !== c.seat).length || v.yes + v.no + v.abs) * 2) / 3);
      c.vote = { ...v, needed };
      c.status = v.yes >= needed && v.yes > 0 ? "passed" : "failed";
      return;
    }
    case "censure.decide": {
      // the EB can still overrule a censure the committee passed
      const c = s.censures.find((x) => x.id === a.id) ?? fail("Censure not found.");
      if (c.status !== "passed") fail("Only a censure the committee passed waits for the EB.");
      if (a.confirm) {
        c.status = "active";
        c.until = censureUntil(s, a.until);
        leaveForCensure(s, c.seat, now);
      } else {
        c.status = "overruled";
        c.endedAt = now;
      }
      return;
    }
    case "censure.lift": {
      const c = s.censures.find((x) => x.id === a.id) ?? fail("Censure not found.");
      if (c.status !== "active") fail("That censure is not in force.");
      c.status = "lifted";
      c.endedAt = now;
      return;
    }

    // ── Step 6 motions ─────────────────────────────────────────────
    case "motion.answer": {
      // the challenged delegation accepts or denies; if denied, the EB pushes it or cancels it
      const m = s.motions.find((x) => x.id === a.id) ?? fail("That motion is no longer on the floor.");
      if (m.type !== "challenge") fail("Only a challenge is answered by the delegation.");
      m.answer = a.accept ? "accepted" : "denied";
      return;
    }
    case "qa.ask": {
      const f = s.floor;
      if (f.k !== "qa" && !(f.k === "mod" && f.m.type === "pres")) fail("No Q&A session is on the floor.");
      const seat = seatOf(s, a.seat);
      requirePresent(s, seat);
      const follow = !!a.follow;
      if (f.k === "qa") {
        if (seat.id === f.target) fail(`${seat.name} answers the questions.`);
        const mine = f.asks.filter((x) => x.seat === seat.id);
        if (follow) {
          if (!mine.length) fail(`${seat.name} has not asked a question yet.`);
          if (mine.some((x) => x.follow)) fail(`${seat.name} has already asked a follow-up.`);
        } else {
          if (mine.length) fail(`${seat.name} has already asked a question. Each delegation asks one (plus a follow-up if the chair allows).`);
          if (f.asks.filter((x) => !x.follow).length >= f.max) fail(`All ${f.max} questions have been asked.`);
        }
        const aid = logAsk(s, seat.id, f.target, follow, f.m.id, now);
        f.asks.push({ id: aid, seat: seat.id, follow, at: now });
      } else if (f.k === "mod") {
        const target = f.m.by ?? fail("Who gave the statement?");
        if (seat.id === target) fail(`${seat.name} answers the questions.`);
        logAsk(s, seat.id, target, follow, f.m.id, now);
      }
      return;
    }
    case "qa.undo": {
      const f = s.floor;
      if (f.k === "qa") f.asks = f.asks.filter((x) => x.id !== a.id);
      s.log = s.log.filter((e) => !(e.t === "ask" && e.id === a.id));
      return;
    }
    case "emergency.end": {
      const em = emergencyOn(s) ?? fail("No Emergency Debate is in progress.");
      pauseT(em.timer, now);
      em.endedAt = now;
      backToGsl(s, now);
      return;
    }
    case "pres.draft": {
      // a delegate types the statement; the EB reads it and approves or asks for changes
      const seat = actor.kind === "delegate" ? actor.seat : seatOf(s, a.seat).id;
      const gov = (["pm", "president", "monarch", "other"] as Gov[]).find((g) => g === a.gov) ?? fail("Choose the form of government.");
      const leader = str(a.leader, 80, "Leader");
      if (leader.length < 2) fail("Write the name of the head of state or government.");
      const text = str(a.text, 4000, "Statement");
      if (text.length < 10) fail("Write the statement.");
      if (presUsed(s, seat) >= MAX_PRES) fail(`${seatName(s, seat)} has given ${MAX_PRES} Presidential Statements, the most allowed.`, "PRES_LIMIT");
      s.presDrafts = s.presDrafts.filter((x) => !(x.seat === seat && (x.status === "pending" || x.status === "changes")));
      s.presDrafts.push({ id: typeof a.id === "string" ? id(a.id, "statement") : nid(s), seat, gov, leader, text, status: actor.kind === "chair" ? "approved" : "pending", remark: "", at: now });
      return;
    }
    case "pres.review": {
      if (actor.kind !== "chair" && actor.kind !== "system") fail("Only the Executive Board approves a statement.", "FORBIDDEN");
      const d = s.presDrafts.find((x) => x.id === a.id) ?? fail("Statement not found.");
      if (d.status !== "pending") fail("That statement has already been reviewed.");
      if (a.ok) d.status = "approved";
      else {
        d.remark = str(a.remark, 500, "Remark");
        if (!d.remark) fail("Write what should change.");
        d.status = "changes";
      }
      return;
    }

    // ── EB remark on a delegate outside a speech ───────────────────
    case "remark.add": {
      if (actor.kind !== "chair") fail("Only the Executive Board can write remarks.");
      const seat = seatOf(s, a.seat);
      const text = optStr(a.text, 2000);
      const pts = a.pts == null ? 0 : num(a.pts, -1000, 1000, "Points");
      if (!text && !pts) fail("Write a remark or give points.");
      const ctxText = optStr(a.ctx, 160) || "Remark";
      const ref = typeof a.ref === "string" && /^[\w:-]{1,80}$/.test(a.ref) ? a.ref : null;
      s.log.push({ t: "remark", id: nid(s), seat: seat.id, text, pts, ctx: ctxText, ref, by: chairOf(actor), at: now, seg: segId(s), day: s.day });
      if (pts) s.adj.push({ id: nid(s), seat: seat.id, pts, reason: `${ctxText}${text ? ` · ${text}` : ""}`.slice(0, 200), at: now, by: chairOf(actor) });
      return;
    }
    case "rtr.grant": {
      const seat = seatOf(s, a.seat);
      requirePresent(s, seat);
      finishAside(s, now);
      s.aside = { kind: "rtr", seat: seat.id, from: null, timer: newTimer(num(a.sec, 5, 600) * 1000), sp: nid(s) };
      return;
    }
    case "aside.start":
      if (s.aside) startT(s.aside.timer, now);
      return;
    case "aside.pause":
      if (s.aside) pauseT(s.aside.timer, now);
      return;
    case "aside.done":
      finishAside(s, now);
      return;

    // ── Motions ────────────────────────────────────────────────────
    case "motion.raise": {
      if (s.motions.length >= MAX_MOTIONS) fail(`Up to ${MAX_MOTIONS} motions can be on the floor at once.`);
      const m = parseMotion(s, a.motion, now);
      if (["mod", "unmod", "tour", "cotw"].includes(m.type) && !s.settings.motions.enabled[m.type as "mod"]) fail("That motion is turned off in settings.");
      const prior = repeatOf(s, m);
      if (prior) fail(repeatMessage(s, prior), "REPEAT_MOTION");
      let i = s.motions.findIndex((x) => compareMotions(s, m, x) < 0);
      if (i < 0) i = s.motions.length;
      s.motions.splice(i, 0, m);
      s.log.push({ t: "motion", id: m.id, type: m.type, title: motionLabel(s, m), by: m.by, outcome: "pending", at: now, seg: segId(s), detail: describeMotion(s, m), total: m.total, per: m.per, topic: m.topic, day: s.day, ...(m.with?.length ? { with: m.with } : {}) });
      return;
    }
    case "motion.edit": {
      const m = parseMotion(s, a.motion, now);
      const i = s.motions.findIndex((x) => x.id === m.id);
      if (i < 0) fail("That motion is no longer on the floor.");
      const prior = repeatOf(s, m);
      if (prior) fail(repeatMessage(s, prior), "REPEAT_MOTION");
      m.at = s.motions[i].at;
      s.motions[i] = m;
      const e = s.log.find((x) => x.t === "motion" && x.id === m.id) as Extract<LogEntry, { t: "motion" }> | undefined;
      if (e) Object.assign(e, { type: m.type, title: motionLabel(s, m), by: m.by, detail: describeMotion(s, m), total: m.total, per: m.per, topic: m.topic, with: m.with });
      return;
    }
    case "motion.move": {
      const from = num(a.from, 0, s.motions.length - 1);
      const to = num(a.to, 0, s.motions.length - 1);
      const [x] = s.motions.splice(from, 1);
      s.motions.splice(to, 0, x);
      return;
    }
    case "motion.accept":
    case "motion.reject": {
      const mid = id(a.id, "motion");
      const i = s.motions.findIndex((x) => x.id === mid);
      if (i < 0) fail("That motion is no longer on the floor.");
      const [m] = s.motions.splice(i, 1);
      const e = s.log.find((x) => x.t === "motion" && x.id === m.id) as Extract<LogEntry, { t: "motion" }> | undefined;
      if (e) e.outcome = a.type === "motion.accept" ? "passed" : "failed";
      if (a.type === "motion.accept") {
        // Rules of procedure: once a motion passes, every other motion on
        // the floor fails.
        for (const o of s.motions) {
          const oe = s.log.find((x) => x.t === "motion" && x.id === o.id) as Extract<LogEntry, { t: "motion" }> | undefined;
          if (oe) oe.outcome = "failed";
        }
        s.motions = [];
        acceptMotion(s, m, now, a.pin);
      }
      return;
    }
    case "motion.clear":
      for (const m of s.motions) {
        const e = s.log.find((x) => x.t === "motion" && x.id === m.id) as Extract<LogEntry, { t: "motion" }> | undefined;
        if (e) e.outcome = "withdrawn";
      }
      s.motions = [];
      return;

    // ── Caucus / floor clocks ──────────────────────────────────────
    case "caucus.extend": {
      const ms = num(a.sec, -3600, 3600, "Time") * 1000;
      const f = s.floor;
      if (f.k === "mod" && f.m.type === "challenge" && ms > 0) fail("A challenge cannot be extended (3 minutes at most).");
      if (f.k === "mod") {
        f.total.dur = Math.max(0, f.total.dur + ms);
        // A speaker whose slot was clipped to the caucus time left gets the
        // new time too (up to their full speaking time).
        const cur = f.list.cur;
        if (cur) {
          const full = f.list.sec * 1000 + cur.extra;
          const fit = elapsed(cur.timer, now) + Math.max(0, remaining(f.total, now));
          cur.timer.dur = Math.max(1000, Math.min(full, fit));
        }
      } else if (f.k === "unmod" || f.k === "cotw") f.timer.dur = Math.max(0, f.timer.dur + ms);
      else if ((f.k === "custom" || f.k === "suspend") && f.timer) f.timer.dur = Math.max(0, f.timer.dur + ms);
      else fail("Nothing to extend.");
      if (f.k !== "gsl" && f.k !== "tour") {
        const m = f.m;
        m.total = Math.max(0, m.total + ms / 1000);
      }
      return;
    }
    case "caucus.edit": {
      // Fix a motion that is already on the floor (wrong name, topic,
      // proposer or time) without raising it again, so the report keeps one
      // entry for it.
      const f = s.floor;
      if (f.k === "gsl") fail("No motion is on the floor.");
      if (f.k === "gsl") return;
      const m = f.m;
      if (a.name !== undefined && m.type === "custom") m.name = optStr(a.name, 120);
      if (a.topic !== undefined) m.topic = optStr(a.topic, 160);
      if (a.by !== undefined) m.by = a.by ? seatOf(s, a.by).id : null;
      if (a.total !== undefined && f.k !== "tour") {
        const total = num(a.total, 0, 6 * 3600, "Total time");
        if ((f.k === "mod" || f.k === "unmod" || f.k === "cotw") && total < 10) fail("Set a total time.");
        m.total = total;
        if (f.k === "mod") f.total.dur = total * 1000;
        else if (f.k === "unmod" || f.k === "cotw") f.timer.dur = total * 1000;
        else if (f.k === "qa") m.total = 0;
        else if (total === 0) f.timer = null;
        else if (f.timer) f.timer.dur = total * 1000;
        else f.timer = newTimer(total * 1000);
      }
      const e = s.log.find((x) => x.t === "motion" && x.id === m.id) as Extract<LogEntry, { t: "motion" }> | undefined;
      if (e) Object.assign(e, { title: motionLabel(s, m), by: m.by, detail: describeMotion(s, m), total: m.total, topic: m.topic });
      const seg = s.segs.find((x) => x.motion === m.id);
      if (seg) {
        const title = motionLabel(s, m);
        seg.title = m.topic ? `${title} · ${m.topic}` : title;
        seg.by = m.by;
      }
      return;
    }
    case "caucus.end":
      if (s.floor.k === "gsl") return;
      backToGsl(s, now);
      return;
    case "clock.start":
    case "clock.pause":
    case "clock.toggle":
    case "clock.reset": {
      const f = s.floor;
      const t = f.k === "unmod" || f.k === "cotw" ? f.timer : f.k === "custom" || f.k === "suspend" ? f.timer : null;
      if (!t) fail("There is no clock to control.");
      const wantStart = a.type === "clock.start" || (a.type === "clock.toggle" && t!.at == null);
      if (a.type === "clock.reset") {
        if (f.k === "cotw") cotwPauseFlush(f, now);
        resetT(t!);
      } else if (wantStart) {
        startT(t!, now);
        if (f.k === "cotw" && f.cur) f.curAt = now;
      } else {
        if (f.k === "cotw") cotwPauseFlush(f, now);
        pauseT(t!, now);
      }
      return;
    }
    case "cotw.speaker": {
      const f = s.floor;
      if (f.k !== "cotw") fail("Not in a consultation of the whole.");
      const next = a.seat ? seatOf(s, a.seat).id : null;
      if (f.k === "cotw") {
        if (next === f.cur) return;
        cotwSwitch(s, f, next, now);
      }
      return;
    }

    // ── Documents ──────────────────────────────────────────────────
    case "doc.submit": {
      const d = a.doc ?? {};
      const kind = d.kind === "wp" ? "wp" : d.kind === "dr" ? "dr" : d.kind === "js" ? "js" : d.kind === "decl" ? "decl" : fail("Choose a document type.");
      const cfg = s.settings.docs[kind as DocKind];
      const live = s.docs.filter((x) => x.kind === kind && x.status !== "rejected");
      if (cfg.max > 0 && live.length >= cfg.max) fail(`The limit of ${cfg.max} ${cfg.many.toLowerCase()} has been reached.`);
      const title = str(d.title, 160, "Title");
      if (title.length < 2) fail("Give the document a title.");
      const bySeat = actor.kind === "delegate" ? actor.seat : null;
      const seatsOf = (v: unknown) => [...new Set((Array.isArray(v) ? v : []).slice(0, 60).map((x: unknown) => seatOf(s, x).id))] as string[];
      let authors = seatsOf(d.authors);
      // the delegate submitting from a device is an author
      if (bySeat && !authors.includes(bySeat)) authors = [bySeat, ...authors];
      const sponsors = seatsOf(d.sponsors).filter((x) => x !== bySeat || !authors.includes(x));
      const both = sponsors.find((x) => authors.includes(x));
      if (both) fail(`${seatName(s, both)} is listed as an author and a signatory. Authors are not signatories.`);
      if (kind === "dr") {
        if (!authors.length) fail("Add the authors of the draft resolution.");
        for (const au of authors) {
          const other = s.docs.find((x) => x.kind === "dr" && x.status !== "rejected" && (x.authors ?? []).includes(au));
          if (other) fail(`${seatName(s, au)} is already an author of ${other.code}. A delegation can author only one draft resolution (it can still sign others).`, "AUTHOR_TAKEN");
        }
      }
      if (kind === "decl") {
        // Emergency Debate declaration: 1+ author, 3+ signatories, after an unmoderated caucus, EB approval
        const em = emergencyOn(s) ?? fail("A declaration is submitted during an Emergency Debate.");
        if (!authors.length) fail("A declaration needs at least one author.");
        if (sponsors.length < 3) fail("A declaration needs at least three signatories.");
        if (!s.segs.some((g) => g.kind === "unmod" && g.at >= em.at)) fail("Hold at least one unmoderated caucus to write the declaration first.");
      }
      const subject = kind === "js" ? optStr(d.subject, 300) : "";
      if (kind === "js") {
        if (authors.length < 2) fail("A joint statement needs at least two authors.");
        if (!subject) fail("Write the subject of the joint statement.");
      }
      const link = optStr(d.link, 500);
      if (link && !/^https:\/\//i.test(link)) fail("Links must start with https://");
      const file = d.file && typeof d.file === "object" ? { id: id(d.file.id, "file"), name: optStr(d.file.name, 150) || "document.pdf", size: num(d.file.size ?? 0, 0, 50_000_000) } : null;
      const doc: Doc = {
        id: id(d.id, "document id"), kind: kind as DocKind, code: docCode(s, kind as DocKind), title, sponsors, authors,
        ...(kind === "js" ? { subject } : {}),
        link: link || null, file, status: "pending", by: bySeat, at: now,
      };
      if (s.docs.some((x) => x.id === doc.id)) fail("Duplicate document.");
      s.docs.push(doc);
      // joint statements always need the EB's approval when delegates send them
      const needsApproval = !!bySeat && (s.settings.docs.approve || kind === "js" || kind === "decl");
      if (!needsApproval) markDocSubmitted(s, doc, now);
      return;
    }
    case "doc.approve": {
      const doc = s.docs.find((x) => x.id === a.id) ?? fail("Document not found.");
      if ((doc as Doc).status === "pending") markDocSubmitted(s, doc as Doc, now);
      return;
    }
    case "doc.reject": {
      // e.g. a joint statement that is off-topic or irrelevant to the agenda
      const doc = (s.docs.find((x) => x.id === a.id) ?? fail("Document not found.")) as Doc;
      if (doc.status !== "pending" && doc.status !== "submitted") fail("Only a document that is not yet introduced can be rejected.");
      if (s.intro?.doc === doc.id) s.intro = null;
      doc.status = "rejected";
      doc.reason = optStr(a.reason, 300) || "Rejected by the Executive Board";
      return;
    }
    case "doc.remove": {
      const did = id(a.id, "document");
      s.docs = s.docs.filter((x) => x.id !== did);
      s.log = s.log.filter((e) => !(e.t === "doc" && e.doc === did));
      if (s.intro?.doc === did) s.intro = null;
      return;
    }
    case "intro.open": {
      const doc = s.docs.find((x) => x.id === a.doc) ?? fail("Document not found.");
      if ((doc as Doc).status === "pending") fail("Approve the document before introducing it.");
      s.intro = { doc: (doc as Doc).id, mins: [0, 0, 0], stage: -1, timer: newTimer(0) };
      return;
    }
    case "intro.plan": {
      const it = s.intro ?? fail("No introduction is open.");
      const m = Array.isArray(a.mins) ? a.mins : [];
      (it as typeof s.intro)!.mins = [num(m[0] ?? 0, 0, 120), num(m[1] ?? 0, 0, 120), num(m[2] ?? 0, 0, 120)];
      return;
    }
    case "intro.begin": {
      const it = s.intro ?? fail("No introduction is open.");
      const intro = it as NonNullable<typeof s.intro>;
      const first = intro.mins.findIndex((m) => m > 0);
      if (first < 0) return reduce(s, { type: "intro.finish" }, { now, actor });
      leaveFloor(s, now);
      const doc = s.docs.find((x) => x.id === intro.doc);
      openSeg(s, "intro", `Introduction · ${doc?.code ?? ""} ${doc?.title ?? ""}`.trim(), null, now);
      intro.stage = first;
      intro.timer = newTimer(intro.mins[first] * 60_000);
      return;
    }
    case "intro.stage": {
      const intro = (s.intro ?? fail("No introduction is open.")) as NonNullable<typeof s.intro>;
      const i = num(a.i, 0, 2);
      intro.stage = i;
      intro.timer = newTimer(intro.mins[i] * 60_000);
      return;
    }
    case "intro.clock": {
      const intro = (s.intro ?? fail("No introduction is open.")) as NonNullable<typeof s.intro>;
      if (a.op === "start") startT(intro.timer, now);
      else if (a.op === "pause") pauseT(intro.timer, now);
      else if (a.op === "toggle") {
        if (intro.timer.at == null) startT(intro.timer, now);
        else pauseT(intro.timer, now);
      }
      else if (a.op === "reset") resetT(intro.timer);
      else if (a.op === "add") intro.timer.dur = Math.max(0, intro.timer.dur + num(a.sec, -3600, 3600) * 1000);
      return;
    }
    case "intro.finish": {
      const intro = s.intro;
      if (!intro) return;
      const doc = s.docs.find((x) => x.id === intro.doc);
      if (doc && doc.status === "submitted") doc.status = "introduced";
      s.intro = null;
      if (s.segs[s.segs.length - 1]?.kind === "intro") openSeg(s, s.floor.k, s.floor.k === "gsl" ? "General Speakers' List" : "Debate", null, now);
      return;
    }
    case "intro.close":
      s.intro = null;
      return;

    // ── Voting ─────────────────────────────────────────────────────
    case "vote.open": {
      if (s.vote && s.vote.phase !== "result") fail("A vote is already open.");
      if (s.vote?.amend) reduce(s, { type: "vote.close" }, { now, actor });
      openVote(s, a.doc ? id(a.doc, "document") : null, now, optStr(a.title, 160));
      return;
    }
    case "vote.retarget": {
      const v = needVote(s, "setup");
      if (v.amend) fail("This vote is on an amendment. Close it to vote on something else.");
      const doc = a.doc ? s.docs.find((d) => d.id === a.doc) : null;
      v.doc = doc?.id ?? null;
      v.title = doc ? `${doc.code} · ${doc.title}` : optStr(a.title, 160) || "Substantive vote";
      return;
    }
    case "vote.devices": {
      const v = needVote(s, "setup");
      v.devices = !!a.on;
      return;
    }
    case "vote.start": {
      const v = needVote(s, "setup");
      const voters = votingSeats(s).map((x) => x.id);
      if (!voters.length) fail("No delegation is present with voting rights.");
      if (v.devices) {
        const joined = new Set(Object.values(s.members).filter((m) => m.kind === "delegate" && m.status === "in" && m.seat).map((m) => m.seat));
        const missing = voters.filter((x) => !joined.has(x));
        if (missing.length) fail(`Every voting delegation must join on a device first (${missing.length} not joined).`, "DEVICES_MISSING");
      }
      leaveFloor(s, now);
      v.seq = voters;
      v.second = [];
      v.ballots = {};
      v.vetoes = [];
      v.idx = 0;
      v.revealed = !v.devices;
      v.phase = "ballot";
      openSeg(s, "vote", `Voting · ${v.title}`, null, now);
      return;
    }
    case "vote.cast": {
      const v = needVote(s, "ballot");
      const seat = seatOf(s, a.seat).id;
      if (!v.seq.includes(seat)) fail("That delegation is not voting.");
      const b = a.b as Ballot;
      if (!["Y", "YR", "A", "P", "NR", "N"].includes(b)) fail("Invalid ballot.");
      const idx = typeof a.idx === "number" && v.seq[a.idx] === seat ? a.idx : v.seq.indexOf(seat) === v.idx || v.seq[v.idx] === seat ? v.idx : v.seq.indexOf(seat);
      castBallot(s, v, seat, b, idx);
      return;
    }
    case "vote.goto": {
      const v = needVote(s, "ballot");
      v.idx = num(a.idx, 0, v.seq.length);
      return;
    }
    case "vote.reveal":
      needVote(s).revealed = true;
      return;
    case "vote.finish": {
      const v = needVote(s, "ballot");
      if (nextBallotIdx(v) < v.seq.length) fail("Some delegations have not voted yet.");
      v.revealed = true;
      const rights = v.seq.filter((x, i) => v.seq.indexOf(x) === i && (v.ballots[x] === "YR" || v.ballots[x] === "NR"));
      if (rights.length && s.settings.voting.withRights) {
        v.phase = "rights";
        v.rights = { list: rights, idx: 0, sec: v.rights.sec || 60, timer: newTimer((v.rights.sec || 60) * 1000) };
      } else finishVote(s, v, now);
      return;
    }
    case "vote.rights": {
      const v = needVote(s, "rights");
      const r = v.rights;
      if (a.op === "toggle") {
        if (r.timer.at == null) startT(r.timer, now);
        else pauseT(r.timer, now);
      }
      else if (a.op === "start") startT(r.timer, now);
      else if (a.op === "pause") pauseT(r.timer, now);
      else if (a.op === "reset") resetT(r.timer);
      else if (a.op === "time") {
        r.sec = num(a.sec, 5, 600);
        if (r.timer.used === 0 && r.timer.at == null) r.timer = newTimer(r.sec * 1000);
      } else if (a.op === "move") {
        const from = num(a.from, 0, r.list.length - 1);
        const to = num(a.to, 0, r.list.length - 1);
        const [x] = r.list.splice(from, 1);
        r.list.splice(to, 0, x);
      } else if (a.op === "next" || a.op === "back") {
        const seat = r.list[r.idx];
        if (seat && a.op === "next") logSpeech(s, { seat, timer: r.timer, sp: nid(s) }, "rights", now);
        r.idx = Math.max(0, Math.min(r.list.length, r.idx + (a.op === "next" ? 1 : -1)));
        r.timer = newTimer(r.sec * 1000);
        if (r.idx >= r.list.length) finishVote(s, v, now);
      } else if (a.op === "result") {
        const seat = r.list[r.idx];
        if (seat) logSpeech(s, { seat, timer: r.timer, sp: nid(s) }, "rights", now);
        finishVote(s, v, now);
      }
      return;
    }
    case "vote.ballot": {
      const v = needVote(s);
      if (v.phase === "result") undoVoteResult(s, v);
      v.phase = "ballot";
      v.idx = Math.max(0, v.seq.length - 1);
      return;
    }
    case "vote.again": {
      const v = needVote(s);
      undoVoteResult(s, v);
      v.phase = "setup";
      v.ballots = {};
      v.vetoes = [];
      v.second = [];
      v.seq = [];
      v.idx = 0;
      return;
    }
    case "vote.close": {
      const v = s.vote;
      s.vote = null;
      if (v?.amend && v.phase !== "result") {
        const am = s.amends.find((x) => x.id === v.amend);
        if (am && am.status === "voting") am.status = "pending";
      }
      if (v && v.phase !== "result" && s.segs[s.segs.length - 1]?.kind === "vote") closeSeg(s, now);
      if (s.segs[s.segs.length - 1]?.kind === "vote") openSeg(s, s.floor.k, s.floor.k === "gsl" ? "General Speakers' List" : "Debate", null, now);
      if (a.next) {
        const nxt = s.docs.find((d) => d.kind === "dr" && d.status === "introduced");
        if (nxt) openVote(s, nxt.id, now);
      }
      return;
    }

    // ── Settings, people, notes, score ─────────────────────────────
    case "settings.patch":
      patchSettings(s, a.section, a.value);
      return;
    case "note.set": {
      if (actor.kind !== "chair") fail("Only chairs can write notes.");
      const sp = id(a.sp, "speech");
      const chair = (actor as { chair: string }).chair;
      const cur = (s.notes[sp] ??= {});
      const n = (cur[chair] ??= { text: "", r: {}, at: now });
      if (typeof a.text === "string") n.text = a.text.slice(0, 2000);
      if (a.r && typeof a.r === "object") {
        for (const [k, v] of Object.entries(a.r as Record<string, unknown>)) {
          if (/^[\w-]{1,40}$/.test(k)) n.r[k] = num(v, 0, s.settings.points.quality.max);
        }
      }
      n.at = now;
      return;
    }
    case "score.adjust": {
      const seat = seatOf(s, a.seat);
      const pts = num(a.pts, -1000, 1000, "Points");
      if (!pts) fail("Choose how many points to add or remove.");
      s.adj.push({ id: nid(s), seat: seat.id, pts, reason: optStr(a.reason, 200), at: now, by: actor.kind === "chair" ? (actor as { chair: string }).chair : "" });
      return;
    }
    case "score.unadjust":
      s.adj = s.adj.filter((x) => x.id !== a.id);
      return;
    case "member.add": {
      if (actor.kind !== "system") fail("Not allowed.");
      const m = a.member;
      s.members[id(a.id, "member")] = {
        kind: m.kind, name: optStr(m.name, 80), seat: m.seat ?? null, chair: m.chair ?? null,
        status: m.kind === "delegate" && !s.settings.access.noApproval ? "waiting" : "in", at: now,
      };
      return;
    }
    case "member.approve": {
      const m = s.members[a.id] ?? fail("Not found.");
      (m as { status: string }).status = "in";
      return;
    }
    case "member.remove": {
      const m = s.members[a.id] ?? fail("Not found.");
      (m as { status: string }).status = "out";
      return;
    }
    case "group.create": {
      const name = str(a.name, 60, "Group name");
      if (!name) fail("Name the group.");
      const members = (Array.isArray(a.members) ? a.members : []).filter((x: unknown) => typeof x === "string" && /^[cs]:[\w-]{1,40}$/.test(x)).slice(0, 100);
      if (!members.length) fail("Pick at least one member.");
      s.groups.push({ id: id(a.id, "group"), name, members });
      return;
    }
    case "group.remove":
      s.groups = s.groups.filter((g) => g.id !== a.id);
      return;
    // ── Conference day ─────────────────────────────────────────────
    case "day.set": {
      const d = num(a.day, 1, 14, "Day");
      if (d === s.day) return;
      const firstVisit = d > s.day && !s.segs.some((x) => x.day === d);
      // Each day has its own attendance: park today's roll, bring back the new day's.
      s.attDays = { ...(s.attDays ?? {}), [s.day]: { ...s.att } };
      const saved = s.attDays[d];
      s.att = saved ? { ...saved } : d > s.day || firstVisit ? {} : s.att;
      s.day = d;
      if (firstVisit && (s.phase === "live" || s.phase === "ended")) {
        // A new conference day starts fresh: motions left on the floor lapse,
        // the floor returns to the speakers' list and the roll is called again.
        for (const m of s.motions) {
          const e = s.log.find((x) => x.t === "motion" && x.id === m.id) as Extract<LogEntry, { t: "motion" }> | undefined;
          if (e) e.outcome = "withdrawn";
        }
        s.motions = [];
        leaveFloor(s, now);
        finishAside(s, now);
        s.floor = { k: "gsl" };
        closeSeg(s, now);
        s.att = {};
        s.phase = "rollcall";
        return;
      }
      if (s.phase === "live") openSeg(s, s.floor.k, s.floor.k === "gsl" ? "General Speakers' List" : "Debate", null, now);
      return;
    }

    // ── Final draft resolution (after amendments) ──────────────────
    case "doc.final": {
      const doc = (s.docs.find((x) => x.id === a.id) ?? fail("Document not found.")) as Doc;
      if (doc.kind !== "dr") fail("Only draft resolutions have a final version.");
      if (actor.kind === "delegate" && !doc.sponsors.includes(actor.seat) && !(doc.authors ?? []).includes(actor.seat)) fail("Only the authors or signatories can upload the final draft.", "FORBIDDEN");
      if (a.clear) {
        doc.final = null;
        return;
      }
      const link = optStr(a.link, 500);
      if (link && !/^https:\/\//i.test(link)) fail("Links must start with https://");
      const f = a.file && typeof a.file === "object" ? { id: id(a.file.id, "file"), name: optStr(a.file.name, 150) || "final.pdf", size: num(a.file.size ?? 0, 0, 50_000_000) } : null;
      if (!f && !link) fail("Attach the final PDF or a link.");
      doc.final = { file: f, link: link || null, at: now, by: actor.kind === "delegate" ? actor.seat : null };
      return;
    }

    // ── Amendments ─────────────────────────────────────────────────
    case "amend.raise":
    case "amend.edit": {
      const r = (a.amend ?? {}) as Record<string, unknown>;
      const doc = (s.docs.find((x) => x.id === r.doc) ?? fail("Choose the draft resolution being amended.")) as Doc;
      if (doc.kind !== "dr") fail("Amendments can only be made to a draft resolution.");
      if (doc.status === "pending") fail("Approve the draft resolution first.");
      const op = r.op === "add" || r.op === "replace" || r.op === "delete" ? r.op : fail("Choose add, replace or delete.");
      const unit = r.unit === "word" || r.unit === "line" || r.unit === "paragraph" ? r.unit : fail("Choose word, line or paragraph.");
      const clause = optStr(r.clause, 60);
      if (!clause) fail("Enter the clause being amended (e.g. 3.2).");
      const from = optStr(r.from, 2000);
      const to = optStr(r.to, 2000);
      if (op !== "add" && !from) fail(op === "delete" ? "Enter the text to delete." : "Enter the text being replaced.");
      if (op !== "delete" && !to) fail(op === "add" ? "Enter the text to add." : "Enter the new text.");
      let by = r.by ? seatOf(s, r.by).id : null;
      if (actor.kind === "delegate") by = actor.seat;
      if (a.type === "amend.edit") {
        const am = (s.amends.find((x) => x.id === r.id) ?? fail("Amendment not found.")) as Amendment;
        if (am.status !== "pending") fail("Only a pending amendment can be edited.");
        if (actor.kind === "delegate" && am.by !== actor.seat) fail("You can only edit your own amendment.", "FORBIDDEN");
        Object.assign(am, { doc: doc.id, op, unit, clause, from: op === "add" ? "" : from, to: op === "delete" ? "" : to, by });
        return;
      }
      if (s.amends.filter((x) => x.doc === doc.id).length >= 200) fail("Too many amendments on this draft.");
      const n = s.amends.filter((x) => x.doc === doc.id).length + 1;
      const am: Amendment = {
        id: id(r.id, "amendment id"), doc: doc.id, code: `A${n}`, by, clause, op: op as Amendment["op"], unit: unit as Amendment["unit"],
        from: op === "add" ? "" : from, to: op === "delete" ? "" : to,
        status: "pending", remark: "", result: null, day: s.day, at: now, decidedAt: null,
      };
      if (s.amends.some((x) => x.id === am.id)) fail("Duplicate amendment.");
      s.amends.push(am);
      return;
    }
    case "amend.authors": {
      // The authors answer: accept → friendly amendment (in, no vote);
      // refuse → normal amendment, put to a simple-majority vote.
      const am = (s.amends.find((x) => x.id === a.id) ?? fail("Amendment not found.")) as Amendment;
      if (am.status !== "pending") fail("That amendment has already been decided.");
      const doc = s.docs.find((d) => d.id === am.doc);
      const authors = doc?.authors ?? [];
      const by = a.by == null ? null : seatOf(s, a.by).id;
      if (by && authors.length && !authors.includes(by)) fail(`${seatName(s, by)} is not an author of ${doc?.code ?? "this draft"}.`);
      am.answeredBy = by;
      if (a.accept) {
        am.kind = "friendly";
        am.status = "passed";
        am.result = null;
        am.decidedAt = now;
      } else am.kind = "normal";
      return;
    }
    case "amend.withdraw": {
      const am = (s.amends.find((x) => x.id === a.id) ?? fail("Amendment not found.")) as Amendment;
      if (actor.kind === "delegate" && am.by !== actor.seat) fail("You can only withdraw your own amendment.", "FORBIDDEN");
      if (s.vote?.amend === am.id) fail("Close the vote first.");
      if (am.status !== "pending") fail("That amendment has already been decided.");
      am.status = "withdrawn";
      am.decidedAt = now;
      return;
    }
    case "amend.reopen": {
      const am = (s.amends.find((x) => x.id === a.id) ?? fail("Amendment not found.")) as Amendment;
      if (s.vote?.amend === am.id) fail("Close the vote first.");
      am.status = "pending";
      am.result = null;
      am.decidedAt = null;
      delete am.kind;
      am.answeredBy = null;
      return;
    }
    case "amend.remove": {
      const aid = id(a.id, "amendment");
      if (s.vote?.amend === aid) fail("Close the vote first.");
      s.amends = s.amends.filter((x) => x.id !== aid);
      return;
    }
    case "amend.remark": {
      const am = (s.amends.find((x) => x.id === a.id) ?? fail("Amendment not found.")) as Amendment;
      am.remark = optStr(a.remark, 2000);
      return;
    }
    case "amend.vote": {
      const am = (s.amends.find((x) => x.id === a.id) ?? fail("Amendment not found.")) as Amendment;
      if (am.status !== "pending") fail("Only a pending amendment can be put to a vote.");
      if (s.vote && s.vote.phase !== "result") fail("A vote is already open.");
      const doc = s.docs.find((d) => d.id === am.doc);
      openVote(s, null, now, `Amendment ${am.code} to ${doc?.code ?? "draft"} · clause ${am.clause}`);
      s.vote!.amend = am.id;
      am.status = "voting";
      return;
    }
    case "amend.record": {
      // Placard vote counted by the chair: record the numbers directly.
      const am = (s.amends.find((x) => x.id === a.id) ?? fail("Amendment not found.")) as Amendment;
      if (s.vote?.amend === am.id) fail("Finish or close the open vote first.");
      if (am.status === "withdrawn") fail("That amendment was withdrawn.");
      const yes = num(a.yes ?? 0, 0, 400, "In favour");
      const no = num(a.no ?? 0, 0, 400, "Against");
      const abs = num(a.abs ?? 0, 0, 400, "Abstentions");
      if (yes + no + abs === 0) fail("Enter the vote counts.");
      const base = s.settings.voting.countAbstain ? yes + no + abs : yes + no;
      const passed = yes > no && yes >= Math.floor(base / 2) + 1;
      am.status = passed ? "passed" : "failed";
      am.result = { yes, no, abs, how: "count" };
      am.decidedAt = now;
      return;
    }

    // ── Awards ─────────────────────────────────────────────────────
    case "awards.cols": {
      const aw = s.awards;
      if (aw.locked) fail("Marks are finalised. Unlock them to make changes.");
      const cols = (Array.isArray(a.cols) ? a.cols : []).map((c: unknown) => optStr(c, 40)).filter(Boolean) as string[];
      const uniq = [...new Set(cols)].slice(0, 20);
      if (!uniq.length) fail("Add at least one marks column.");
      aw.cols = uniq;
      for (const seat of Object.keys(aw.marks)) {
        for (const c of Object.keys(aw.marks[seat])) if (!uniq.includes(c)) delete aw.marks[seat][c];
      }
      return;
    }
    case "awards.mark": {
      const aw = s.awards;
      if (aw.locked) fail("Marks are finalised. Unlock them to make changes.");
      const seat = seatOf(s, a.seat).id;
      const col = optStr(a.col, 40);
      if (!aw.cols.includes(col)) fail("Unknown marks column.");
      const row = (aw.marks[seat] ??= {});
      if (a.v === null || a.v === "" || a.v === undefined) {
        delete row[col];
        return;
      }
      const n = Number(a.v);
      if (!Number.isFinite(n)) fail("Marks must be a number.");
      row[col] = Math.min(10000, Math.max(-10000, Math.round(n * 100) / 100));
      return;
    }
    case "awards.import": {
      const aw = s.awards;
      if (aw.locked) fail("Marks are finalised. Unlock them to make changes.");
      const cols = [...new Set((Array.isArray(a.cols) ? a.cols : []).map((c: unknown) => optStr(c, 40)).filter(Boolean) as string[])].slice(0, 20);
      if (!cols.length) fail("The sheet has no mark columns.");
      const rows = Array.isArray(a.rows) ? a.rows.slice(0, 400) : [];
      if (!rows.length) fail("The sheet has no rows that match a delegation.");
      if (a.replace) aw.marks = {};
      aw.cols = [...new Set([...(a.replace ? [] : aw.cols), ...cols])].slice(0, 20);
      for (const r of rows) {
        const seat = seatOf(s, r?.seat).id;
        const row = (aw.marks[seat] ??= {});
        for (const c of cols) {
          const v = r?.values?.[c];
          if (v === null || v === undefined || v === "") continue;
          const n = Number(v);
          if (Number.isFinite(n)) row[c] = Math.min(10000, Math.max(-10000, Math.round(n * 100) / 100));
        }
      }
      return;
    }
    case "awards.useScore":
      if (s.awards.locked) fail("Marks are finalised. Unlock them to make changes.");
      s.awards.useScore = !!a.on;
      return;
    case "awards.lock": {
      const sent = s.awards.status === "submitted" || s.awards.status === "approved";
      if (!a.on && sent) fail("The awards have been sent for approval. Ask the Secretariat General to return them first.");
      s.awards.locked = !!a.on;
      return;
    }
    case "awards.nominate": {
      const aw = s.awards;
      if (aw.status === "submitted" || aw.status === "approved") fail("The awards have been sent for approval.");
      const r = (a.nom ?? {}) as Record<string, unknown>;
      const award = optStr(r.award, 60);
      if (!award) fail("Choose the award.");
      const seat = seatOf(s, r.seat).id;
      const remark = optStr(r.remark, 1000);
      const nomId = id(r.id, "nomination id");
      const existing = aw.noms.find((x) => x.id === nomId);
      if (existing) Object.assign(existing, { award, seat, remark });
      else {
        if (aw.noms.length >= 60) fail("Too many nominations.");
        aw.noms.push({ id: nomId, award, seat, remark });
      }
      return;
    }
    case "awards.unnominate":
      if (s.awards.status === "submitted" || s.awards.status === "approved") fail("The awards have been sent for approval.");
      s.awards.noms = s.awards.noms.filter((x) => x.id !== a.id);
      return;
    case "awards.submit": {
      const aw = s.awards;
      if (!aw.noms.length) fail("Add at least one winner before sending.");
      if (aw.status === "submitted" || aw.status === "approved") fail("Already sent.");
      aw.status = "submitted";
      aw.locked = true;
      aw.submittedAt = now;
      return;
    }
    case "awards.review": {
      const aw = s.awards;
      const st = a.status;
      if (st !== "approved" && st !== "returned") fail("Approve or return the awards.");
      if (aw.status !== "submitted" && !(st === "returned" && aw.status === "approved")) fail("The chairs have not sent the awards yet.");
      aw.status = st;
      aw.note = optStr(a.note, 1000);
      aw.reviewedAt = now;
      aw.reviewedBy = optStr(a.by, 120);
      if (st === "returned") aw.locked = false;
      return;
    }

    // ── Announcements (from the Committee Head / organizer) ────────
    case "announce.set": {
      const text = str(a.text, 500, "Message");
      if (!text) fail("Write the announcement.");
      const from = actor.kind === "system" ? optStr(a.from, 80) || "Secretariat General" : s.chairs.find((c) => actor.kind === "chair" && c.id === actor.chair)?.name ?? "Chair";
      s.announce = { id: id(a.id, "announcement id"), text, from, at: now, acks: [] };
      return;
    }
    case "announce.ack": {
      if (actor.kind !== "chair") return fail("Only chairs acknowledge announcements.", "FORBIDDEN");
      const ch = actor;
      const an = s.announce;
      if (!an || an.id !== a.id) return; // already replaced or cleared
      an.acks ??= [];
      if (an.acks.some((x) => x.chair === ch.chair)) return;
      const name = ch.organizer ? "Secretariat General" : s.chairs.find((c) => c.id === ch.chair)?.name ?? "Chair";
      an.acks.push({ chair: ch.chair, name, at: now });
      return;
    }
    case "announce.clear":
      s.announce = null;
      return;

    // ── Room microphone (organizer listen-in) ──────────────────────
    case "mic.on": {
      if (actor.kind !== "chair") return fail("Only a chair can turn on the room mic.", "FORBIDDEN");
      const ch = actor;
      const name = ch.organizer ? "Secretariat General" : s.chairs.find((c) => c.id === ch.chair)?.name ?? "Chair";
      s.mic = { on: true, by: name, at: now, req: null };
      return;
    }
    case "mic.off":
      if (actor.kind !== "chair" && actor.kind !== "system") fail("Only a chair can turn off the room mic.", "FORBIDDEN");
      s.mic = { on: false, by: "", at: now, req: null };
      return;
    case "mic.request":
      // organizers ask through the server (system actor); chairs decide
      if (actor.kind !== "system" && !(actor.kind === "chair" && actor.organizer)) fail("Only organizers can ask to listen.", "FORBIDDEN");
      if (!s.mic.on) s.mic.req = { by: optStr(a.by, 80) || "Secretariat General", at: now };
      return;
    case "mic.decline":
      if (actor.kind !== "chair") fail("Only a chair can answer.", "FORBIDDEN");
      s.mic.req = null;
      return;
    default:
      fail(`Unknown action: ${String(a.type).slice(0, 40)}`);
  }
}

export function describeMotion(s: RoomState, m: Motion): string {
  const names = (ids?: string[]) => (ids ?? []).map((x) => seatName(s, x)).join(", ");
  if (m.type === "challenge") return [m.topic, `challenging ${names(m.with)}`, m.answer === "denied" ? "denied by the challenged delegation" : m.answer === "accepted" ? "accepted" : ""].filter(Boolean).join(" · ");
  if (m.type === "qa") return `${names(m.with)} answers · up to ${m.n ?? 5} questions`;
  if (m.type === "ofoa") return [m.topic, m.with?.length === 2 ? `for: ${seatName(s, m.with[0])}, against: ${seatName(s, m.with[1])}` : "", `${m.per}s each`].filter(Boolean).join(" · ");
  if (m.type === "pres") return [`${GOV_NAMES[m.gov ?? "other"]} ${m.leader ?? ""}`.trim(), `${m.per}s`].join(" · ");
  if (m.type === "censure") return `${names(m.with)} · ${m.topic}`;
  const fit = m.type === "mod" ? ` · ${Math.ceil(m.total / Math.max(1, m.per))} speakers` : "";
  const t = m.total ? `${Math.floor(m.total / 60)}:${String(m.total % 60).padStart(2, "0")}` : "";
  const per = m.per ? ` / ${Math.floor(m.per / 60)}:${String(m.per % 60).padStart(2, "0")}` : "";
  return [m.topic, t + (m.type === "mod" || m.type === "tour" ? per : "") + fit].filter(Boolean).join(" · ");
}

export function uid(prefix = ""): string {
  const a = new Uint8Array(8);
  crypto.getRandomValues(a);
  return prefix + Array.from(a, (b) => (b % 36).toString(36)).join("");
}
