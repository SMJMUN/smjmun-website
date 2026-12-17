/**
 * SMJ Dais engine scenario test — replays a full committee session
 * (setup → roll call → GSL → motions → caucuses → documents → voting).
 * Run: npx tsx scripts/dais-engine-test.ts
 */
import { allowedBallots, apply, EngineError, nextBallotIdx, type Action } from "../lib/dais/engine";
import { awardsTable, committeeReport, delegateRecord, liveSummary } from "../lib/dais/report";
import { newRoomState } from "../lib/dais/defaults";
import { BUNDLES } from "../lib/dais/countries";
import { counts, remaining, scoreboard, seatName, tally } from "../lib/dais/derive";
import type { Actor, RoomState } from "../lib/dais/types";
import { mapAllotment } from "../app/chamber/_lib/allot";
import { canSee, canPost } from "../lib/dais/chat";

let now = 1_000_000;
let s: RoomState = newRoomState();
const peter: Actor = { kind: "chair", member: "m1", chair: "c1" };
const christian: Actor = { kind: "chair", member: "m2", chair: "c2" };
let passed = 0;
let failed = 0;

function ok(cond: unknown, label: string) {
  if (cond) passed++;
  else {
    failed++;
    console.error("✗", label);
  }
}
function act(a: Action, actor: Actor = peter) {
  s = apply(s, a, { now, actor });
  return s;
}
function expectFail(a: Action, code: string | null, label: string, actor: Actor = peter) {
  try {
    apply(s, a, { now, actor });
    ok(false, `${label} (expected failure)`);
  } catch (e) {
    ok(e instanceof EngineError && (!code || e.code === code), `${label} → ${(e as Error).message}`);
  }
}
const sid = (name: string) => s.seats.find((x) => x.name === name)!.id;
const tick = (sec: number) => (now += sec * 1000);

// ── Setup ──
act({ type: "committee.set", short: "UNSC", full: "UN Security Council", icon: "un", topic: "Situation in Haiti" });
act({ type: "chairs.set", chairs: [{ id: "c1", name: "Peter" }, { id: "c2", name: "Christian" }] });
const unsc = BUNDLES.find((b) => b.key === "unsc")!.members;
act({ type: "seats.add", seats: unsc.map((n, i) => ({ id: `s${i}`, name: n })) });
ok(s.seats.length === 15, "UNSC bundle loads 15 members");
act({ type: "seats.add", seats: [{ id: "dup", name: "china" }] });
ok(s.seats.length === 15, "duplicate country ignored");
const brics = BUNDLES.find((b) => b.key === "brics")!.members;
act({ type: "seats.add", seats: brics.map((n, i) => ({ id: `b${i}`, name: n })) });
const eu = BUNDLES.find((b) => b.key === "eu")!.members;
act({ type: "seats.add", seats: eu.map((n, i) => ({ id: `e${i}`, name: n })) });
ok(s.seats.length === 46, `UNSC + BRICS+ + EU = 46 delegations like the video (${s.seats.length})`);
act({ type: "seat.observer", id: sid("Belgium"), on: true });
act({ type: "seat.remove", id: sid("Malta") });
ok(!s.seats.some((x) => x.name === "Malta"), "remove seat");
ok(s.seats.find((x) => x.name === "Russia")?.iso === "ru", "flag iso resolved");
act({ type: "session.start" });
ok(s.phase === "rollcall", "roll call phase");

// ── Roll call ──
expectFail({ type: "session.begin" }, null, "cannot begin with nobody present");
act({ type: "att.all", v: "PV" });
ok(s.att[sid("Belgium")] === "P", "observer cannot be PV via All P+V");
act({ type: "att.set", id: sid("China"), v: "P" });
expectFail({ type: "att.set", id: sid("Belgium"), v: "PV" }, null, "observer PV rejected");
act({ type: "seats.add", seats: [{ id: "dt", name: "Donald J Trump" }] });
ok(s.att.dt === "A" && s.seats.find((x) => x.id === "dt")!.iso === null, "custom seat added absent, no flag");
act({ type: "session.begin" });
ok(s.phase === "live" && s.moderator === "c1", "live, Peter moderates");
const c = counts(s);
ok(c.present === 45 && c.twoThirds === 30 && c.simple === 23, `quorum counts ${JSON.stringify(c)}`);

// ── GSL ──
act({ type: "q.add", seat: sid("Austria") });
ok(s.gsl.cur?.seat === sid("Austria") && s.gsl.queue.length === 0, "first added is ready to speak");
for (const n of ["Brazil", "Cyprus", "Czech Republic", "Denmark", "Egypt"]) act({ type: "q.add", seat: sid(n) });
expectFail({ type: "q.add", seat: sid("Brazil") }, "DUPLICATE", "duplicate in queue");
expectFail({ type: "q.add", seat: "dt" }, "ABSENT", "absent delegate cannot be added");
act({ type: "q.move", from: 1, to: 4 });
ok(s.gsl.queue[4] === sid("Cyprus"), "reorder queue");
act({ type: "sp.start" });
tick(15);
ok(Math.round(remaining(s.gsl.cur!.timer, now) / 1000) === 75, "timer counts down");
act({ type: "sp.next" });
ok(s.gsl.cur?.seat === sid("Brazil") && s.log.filter((e) => e.t === "speech").length === 1, "next logs speech");
act({ type: "gsl.time", sec: 75 });
ok(s.gsl.cur!.timer.dur === 75000, "speaking time change applies to unstarted speaker");
act({ type: "sp.next" });
ok(s.log.filter((e) => e.t === "speech").length === 1, "unstarted speaker not logged");
act({ type: "sp.addtime", sec: 30 });
ok(s.gsl.cur!.timer.dur === 105000 && s.gsl.cur!.extra === 30000, "add time");
act({ type: "sp.start" });
tick(6);
act({ type: "sp.yield", to: sid("Austria") });
ok(s.aside?.kind === "yield" && Math.round(s.aside.timer.dur / 1000) === 99, "yield to another delegation (1:39)");
ok(s.gsl.cur && s.gsl.cur.timer.at === null, "next speaker ready after yield");
act({ type: "aside.start" });
tick(10);
act({ type: "aside.done" });
ok(s.log.some((e) => e.t === "speech" && e.mode === "yield"), "yielded speech logged");
act({ type: "rtr.grant", seat: sid("China"), sec: 30 });
ok(s.aside?.kind === "rtr" && s.aside.timer.dur === 30000, "right of reply granted");
act({ type: "aside.start" });
tick(20);
act({ type: "aside.done" });
act({ type: "sp.start" });
tick(5);
act({ type: "sp.yield", to: "next" });
ok(s.gsl.cur!.from && s.gsl.cur!.extra > 0, "yield to next speaker adds time");

// ── Gavel handoff ──
expectFail({ type: "sp.next" }, "NOT_MODERATOR", "commenter cannot run floor", christian);
act({ type: "note.set", sp: s.gsl.cur!.sp, text: "Great solutions", r: { diplomacy: 8 } }, christian);
act({ type: "gavel.take" }, christian);
ok(s.moderator === "c2", "Christian takes the gavel");
act({ type: "gavel.take" }, peter);

// ── Motions ──
ok(!s.settings.motions.enabled.cotw && !s.settings.motions.enabled.tour, "SMJMUN rooms start without consultation of the whole / tour de table");
// the engine still runs them for rooms that turn them on
act({ type: "settings.patch", section: "motions", value: { enabled: { cotw: true, tour: true, unmod: true, mod: true } } });
const m = (o: Record<string, unknown>) => ({ type: "motion.raise", motion: { id: `m${Math.random().toString(36).slice(2, 8)}`, ...o } });
act(m({ type: "mod", topic: "Policing in Haiti", by: sid("DR Congo"), total: 600, per: 60 }));
act(m({ type: "unmod", by: sid("Greece"), total: 600 }));
act(m({ type: "tour", by: sid("Netherlands"), per: 45, order: "za" }));
act(m({ type: "cotw", by: sid("India"), total: 600 }));
act(m({ type: "custom", name: "Introduce an amendment", by: sid("France") }));
ok(s.motions.map((x) => x.type).join(",") === "cotw,tour,unmod,mod,custom", `ranked by disruptiveness: ${s.motions.map((x) => x.type)}`);
act({ type: "motion.edit", motion: { ...s.motions[0], total: 900 } });
ok(s.motions[0].type === "cotw" && s.motions[0].total === 900, "edit keeps position");
act({ type: "motion.move", from: 3, to: 0 });
ok(s.motions[0].type === "mod", "drag mod caucus to the front");
expectFail(m({ type: "mod", topic: "", total: 600, per: 60 }), null, "mod caucus needs topic");

// moderated caucus
act({ type: "motion.accept", id: s.motions[0].id });
ok(s.floor.k === "mod", "mod caucus started");
if (s.floor.k === "mod") ok(s.floor.list.queue[0] === sid("DR Congo") && s.floor.list.pin === sid("DR Congo"), "proposer pinned last");
const present = s.seats.filter((x) => s.att[x.id] !== "A");
let added = 0;
for (const seat of present) {
  try {
    act({ type: "q.add", seat: seat.id });
    added++;
  } catch (e) {
    ok((e as EngineError).code === "QUEUE_FULL" || (e as EngineError).code === "DUPLICATE", "queue full error");
    if ((e as EngineError).code === "QUEUE_FULL") break;
  }
}
if (s.floor.k === "mod") {
  ok(added === 9, `10 min / 60 s fits 10 speakers incl. proposer (added ${added})`);
  ok(s.floor.list.queue[s.floor.list.queue.length - 1] === sid("DR Congo"), "proposer still last");
}
act({ type: "sp.start" });
tick(60);
act({ type: "sp.next" });
if (s.floor.k === "mod") ok(Math.round(remaining(s.floor.total, now) / 1000) === 540, "total time ticks with speaker");
act({ type: "caucus.end" });
ok(s.floor.k === "gsl", "caucus ended back to GSL");

// once a motion passes, every other motion on the floor fails
ok(s.motions.length === 0, "other motions fail once one passes");
ok(s.log.filter((e) => e.t === "motion" && e.outcome === "failed").length === 4, "the 4 others are recorded as failed");
expectFail(m({ type: "unmod", by: sid("Greece"), total: 600 }), "REPEAT_MOTION", "the same motion cannot be raised again");
expectFail(m({ type: "unmod", by: sid("India"), total: 600 }), "REPEAT_MOTION", "not even by another delegation");
expectFail(m({ type: "custom", name: "INTRODUCE an  amendment", by: sid("France") }), "REPEAT_MOTION", "case and spacing do not make it new");

// unmod
act(m({ type: "unmod", by: sid("Greece"), total: 900 }));
const unmod = s.motions.find((x) => x.type === "unmod")!;
act({ type: "motion.accept", id: unmod.id });
act({ type: "clock.start" });
tick(13);
act({ type: "caucus.extend", sec: 300 });
if (s.floor.k === "unmod") ok(Math.round(remaining(s.floor.timer, now) / 1000) === 1187, "unmod extended by 5 min");
act({ type: "caucus.end" });

// cotw
act(m({ type: "cotw", by: sid("India"), total: 700 }));
const cotw = s.motions.find((x) => x.type === "cotw")!;
act({ type: "motion.accept", id: cotw.id });
act({ type: "clock.start" });
act({ type: "cotw.speaker", seat: sid("France") });
tick(20);
act({ type: "cotw.speaker", seat: sid("Egypt") });
tick(10);
act({ type: "clock.pause" });
tick(30);
act({ type: "caucus.end" });
const cotwSpeeches = s.log.filter((e) => e.t === "speech" && e.mode === "cotw");
ok(cotwSpeeches.length === 2 && (cotwSpeeches[1] as { ms: number }).ms === 10000, "cotw tracks each speaker's time (pause excluded)");

// tour de table Z→A starting with proposer
act(m({ type: "tour", by: sid("Netherlands"), per: 50, order: "za" }));
const tour = s.motions.find((x) => x.type === "tour")!;
act({ type: "motion.accept", id: tour.id });
if (s.floor.k === "tour") {
  ok(s.floor.list.cur?.seat === sid("Netherlands"), "tour starts with proposer");
  ok(seatName(s, s.floor.list.queue[0]) === "Luxembourg", `then Z→A: ${seatName(s, s.floor.list.queue[0])}`);
}
act({ type: "caucus.end" });
act(m({ type: "custom", name: "Adjourn the debate", by: sid("France") }));
act({ type: "motion.reject", id: s.motions[0].id });
ok(s.motions.length === 0, "motion rejected");

// ── Documents ──
act({ type: "doc.submit", doc: { id: "d1", kind: "dr", title: "Carrot Bloc DR", sponsors: [sid("DR Congo"), sid("Finland"), sid("United States")], file: { id: "f1", name: "carrot.pdf", size: 1000 } } });
ok(s.docs[0].code === "DR 1/1" && s.docs[0].status === "submitted", "DR submitted with code");
act({ type: "intro.open", doc: "d1" });
act({ type: "intro.plan", mins: [3, 4, 2] });
act({ type: "intro.begin" });
ok(s.intro?.stage === 0 && s.intro.timer.dur === 180000, "reading time stage");
act({ type: "intro.clock", op: "start" });
tick(5);
act({ type: "intro.clock", op: "add", sec: 30 });
act({ type: "intro.stage", i: 1 });
ok(s.intro?.timer.dur === 240000, "presentation stage");
act({ type: "intro.finish" });
ok(s.docs[0].status === "introduced" && !s.intro, "introduced");

// ── Voting ──
act({ type: "settings.patch", section: "voting", value: { veto: "p5" } });
act({ type: "vote.open", doc: "d1" });
act({ type: "vote.start" });
const v = () => s.vote!;
ok(v().seq.length === 44 && !v().seq.includes(sid("Belgium")), `observers excluded (${v().seq.length} voters)`);
expectFail({ type: "vote.cast", seat: v().seq[0], b: "A" }, null, "PV delegation cannot abstain");
act({ type: "vote.cast", seat: v().seq[0], b: "Y" });
act({ type: "vote.cast", seat: v().seq[1], b: "P" });
ok(v().seq[v().seq.length - 1] === v().seq[1], "pass → votes again at the end");
act({ type: "vote.cast", seat: v().seq[0], b: "NR" });
ok(v().ballots[v().seq[0]] === "NR" && v().idx === 2, "redo a vote by clicking the delegation");
while (nextBallotIdx(v()) < v().seq.length) {
  const i = nextBallotIdx(v());
  const seat = v().seq[i];
  const isFrance = seat === sid("France");
  act({ type: "vote.cast", seat, b: isFrance ? "N" : seat === sid("China") ? "A" : i % 3 === 0 ? "YR" : "Y", idx: i });
}
ok(v().vetoes.includes(sid("France")), "France against = veto recorded");
ok(tally(v()).abs === 1, "China (present only) abstains");
act({ type: "vote.finish" });
ok(v().phase === "rights" && v().rights.list.length > 0, "with-rights speakers stage");
act({ type: "vote.rights", op: "start" });
tick(30);
act({ type: "vote.rights", op: "result" });
ok(v().phase === "result" && v().result?.outcome === "vetoed", `result vetoed (${v().result?.outcome})`);
ok(s.docs[0].status === "vetoed", "doc marked vetoed");
act({ type: "vote.ballot" });
ok(v().phase === "ballot" && s.docs[0].status === "introduced", "back to the ballot undoes result");
act({ type: "vote.close" });

// ── Device voting requires everyone joined ──
act({ type: "vote.open", doc: "d1" });
act({ type: "vote.devices", on: true });
expectFail({ type: "vote.start" }, "DEVICES_MISSING", "device voting blocked until all joined");
act({ type: "vote.close" });

// ── Delegate permissions ──
act({ type: "member.add", id: "md1", member: { kind: "delegate", name: "Egypt delegate", seat: sid("Egypt") } }, { kind: "system" });
const egypt: Actor = { kind: "delegate", member: "md1", seat: sid("Egypt") };
expectFail({ type: "att.set", id: sid("Egypt"), v: "P" }, "FORBIDDEN", "self roll call is off by default (chair only)", egypt);
act({ type: "settings.patch", section: "access", value: { ownStatus: true } });
act({ type: "att.set", id: sid("Egypt"), v: "P" }, egypt);
act({ type: "settings.patch", section: "access", value: { ownStatus: false } });
expectFail({ type: "att.set", id: sid("France"), v: "A" }, "FORBIDDEN", "delegate cannot change others", egypt);
expectFail({ type: "sp.next" }, "FORBIDDEN", "delegate cannot run floor", egypt);

// ── Scoreboard ──
act({ type: "score.adjust", seat: sid("Egypt"), pts: 3, reason: "Great unmod" });
const board = scoreboard(s);
const drc = board.find((r) => r.seat.name === "DR Congo")!;
ok(drc.breakdown.some((b) => b.key === "dr") && drc.breakdown.some((b) => b.key === "motionPassed") && drc.breakdown.some((b) => b.key === "attendance"), "DRC points: DR + motion passed + attendance");
ok(board.find((r) => r.seat.name === "Egypt")!.breakdown.some((b) => b.key === "adjust"), "manual adjustment");

// ── Conference days, speech allotment, delegate record ──
act({ type: "vote.close" });
for (const n of ["India", "Brazil", "France", "China", "Egypt", "Iran"]) act({ type: "att.set", id: sid(n), v: "P" });
act({ type: "day.set", day: 2 });
ok(s.day === 2, "day 2 set");
ok(s.phase === "rollcall", "a new day starts with the roll call");
act({ type: "att.all", v: "PV" }); // same roll as Day 1
for (const n of ["India", "Brazil", "France", "China", "Egypt", "Iran"]) act({ type: "att.set", id: sid(n), v: "P" });
act({ type: "session.begin" });
expectFail({ type: "day.set", day: 3 }, "FORBIDDEN", "delegate cannot change the day", egypt);
act({ type: "motion.raise", motion: { id: "mday2", type: "mod", topic: "Funding health systems", by: sid("India"), total: 90, per: 30 } });
act({ type: "motion.accept", id: "mday2" });
ok(s.floor.k === "mod" && s.segs[s.segs.length - 1].motion === "mday2" && s.segs[s.segs.length - 1].day === 2, "caucus segment links motion + day");
act({ type: "q.add", seat: sid("Brazil") });
act({ type: "sp.start" });
tick(18);
act({ type: "sp.next" });
const brSpeech = s.log.filter((e) => e.t === "speech").pop() as Extract<RoomState["log"][number], { t: "speech" }>;
ok(brSpeech.seat === sid("Brazil") && brSpeech.allot === 30_000 && brSpeech.day === 2 && Math.round(brSpeech.ms / 1000) === 18, `speech records 18 s of 30 s allotted on day 2 (${brSpeech.ms}/${brSpeech.allot})`);
act({ type: "note.set", sp: brSpeech.id, text: "Good answer to Iran's question", r: { content: 8 } });
act({ type: "caucus.end" });
const recBr = delegateRecord(s, sid("Brazil"))!;
ok(recBr.speeches.some((x) => x.remarks.some((r) => r.text.includes("Iran") && r.chair === "Peter")), "record shows chair remark");
ok(recBr.debatesTotal >= 2 && recBr.debatesSpoke >= 1 && recBr.perDebate.some((d) => d.title.includes("Funding") && d.spoke && d.allot === 30_000), `record: spoke in ${recBr.debatesSpoke} of ${recBr.debatesTotal} debates`);
ok(recBr.usePct != null && recBr.usePct <= 100, `record: used ${recBr.usePct}% of allotted time`);
ok(recBr.byDay.some((d) => d.day === 2), "record: day-wise breakdown");
const recIn = delegateRecord(s, sid("India"))!;
ok(recIn.motionsRaised.some((m) => m.title && m.day === 2 && m.outcome === "passed"), "record: motions raised by India");

// ── Final draft resolution ──
const d1 = () => s.docs.find((d) => d.id === "d1")!;
const origFile = JSON.stringify(d1().file);
expectFail({ type: "doc.final", id: "d1" }, null, "final DR needs a file or link");
act({ type: "doc.final", id: "d1", link: "https://docs.google.com/final-dr" });
ok(d1().final?.link === "https://docs.google.com/final-dr" && JSON.stringify(d1().file) === origFile, "final DR stored, original kept");
expectFail({ type: "doc.final", id: "d1", link: "https://x.y" }, "FORBIDDEN", "non-sponsor delegate cannot upload final DR", egypt);

// ── Amendments ──
expectFail({ type: "amend.raise", amend: { id: "am0", doc: "d1", op: "replace", unit: "line", clause: "", from: "a", to: "b" } }, null, "amendment needs a clause");
expectFail({ type: "amend.raise", amend: { id: "am0", doc: "d1", op: "add", unit: "word", clause: "3.2", to: "" } }, null, "add amendment needs text");
act({ type: "amend.raise", amend: { id: "am1", doc: "d1", by: sid("India"), op: "replace", unit: "line", clause: "Operative 3.2", from: "urges all nations", to: "calls upon all member states" } });
act({ type: "amend.raise", amend: { id: "am2", doc: "d1", by: sid("Iran"), op: "delete", unit: "paragraph", clause: "Preambulatory 4", from: "Repeated paragraph" } });
act({ type: "amend.raise", amend: { id: "am3", doc: "d1", by: sid("China"), op: "add", unit: "word", clause: "1.1", to: "sustainable" } });
ok(s.amends.map((a) => a.code).join() === "A1,A2,A3" && s.amends[0].day === 2, "amendments numbered A1..A3 on day 2");
act({ type: "amend.raise", amend: { id: "am4", doc: "d1", op: "add", unit: "line", clause: "5", to: "funding line" } }, egypt);
ok(s.amends.find((a) => a.id === "am4")?.by === sid("Egypt"), "delegate device raises own amendment");
expectFail({ type: "amend.vote", id: "am4" }, "FORBIDDEN", "delegate cannot open amendment vote", egypt);
act({ type: "amend.withdraw", id: "am4" }, egypt);
ok(s.amends.find((a) => a.id === "am4")?.status === "withdrawn", "delegate withdraws own amendment");
act({ type: "amend.vote", id: "am1" });
ok(s.vote?.amend === "am1" && s.amends[0].status === "voting", "amendment vote opened");
expectFail({ type: "vote.retarget", doc: "d1" }, null, "cannot retarget an amendment vote");
act({ type: "vote.start" });
const seq = s.vote!.seq;
const pvOk = ["Y", "A", "N"];
ok(!s.vote!.seq.length || (allowedBallots(s, s.vote!, seq[0], 0).every((b) => pvOk.includes(b))), "amendment ballots: yes / abstain / no only");
expectFail({ type: "vote.cast", seat: seq[0], b: "P", idx: 0 }, null, "no pass on amendments");
seq.forEach((seat, i) => act({ type: "vote.cast", seat, b: seat === sid("France") ? "N" : i % 4 === 0 ? "N" : "Y", idx: i }));
act({ type: "vote.finish" });
ok(s.vote!.phase === "result" && s.vote!.result?.outcome === "passed" && !s.vote!.result?.veto, `amendment passes on simple majority, France no veto (${s.vote!.result?.outcome})`);
ok(s.amends[0].status === "passed" && s.amends[0].result?.how === "vote", "A1 marked passed");
ok(d1().status === "introduced", "amendment vote does not change the DR status");
const av = s.log.filter((e) => e.t === "vote").pop() as Extract<RoomState["log"][number], { t: "vote" }>;
ok(av.amend === "am1" && av.ballots && Object.keys(av.ballots).length === seq.length, "vote log keeps every ballot");
act({ type: "vote.close" });
act({ type: "amend.record", id: "am2", yes: 3, no: 10, abs: 1 });
ok(s.amends[1].status === "failed" && s.amends[1].result?.how === "count", "placard count records A2 failed");
act({ type: "amend.remark", id: "am1", remark: "India argued this clearly, accepted by sponsors" });
act({ type: "amend.vote", id: "am3" });
act({ type: "vote.close" });
ok(s.amends[2].status === "pending", "closing an unfinished amendment vote returns it to pending");
const recIn2 = delegateRecord(s, sid("India"))!;
ok(recIn2.amends.length === 1 && recIn2.amends[0].status === "passed", "record lists India's amendment");
ok(recIn2.votes.some((x) => x.title.includes("Amendment A1") && x.ballot), "record lists India's ballot");

// ── Awards ──
act({ type: "awards.cols", cols: ["Day 1", "Day 2", "Day 3"] });
act({ type: "awards.mark", seat: sid("India"), col: "Day 1", v: 18 });
act({ type: "awards.mark", seat: sid("India"), col: "Day 2", v: 22.5 });
act({ type: "awards.import", cols: ["Day 1", "Day 2", "Day 3"], rows: [
  { seat: sid("Brazil"), values: { "Day 1": 20, "Day 2": 25, "Day 3": 24 } },
  { seat: sid("Iran"), values: { "Day 1": 15, "Day 2": "19", "Day 3": "" } },
  { seat: sid("China"), values: { "Day 1": 21, "Day 2": 21, "Day 3": 21 } },
  { seat: sid("France"), values: { "Day 1": 10, "Day 2": 12, "Day 3": 14 } },
  { seat: sid("Egypt"), values: { "Day 1": 9, "Day 2": 9, "Day 3": 9 } },
] });
const at = awardsTable(s);
ok(at[0].seat.name === "Brazil" && at[0].total === 69 && at[1].seat.name === "China" && at[1].total === 63, `awards ranked by total marks (${at.slice(0, 3).map((r) => r.seat.name + ":" + r.total).join(", ")})`);
ok(at.find((r) => r.seat.name === "India")?.total === 40.5 && at.find((r) => r.seat.name === "Iran")?.cells["Day 3"] === null, "decimal marks + blank cells");
expectFail({ type: "awards.mark", seat: sid("India"), col: "Day 1", v: 1 }, "FORBIDDEN", "delegates cannot enter marks", egypt);
act({ type: "awards.nominate", nom: { id: "n1", award: "Best Delegate", seat: sid("China"), remark: "Led the bloc, drafted DR 1/1 (chair's call over marks)" } });
act({ type: "awards.nominate", nom: { id: "n2", award: "High Commendation", seat: sid("Brazil"), remark: "Most consistent" } });
expectFail({ type: "awards.review", status: "approved" }, null, "cannot approve before submission", { kind: "system" });
act({ type: "awards.submit" });
ok(s.awards.status === "submitted" && s.awards.locked, "awards sent for approval and marks locked");
expectFail({ type: "awards.mark", seat: sid("India"), col: "Day 3", v: 5 }, null, "locked marks cannot change");
expectFail({ type: "awards.nominate", nom: { id: "n3", award: "Special Mention", seat: sid("India"), remark: "" } }, null, "cannot change winners after sending");
expectFail({ type: "awards.review", status: "approved" }, "FORBIDDEN", "a chair cannot approve awards");
act({ type: "awards.review", status: "returned", note: "Add a verbal mention", by: "Founder" }, { kind: "system" });
ok(s.awards.status === "returned" && !s.awards.locked && s.awards.note === "Add a verbal mention", "organizer returns with a note");
act({ type: "awards.nominate", nom: { id: "n3", award: "Verbal Mention", seat: sid("India"), remark: "Strong amendment A1" } });
act({ type: "awards.submit" });
act({ type: "awards.review", status: "approved", by: "Founder" }, { kind: "chair", member: "org", chair: "org", organizer: true });
ok(s.awards.status === "approved" && s.awards.noms.length === 3, "organizer approves the winners");

// ── Announcements ──
act({ type: "announce.set", id: "an1", text: "Lunch in 10 minutes", from: "Committee Head" }, { kind: "system" });
ok(s.announce?.text === "Lunch in 10 minutes" && s.announce.from === "Committee Head", "broadcast announcement shown in room");
expectFail({ type: "announce.set", id: "an2", text: "hi" }, "FORBIDDEN", "delegates cannot announce", egypt);
act({ type: "announce.clear" });
ok(s.announce === null, "chair clears announcement");

// ── Committee report ──
const rep = committeeReport(s);
ok(rep.days.length >= 2 && rep.days.some((d) => d.day === 2 && d.amends.length === 4 && d.debates.length >= 1), "report: day-by-day with debates and amendments");
ok(rep.totals.amends === 4 && rep.totals.amendsPassed === 1 && rep.delegates.length === s.seats.length, "report: totals and every delegate");
ok(rep.docs.find((d) => d.id === "d1")?.amends.length === 4 && !!rep.docs.find((d) => d.id === "d1")?.final, "report: DR with amendments + final version");
const live = liveSummary(s, now);
ok(live.day === 2 && live.awards === "approved" && live.seats === s.seats.length, "organizer live summary");

// ── Old rooms (created before these features) still load ──
const legacy = JSON.parse(JSON.stringify(s));
delete legacy.day; delete legacy.amends; delete legacy.awards; delete legacy.announce;
const migrated = apply(legacy, { type: "committee.set", topic: legacy.committee.topic }, { now, actor: peter });
ok(migrated.day === 1 && Array.isArray(migrated.amends) && migrated.awards.cols.length === 3 && migrated.announce === null, "legacy room migrates");


// ── Organizer features: announcement receipts, room mic, seat people, allotment sheet ──
{
  const sys: Actor = { kind: "system" };
  const org: Actor = { kind: "chair", member: "mo", chair: "org", organizer: true };
  const del: Actor = { kind: "delegate", member: "md", seat: sid("Austria") };
  act({ type: "announce.set", id: "an1", text: "Lunch in 10 minutes", from: "Founder" }, sys);
  ok(s.announce?.acks?.length === 0, "announcement starts with no acknowledgements");
  act({ type: "announce.ack", id: "an1" }, peter);
  act({ type: "announce.ack", id: "an1" }, peter);
  act({ type: "announce.ack", id: "an1" }, christian);
  ok(s.announce?.acks?.length === 2 && s.announce.acks[0].name === "Peter", "chairs acknowledge once each, by name");
  act({ type: "announce.ack", id: "old" }, peter);
  ok(s.announce?.acks?.length === 2, "ack of a replaced announcement is ignored");
  expectFail({ type: "announce.ack", id: "an1" }, "FORBIDDEN", "delegates can't acknowledge for the chairs", del);

  ok(s.mic.on === false && s.mic.req === null, "mic starts off");
  act({ type: "mic.request", by: "Aarush" }, sys);
  ok(s.mic.req?.by === "Aarush", "organizer request reaches the room");
  expectFail({ type: "mic.on" }, "FORBIDDEN", "delegates can't turn the mic on", del);
  expectFail({ type: "mic.request" }, "FORBIDDEN", "a chair (not organizer) can't fake a request", christian);
  act({ type: "mic.on" }, christian);
  ok(s.mic.on && s.mic.by === "Christian" && s.mic.req === null, "chair turns the mic on, request cleared");
  act({ type: "mic.request", by: "Aarush" }, sys);
  ok(s.mic.req === null, "no request while the mic is already on");
  act({ type: "mic.off" }, sys);
  ok(!s.mic.on, "organizer can stop the mic");
  act({ type: "mic.request", by: "Aarush" }, org);
  act({ type: "mic.decline" }, peter);
  ok(s.mic.req === null && !s.mic.on, "chair can decline a request");

  act({ type: "seats.add", seats: [{ id: "px", name: "Kenya", person: "Aarav Sharma", school: "DPS" }] });
  const k = s.seats.find((x) => x.name === "Kenya")!;
  ok(k.person === "Aarav Sharma" && k.school === "DPS", "seat keeps the allotted delegate and school");
  act({ type: "seat.person", id: k.id, person: "Diya Patel", school: "" });
  ok(s.seats.find((x) => x.id === k.id)!.person === "Diya Patel" && !s.seats.find((x) => x.id === k.id)!.school, "seat person can be edited");
  act({ type: "event.set", event: "SMJMUN 2027" });
  ok(s.event === "SMJMUN 2027", "event label stored");
  ok(liveSummary(s, now).mic.on === false && "vote" in liveSummary(s, now), "live summary has mic and vote fields");

  ok(canSee(s, "c:c1", "org") && canSee(s, "o:abc", "org") && !canSee(s, "s:x", "org"), "organizer desk thread: chairs + organizers only");
  ok(canPost(s, "s:x", "org") !== null && canPost(s, "c:c1", "org") === null, "delegates can't post to the organizer desk");

  const grid = [
    ["SMJMUN 2027 allotments"],
    ["S.No", "Committee", "Country", "Delegate Name", "School", "Agenda", "Chairs"],
    ["1", "UNHRC", "India", "Aarav Sharma", "DPS", "Right to privacy", "Arjun; Sara"],
    ["2", "UNHRC", "France", "Diya Patel", "Modern School", "", ""],
    ["3", "unhrc", "india", "Dup", "", "", ""],
    ["4", "WHO", "Brazil", "Kabir", "St. Columba's", "Health systems", "Meera"],
    ["5", "", "Japan", "No committee", "", "", ""],
    [],
    ["6", "WHO", "Japan", "Ananya", "", "", ""],
  ];
  const r = mapAllotment(grid);
  ok(r.committees.length === 2 && r.rows === 4, "allotment sheet: 2 committees, 4 delegates");
  const hrc = r.committees.find((c) => c.short === "UNHRC")!;
  ok(hrc.topic === "Right to privacy" && hrc.chairs.join(",") === "Arjun,Sara" && hrc.seats[0].person === "Aarav Sharma" && hrc.seats[0].school === "DPS", "agenda, chairs, person and school read");
  ok(r.skipped.length === 2, "duplicate and committee-less rows reported");
  let threw = false;
  try {
    mapAllotment([["Name", "School"], ["a", "b"]]);
  } catch {
    threw = true;
  }
  ok(threw, "sheet without committee/country columns is rejected");
}

// ── Performance: state size and apply speed ──
act({ type: "q.clear" });
act({ type: "q.drop" });
const t0 = performance.now();
for (let i = 0; i < 200; i++) {
  act({ type: "q.add", seat: sid("Austria") });
  act({ type: "sp.start" });
  tick(3);
  act({ type: "sp.next" });
}
const dt = (performance.now() - t0) / 600;
const size = JSON.stringify(s).length;
console.log(`apply: ${dt.toFixed(2)} ms/action, state ${Math.round(size / 1024)} KB after ${s.log.length} log entries`);
ok(dt < 5, "apply under 5 ms");

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
