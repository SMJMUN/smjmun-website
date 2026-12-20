import type { Awards, RoomState, Settings } from "./types";
import { committeeIconFor } from "./countries";

export const AWARD_NAMES = ["Best Delegate", "High Commendation", "Special Mention", "Verbal Mention", "Honourable Mention"];

export function newAwards(): Awards {
  return { cols: ["Day 1", "Day 2", "Day 3"], marks: {}, useScore: false, locked: false, noms: [], status: "draft", note: "", submittedAt: null, reviewedAt: null, reviewedBy: "" };
}

export const DEFAULT_SETTINGS: Settings = {
  access: { chat: true, ownStatus: false, noApproval: true, delegateDocs: true },
  sound: { gavel: true, knockAt: 15 },
  clock: { startOnNext: false },
  motions: {
    order: ["cotw", "tour", "unmod", "mod"],
    // SMJMUN rules: no consultation of the whole, no tour de table
    enabled: { cotw: false, tour: false, unmod: true, mod: true },
    names: {
      mod: "Moderated Caucus",
      unmod: "Unmoderated Caucus",
      tour: "Tour de Table",
      cotw: "Consultation of the Whole",
      custom: "Custom",
      suspend: "Suspend the Meeting",
      close: "Closure of Debate",
      challenge: "Challenge",
      qa: "Q&A Session",
      ofoa: "One For, One Against",
      pres: "Presidential Statement",
      censure: "Censure",
      emergency: "Emergency Debate",
    },
    thresholds: {
      mod: "simple", unmod: "simple", tour: "simple", cotw: "two3", custom: "simple", suspend: "simple", close: "two3",
      // SMJMUN rules: challenge, one for one against and presidential statements need the chair only
      challenge: "chair", qa: "simple", ofoa: "chair", pres: "chair", censure: "two3", emergency: "simple",
    },
    proposer: "last",
    cotwTimer: true,
  },
  docs: {
    wp: { one: "Working Paper", many: "Working Papers", abbr: "WP", max: 0 },
    dr: { one: "Draft Resolution", many: "Draft Resolutions", abbr: "DR", max: 0 },
    js: { one: "Joint Statement", many: "Joint Statements", abbr: "JS", max: 0 },
    decl: { one: "Declaration", many: "Declarations", abbr: "DEC", max: 0 },
    approve: false,
    sponsorsLabel: "Signatories",
  },
  voting: {
    threshold: "simple",
    abstain: true,
    countAbstain: false,
    withRights: true,
    pass: true,
    devices: false,
    veto: "off",
    vetoCustom: [],
    quorum: 0,
  },
  points: {
    src: {
      attendance: { on: true, pts: 5 },
      gsl: { on: true, pts: 10 },
      caucus: { on: true, pts: 8 },
      time: { on: true, pts: 1 },
      motionRaised: { on: true, pts: 10 },
      motionPassed: { on: true, pts: 10 },
      rtr: { on: true, pts: 5 },
      wp: { on: true, pts: 10 },
      dr: { on: true, pts: 20 },
      drPassed: { on: true, pts: 10 },
      js: { on: true, pts: 10 },
      decl: { on: true, pts: 20 },
    },
    blend: 100,
    // SMJMUN: the founder's marks matrix will replace these defaults
    ask: true,
    pointMarks: 1,
    sourcePenalty: 1,
    quality: {
      on: true,
      max: 10,
      factors: [
        { id: "diplomacy", name: "Diplomacy", on: true },
        { id: "speaking", name: "Public Speaking", on: true },
        { id: "collab", name: "Collaboration", on: true },
        { id: "content", name: "Content & Research", on: true },
      ],
    },
  },
};

export const SCORE_LABELS: Record<keyof Settings["points"]["src"], string> = {
  attendance: "Attendance (P/PV)",
  gsl: "GSL speech",
  caucus: "Caucus speech",
  time: "Speaking time (per min)",
  motionRaised: "Motion raised",
  motionPassed: "Motion passed",
  rtr: "Right of reply",
  wp: "Working paper",
  dr: "Draft resolution",
  drPassed: "DR passed",
  js: "Joint statement",
  decl: "Declaration",
};

export function newRoomState(): RoomState {
  return {
    v: 1,
    phase: "setup",
    committee: { short: "", full: "", icon: null, topic: "" },
    chairs: [],
    seats: [],
    att: {},
    everPresent: [],
    devices: null,
    moderator: null,
    floor: { k: "gsl" },
    gsl: { queue: [], cur: null, sec: 90 },
    aside: null,
    motions: [],
    docs: [],
    intro: null,
    vote: null,
    settings: structuredClone(DEFAULT_SETTINGS),
    log: [],
    segs: [],
    notes: {},
    adj: [],
    members: {},
    groups: [],
    day: 1,
    amends: [],
    appeals: [],
    impeach: [],
    censures: [],
    ebChanges: [],
    emergency: null,
    presDrafts: [],
    awards: newAwards(),
    announce: null,
    mic: { on: false, by: "", at: 0, req: null },
    rec: { on: false, at: 0 },
    event: "",
    counter: 0,
  };
}

/** Fill in fields added after a room was created (forward-compatible state). */
export function migrate(s: RoomState): RoomState {
  if (s.committee) s.committee.icon = committeeIconFor(s.committee.icon, s.committee.short);
  const d = DEFAULT_SETTINGS;
  const st = s.settings ?? structuredClone(d);
  s.settings = {
    ...structuredClone(d),
    ...st,
    access: { ...d.access, ...st.access },
    sound: { ...d.sound, ...st.sound },
    clock: { ...d.clock, ...st.clock },
    motions: {
      ...d.motions,
      ...st.motions,
      enabled: { ...d.motions.enabled, ...st.motions?.enabled },
      names: { ...d.motions.names, ...st.motions?.names },
      thresholds: { ...d.motions.thresholds, ...st.motions?.thresholds },
    },
    docs: { ...d.docs, ...st.docs, wp: { ...d.docs.wp, ...st.docs?.wp }, dr: { ...d.docs.dr, ...st.docs?.dr }, js: { ...d.docs.js, ...st.docs?.js }, decl: { ...d.docs.decl, ...st.docs?.decl } },
    voting: { ...d.voting, ...st.voting },
    points: {
      ...d.points,
      ...st.points,
      src: { ...d.points.src, ...st.points?.src },
      quality: { ...d.points.quality, ...st.points?.quality },
    },
  };
  s.groups ??= [];
  s.adj ??= [];
  s.notes ??= {};
  s.members ??= {};
  s.everPresent ??= [];
  s.day ??= 1;
  s.mic ??= { on: false, by: "", at: 0, req: null };
  s.rec ??= { on: false, at: 0 };
  s.event ??= "";
  s.amends ??= [];
  s.appeals ??= [];
  s.impeach ??= [];
  s.censures ??= [];
  s.ebChanges ??= [];
  s.emergency ??= null;
  s.presDrafts ??= [];
  s.awards = { ...newAwards(), ...(s.awards ?? {}) };
  s.announce ??= null;
  return s;
}
