/**
 * SMJMUN Chamber — founder review round 2 (Dec 2026) engine checks.
 * Run: npx tsx scripts/chamber-review2-test.ts
 */
import { apply, EngineError, type Action } from "../lib/dais/engine";
import { newRoomState } from "../lib/dais/defaults";
import { appealsLeft, censureOf, pendingSources, presentSeats, remaining } from "../lib/dais/derive";
import { committeeReport, delegateRecord, floorRows, liveSummary } from "../lib/dais/report";
import type { Actor, RoomState } from "../lib/dais/types";

let now = 5_000_000;
let s: RoomState = newRoomState();
const chair: Actor = { kind: "chair", member: "m1", chair: "c1" };
let passed = 0;
let failed = 0;
const ok = (c: unknown, label: string) => {
  if (c) passed++;
  else {
    failed++;
    console.error("✗", label);
  }
};
const act = (a: Action, actor: Actor = chair) => (s = apply(s, a, { now, actor }));
const tick = (sec: number) => (now += sec * 1000);
const sid = (n: string) => s.seats.find((x) => x.name === n)!.id;
function expectFail(a: Action, label: string, actor: Actor = chair) {
  try {
    apply(s, a, { now, actor });
    ok(false, `${label} (expected failure)`);
  } catch (e) {
    ok(e instanceof EngineError, `${label} → ${(e as Error).message}`);
  }
}

// ── Setup: 4 delegations, in session ──
act({ type: "committee.set", short: "DISEC", full: "Disarmament", icon: "un", topic: "Security" });
act({ type: "chairs.set", chairs: [{ id: "c1", name: "Aarush" }] });
act({ type: "seats.add", seats: ["India", "Bhutan", "Japan", "Argentina"].map((n, i) => ({ id: `s${i}`, name: n })) });
act({ type: "session.start" });
act({ type: "att.all", v: "PV" });
act({ type: "session.begin" });
ok(s.phase === "live", "session live");

// ── Delegates cannot mark their own roll call by default ──
ok(s.settings.access.ownStatus === false, "self roll call is off by default");
act({ type: "member.add", id: "d1", member: { kind: "delegate", name: "Del", seat: sid("India") } }, { kind: "system" });
if (s.members.d1 && s.members.d1.status !== "in") act({ type: "member.approve", id: "d1" });
expectFail({ type: "att.set", id: sid("India"), v: "P" }, "delegate cannot change own status", { kind: "delegate", member: "d1", seat: sid("India") });

// ── Mod caucus: Extend reaches a speaker whose slot was clipped ──
act({ type: "motion.raise", motion: { id: "mm1", type: "mod", topic: "Border security", by: sid("Japan"), total: 60, per: 45 } });
act({ type: "motion.accept", id: "mm1" });
ok(s.floor.k === "mod", "mod caucus on the floor");
act({ type: "q.add", list: "floor", seat: sid("India") });
act({ type: "sp.start", list: "floor" });
tick(40);
act({ type: "sp.next", list: "floor" }); // Japan (proposer pinned last) gets the 20 s left
const f1 = s.floor.k === "mod" ? s.floor : null;
ok(f1?.list.cur && f1.list.cur.timer.dur <= 20_000, `next speaker clipped to the time left (${f1?.list.cur?.timer.dur})`);
act({ type: "caucus.extend", sec: 300 });
const f2 = s.floor.k === "mod" ? s.floor : null;
ok(f2 && f2.total.dur === 360_000, "caucus total extended");
ok(f2?.list.cur?.timer.dur === 45_000, `clipped speaker now has their full 45 s (${f2?.list.cur?.timer.dur})`);
ok(f2 && remaining(f2.total, now) > 0, "caucus has time left after extend");

// ── Edit the motion on the floor (no second report entry) ──
act({ type: "caucus.edit", topic: "Cyber security", total: 600 });
const f3 = s.floor.k === "mod" ? s.floor : null;
ok(f3?.m.topic === "Cyber security" && f3.total.dur === 600_000, "mod caucus agenda and total edited");
const modLogs = s.log.filter((x) => x.t === "motion" && x.id === "mm1");
ok(modLogs.length === 1 && modLogs[0].t === "motion" && modLogs[0].topic === "Cyber security", "report keeps one entry, updated");
act({ type: "caucus.end" });

act({ type: "motion.raise", motion: { id: "cm1", type: "custom", name: "Enter GSL", by: sid("India"), total: 0 } });
act({ type: "motion.accept", id: "cm1" });
ok(s.floor.k === "custom" && s.floor.timer === null, "custom motion without a clock");
act({ type: "caucus.edit", name: "Begin GSL", total: 90 });
ok(s.floor.k === "custom" && s.floor.m.name === "Begin GSL" && s.floor.timer?.dur === 90_000, "custom motion renamed and given a 1:30 clock");
act({ type: "caucus.edit", total: 0 });
ok(s.floor.k === "custom" && s.floor.timer === null, "custom clock removed");
act({ type: "caucus.end" });
expectFail({ type: "caucus.edit", total: 60 }, "nothing to edit on the GSL");

// ── New day: roll call again, pending motions lapse ──
act({ type: "motion.raise", motion: { id: "un1", type: "unmod", by: sid("Bhutan"), total: 600 } });
ok(s.motions.length === 1, "a motion is pending at the end of Day 1");
act({ type: "day.set", day: 2 });
ok(s.day === 2 && s.phase === "rollcall", "Day 2 opens with the roll call");
ok(s.motions.length === 0, "Day 1's pending motion lapsed");
const lapsed = s.log.find((x) => x.t === "motion" && x.id === "un1");
ok(lapsed?.t === "motion" && lapsed.outcome === "withdrawn", "lapsed motion recorded as withdrawn");
ok(Object.keys(s.att).length === 0, "attendance cleared for the new roll call");
ok(s.everPresent.length === 4, "Day 1 presence kept for the records");
act({ type: "att.all", v: "P" });
act({ type: "session.begin" });
ok(s.phase === "live", "Day 2 session begins");
const lastSeg = s.segs[s.segs.length - 1];
ok(lastSeg.day === 2 && lastSeg.kind === "gsl" && lastSeg.end == null, "Day 2 opens a fresh GSL segment");
act({ type: "day.set", day: 1 });
ok(s.phase === "live" && s.day === 1, "going back to Day 1 does not re-run the roll call");
act({ type: "day.set", day: 2 });
ok(s.phase === "live", "returning to Day 2 (already visited) does not re-run the roll call");

// ── Step 2: motion rules ──
const fresh = newRoomState();
ok(fresh.settings.motions.enabled.cotw === false && fresh.settings.motions.enabled.tour === false, "new rooms: cotw and tour off");
ok(fresh.settings.voting.veto === "off", "veto off by default");

// Opening motion is logged once per day
act({ type: "session.motion", by: sid("Japan") });
act({ type: "session.motion", by: sid("India") });
const opens = s.log.filter((x) => x.t === "motion" && x.id === "open-2");
ok(opens.length === 1 && opens[0].t === "motion" && opens[0].by === sid("India") && opens[0].outcome === "passed", "opening motion logged once, raiser updated");
expectFail({ type: "session.motion", by: sid("India") }, "delegate cannot record the opening motion", { kind: "delegate", member: "d1", seat: sid("India") });

// Max 5 on the floor
for (let i = 0; i < 5; i++)
  act({ type: "motion.raise", motion: { id: `x${i}`, type: "custom", name: `Motion number ${i}`, by: sid("Bhutan"), total: 0 } });
ok(s.motions.length === 5, "5 motions on the floor");
expectFail({ type: "motion.raise", motion: { id: "x5", type: "custom", name: "Sixth", by: sid("Japan"), total: 0 } }, "6th motion blocked");

// One passes → the rest fail
act({ type: "motion.accept", id: "x2" });
ok(s.motions.length === 0, "floor cleared after a pass");
const outs = [0, 1, 3, 4].map((i) => s.log.find((x) => x.t === "motion" && x.id === `x${i}`));
ok(outs.every((x) => x?.t === "motion" && x.outcome === "failed"), "the other 4 motions failed");
act({ type: "caucus.end" });

// Repeat motion: same text, any case/spacing, any day, any delegate
let code = "";
try {
  apply(s, { type: "motion.raise", motion: { id: "r1", type: "custom", name: "  MOTION number 2 ", by: sid("Argentina"), total: 0 } }, { now, actor: chair });
} catch (e) {
  code = (e as EngineError).code ?? "";
}
ok(code === "REPEAT_MOTION", `repeat of a passed motion blocked (${code})`);
expectFail({ type: "motion.raise", motion: { id: "r2", type: "custom", name: "motion number 0", by: sid("India"), total: 0 } }, "repeat of a failed motion blocked");
expectFail({ type: "motion.raise", motion: { id: "r3", type: "unmod", by: sid("Japan"), total: 600 } }, "Day 1's lapsed unmod cannot be repeated on Day 2");
act({ type: "motion.raise", motion: { id: "r4", type: "unmod", by: sid("Japan"), total: 300 } });
ok(s.motions.some((m) => m.id === "r4"), "different duration is a different motion");
act({ type: "motion.reject", id: "r4" });
expectFail({ type: "motion.raise", motion: { id: "r5", type: "unmod", by: sid("India"), total: 300, per: 60 } }, "a leftover speaking time does not make an unmod different");

// ── Step 3: GSL yields, points, marks ──
ok(s.floor.k === "gsl", "back on the GSL");
const gslCur = () => s.gsl.cur!;
for (const n of ["India", "Bhutan", "Japan", "Argentina"]) act({ type: "q.add", list: "gsl", seat: sid(n) });
act({ type: "sp.start", list: "gsl" });
tick(30);
// yield to the next speaker: time goes to whoever is next, shown on top of their own time
act({ type: "sp.yield", list: "gsl", to: "next" });
const y1 = s.log.findLast((e) => e.t === "yield");
ok(y1?.t === "yield" && y1.kind === "next" && y1.seat === sid("India") && y1.to[0] === sid("Bhutan"), "India yields to the next speaker (Bhutan)");
ok(gslCur().seat === sid("Bhutan") && gslCur().yielded === 60_000 && gslCur().timer.dur === s.gsl.sec * 1000 + 60_000, `Bhutan's clock: own time + ${gslCur().yielded} ms yielded`);
ok(gslCur().from === sid("India"), "Bhutan's slot shows who yielded");
expectFail({ type: "sp.yield", list: "gsl", to: sid("Japan") }, "cannot yield to a chosen delegation");

// yield to questions: speaker stays, askers recorded (no limit), editable later
act({ type: "sp.start", list: "gsl" });
tick(20);
act({ type: "sp.yield", list: "gsl", to: "questions", seats: [sid("Japan"), sid("Argentina"), sid("Bhutan")] });
const y2 = s.log.findLast((e) => e.t === "yield");
ok(y2?.t === "yield" && y2.kind === "questions" && y2.to.length === 2 && !y2.to.includes(sid("Bhutan")), "yield to questions: askers recorded, the speaker left out");
ok(gslCur().seat === sid("Bhutan") && gslCur().yieldTo?.kind === "questions", "speaker stays on the floor to answer");
expectFail({ type: "sp.yield", list: "gsl", to: "comments" }, "cannot yield twice");
act({ type: "yield.who", id: y2!.id, seats: [sid("Japan"), sid("Argentina"), sid("India")] });
ok((s.log.find((e) => e.id === y2!.id) as { to: string[] }).to.length === 3, "askers edited (3, no limit)");
const adj0 = s.adj.length;
act({ type: "remark.add", seat: sid("Japan"), text: "Sharp question on funding", pts: 2, ctx: "Yield to questions (asked)", ref: y2!.id });
act({ type: "remark.add", seat: sid("Bhutan"), text: "Answered well", pts: 0, ctx: "Yield to questions (answered)", ref: y2!.id });
ok(s.log.filter((e) => e.t === "remark" && e.ref === y2!.id).length === 2 && s.adj.length === adj0 + 1, "remarks for both sides; points only where given");
expectFail({ type: "remark.add", seat: sid("Japan"), text: "x" }, "a delegate cannot write remarks", { kind: "delegate", member: "d1", seat: sid("India") });
act({ type: "sp.next", list: "gsl" });
ok(gslCur().seat === sid("Japan"), "Next moves on after the questions");

// yield to the Executive Board: speech ends, next speaker ready
act({ type: "sp.start", list: "gsl" });
tick(10);
const jsp = gslCur().sp;
act({ type: "sp.yield", list: "gsl", to: "chair" });
ok(s.log.some((e) => e.t === "yield" && e.kind === "chair" && e.sp === jsp) && s.log.some((e) => e.t === "speech" && e.id === jsp), "yield to the EB logs the speech and the yield");
ok(gslCur().seat === sid("Argentina"), "next speaker ready");

// no yields outside the GSL
act({ type: "motion.raise", motion: { id: "ym1", type: "mod", topic: "Yields test", by: sid("India"), total: 300, per: 60 } });
act({ type: "motion.accept", id: "ym1", pin: "first" });
ok(s.floor.k === "mod" && s.floor.list.cur?.seat === sid("India"), "proposer chose to speak first");
act({ type: "sp.start" });
tick(5);
expectFail({ type: "sp.yield", to: "next" }, "no yield in a moderated caucus");
act({ type: "caucus.end" });
act({ type: "motion.raise", motion: { id: "ym2", type: "mod", topic: "Pin last", by: sid("Japan"), total: 300, per: 60 } });
act({ type: "motion.accept", id: "ym2", pin: "last" });
ok(s.floor.k === "mod" && s.floor.list.pin === sid("Japan") && !s.floor.list.cur, "proposer chose to speak last");
act({ type: "caucus.end" });

// points
act({ type: "point.raise", id: "p-ppp", kind: "ppp", by: sid("India") });
act({ type: "point.raise", id: "p-ppi", kind: "ppi", by: sid("Japan") });
const before = s.adj.filter((a) => a.seat === sid("Japan")).reduce((n, a) => n + a.pts, 0);
act({ type: "point.marks", id: "p-ppi", marks: s.settings.points.pointMarks });
const after = s.adj.filter((a) => a.seat === sid("Japan")).reduce((n, a) => n + a.pts, 0);
ok(after - before === 1, "Parliamentary Inquiry: EB gives +1 (ROP)");
act({ type: "point.marks", id: "p-ppi", marks: 1 });
ok(s.adj.filter((a) => a.seat === sid("Japan")).reduce((n, a) => n + a.pts, 0) === after, "giving the same marks again adds nothing");
expectFail({ type: "point.marks", id: "p-ppp", marks: 1 }, "no marks for Personal Privilege");
act({ type: "point.raise", id: "p-poi1", kind: "poi", by: sid("India"), on: sid("Argentina"), source: "Times of India" });
ok(s.log.some((e) => e.t === "point" && e.id === "p-poi1" && e.status === "given"), "POI with a source: settled");
act({ type: "point.raise", id: "p-poi2", kind: "poi", by: sid("India"), on: sid("Bhutan") });
let pend = pendingSources(s, now);
ok(pend.length === 1 && !pend[0].overdue && pend[0].e.due && "day" in pend[0].e.due && pend[0].e.due.day === 3, "POI without a source: pending, due by the end of Day 3");
act({ type: "point.raise", id: "p-poi3", kind: "poi", by: sid("Japan"), on: sid("Argentina"), due: { at: now + 60_000 } });
tick(61);
pend = pendingSources(s, now);
ok(pend.length === 2 && pend[0].e.id === "p-poi3" && pend[0].overdue, "timed source overdue first");
const argBefore = s.adj.filter((a) => a.seat === sid("Argentina")).reduce((n, a) => n + a.pts, 0);
act({ type: "point.settle", id: "p-poi3", how: "deduct", pts: 2, remark: "No source by 4 pm" });
ok(s.adj.filter((a) => a.seat === sid("Argentina")).reduce((n, a) => n + a.pts, 0) === argBefore - 2, "deduct: −2 to the delegate who owed the source");
act({ type: "day.set", day: 3 });
act({ type: "att.all", v: "P" });
act({ type: "session.begin" });
act({ type: "day.set", day: 4 });
ok(pendingSources(s, now).some((p) => p.e.id === "p-poi2" && p.overdue), "Day 3 passed: Bhutan's source is overdue");
act({ type: "point.source", id: "p-poi2", source: "UN report 2025" });
ok(pendingSources(s, now).length === 0, "source received: nothing pending");
expectFail({ type: "point.settle", id: "p-poi2", how: "waive" }, "a settled point cannot be settled again");
expectFail({ type: "point.raise", kind: "poi", by: sid("India") }, "POI needs the speaker it was raised on");

// records
const recJ = delegateRecord(s, sid("Japan"))!;
ok(recJ.floor.some((f) => /Asked a question/.test(f.what) && f.remarks[0]?.text === "Sharp question on funding" && f.pts === 2), "Japan's record: asked a question, remark and +2");
ok(recJ.floor.some((f) => /Parliamentary Inquiry/.test(f.what) && f.pts === 1), "Japan's record: Parliamentary Inquiry +1");
const recA = delegateRecord(s, sid("Argentina"))!;
ok(recA.floor.some((f) => /Point of Information/.test(f.what) && f.pts === -2), "Argentina's record: missing source −2");
const recB = delegateRecord(s, sid("Bhutan"))!;
ok(recB.floor.some((f) => /yielded to questions/i.test(f.what) && f.remarks.some((r) => r.text === "Answered well")), "Bhutan's record: own yield with the remark");
ok(recB.floor.some((f) => /Got 60 s yielded by India/.test(f.what)), "Bhutan's record: time yielded by India");
ok(s.settings.points.ask === true && newRoomState().settings.points.pointMarks === 1, "defaults: ask for marks, +1 per point");

// ── Step 4: documents ──
{
  const dlg = { kind: "delegate", member: "d1", seat: sid("India") } as Actor;
  act({ type: "settings.patch", section: "access", value: { delegateDocs: true } });
  ok(s.settings.docs.sponsorsLabel === "Signatories" || s.settings.docs.sponsorsLabel === "Sponsors", "signatories label");
  ok(newRoomState().settings.docs.sponsorsLabel === "Signatories" && newRoomState().settings.docs.js.abbr === "JS", "new rooms: Signatories, Joint Statement");
  act({ type: "doc.submit", doc: { id: "dr1", kind: "dr", title: "Funding the response", authors: [sid("India"), sid("Japan")], sponsors: [sid("Bhutan")] } });
  const dr1 = s.docs.find((d) => d.id === "dr1")!;
  ok(dr1.authors?.length === 2 && dr1.sponsors.length === 1 && dr1.status === "submitted", "DR with 2 authors and 1 signatory");
  const lg = s.log.findLast((e) => e.t === "doc");
  ok(lg?.t === "doc" && lg.seats.length === 3, "authors and signatories both get document points");
  expectFail({ type: "doc.submit", doc: { id: "dr2", kind: "dr", title: "Second", authors: [sid("Japan")] } }, "Japan cannot author a second DR");
  let c2 = "";
  try {
    apply(s, { type: "doc.submit", doc: { id: "dr2", kind: "dr", title: "Second", authors: [sid("Argentina"), sid("India")] } }, { now, actor: chair });
  } catch (e) {
    c2 = (e as EngineError).code;
  }
  ok(c2 === "AUTHOR_TAKEN", "an author of DR 1 cannot author DR 2 (AUTHOR_TAKEN)");
  act({ type: "doc.submit", doc: { id: "dr2", kind: "dr", title: "Second", authors: [sid("Argentina")], sponsors: [sid("India"), sid("Japan")] } });
  ok(s.docs.find((d) => d.id === "dr2")?.sponsors.length === 2, "…but can sign another DR");
  expectFail({ type: "doc.submit", doc: { id: "dr3", kind: "dr", title: "Third", authors: [sid("Bhutan")], sponsors: [sid("Bhutan")] } }, "author cannot also be a signatory");
  expectFail({ type: "doc.submit", doc: { id: "dr3", kind: "dr", title: "No authors" } }, "DR needs authors");

  // joint statement: min 2 authors, subject, EB approval when sent by a delegate
  expectFail({ type: "doc.submit", doc: { id: "js0", kind: "js", title: "Alone", subject: "x", authors: [sid("Bhutan")] } }, "JS needs two authors");
  expectFail({ type: "doc.submit", doc: { id: "js0", kind: "js", title: "No subject", authors: [sid("Bhutan"), sid("Japan")] } }, "JS needs a subject");
  act({ type: "doc.submit", doc: { id: "js1", kind: "js", title: "Clean water pledge", subject: "Shared rivers", authors: [sid("Japan"), sid("Bhutan"), sid("Argentina")] } }, dlg);
  const js1 = s.docs.find((d) => d.id === "js1")!;
  ok(js1.status === "pending" && js1.authors?.[0] === sid("India") && js1.authors.length === 4 && js1.code.startsWith("JS"), "delegate's JS waits for EB approval; submitter is an author (no author limit)");
  act({ type: "doc.submit", doc: { id: "js2", kind: "js", title: "Off topic", subject: "Football", authors: [sid("Japan"), sid("Bhutan")] } }, dlg);
  act({ type: "doc.reject", id: "js2", reason: "Off-topic" });
  ok(s.docs.find((d) => d.id === "js2")?.status === "rejected" && s.docs.find((d) => d.id === "js2")?.reason === "Off-topic", "EB rejects an off-topic JS");
  act({ type: "doc.approve", id: "js1" });
  ok(s.docs.find((d) => d.id === "js1")?.status === "submitted", "EB approves the JS");
  expectFail({ type: "doc.approve", id: "js1" }, "delegate cannot approve", dlg);

  // friendly vs normal amendments
  act({ type: "amend.raise", amend: { id: "am1", doc: "dr1", by: sid("Bhutan"), clause: "2", op: "add", unit: "word", to: "urgently" } });
  expectFail({ type: "amend.authors", id: "am1", accept: true, by: sid("Bhutan") }, "only an author answers for the authors");
  act({ type: "amend.authors", id: "am1", accept: true, by: sid("Japan") });
  const am1 = s.amends.find((x) => x.id === "am1")!;
  ok(am1.status === "passed" && am1.kind === "friendly" && am1.answeredBy === sid("Japan") && !am1.result, "authors accept: friendly, in without a vote");
  act({ type: "amend.raise", amend: { id: "am2", doc: "dr1", by: sid("Argentina"), clause: "3", op: "delete", unit: "line", from: "all states" } });
  act({ type: "amend.authors", id: "am2", accept: false, by: sid("India") });
  ok(s.amends.find((x) => x.id === "am2")?.kind === "normal" && s.amends.find((x) => x.id === "am2")?.status === "pending", "authors refuse: normal, waits for a vote");
  act({ type: "amend.record", id: "am2", yes: 3, no: 1, abs: 0 });
  ok(s.amends.find((x) => x.id === "am2")?.status === "passed", "normal amendment passes on a simple majority");
  act({ type: "amend.reopen", id: "am1" });
  ok(!s.amends.find((x) => x.id === "am1")?.kind, "reopen clears the authors' answer");

  // records + organizer summary
  const rI = delegateRecord(s, sid("India"))!;
  ok(rI.docs.some((d) => d.code === dr1.code && d.role === "author") && rI.docs.some((d) => d.role === "signatory"), "India's record: author of DR 1, signatory of DR 2");
  const sum = liveSummary(s, now);
  ok(sum.drs.length === 2 && sum.drs.every((d) => !d.debating), "SG summary lists approved DRs");
  act({ type: "intro.open", doc: "dr1" });
  ok(liveSummary(s, now).drs.find((d) => d.id === "dr1")?.debating === true, "SG summary: debate on DR 1 started");
}

// ── Step 5: appeals, plea to follow up, impeachment, censure ──
{
  const ind: Actor = { kind: "delegate", member: "d1", seat: sid("India") };
  if (s.intro) act({ type: "intro.close" });
  act({ type: "att.all", v: "PV" });
  // appeals: no vote, 2 a day per delegate (appeals + pleas together)
  act({ type: "appeal.raise", id: "ap1", text: "The chair skipped our placard twice" }, ind);
  ok(s.appeals.length === 1 && s.appeals[0].seat === sid("India") && s.appeals[0].kind === "appeal", "delegate raises an appeal (no vote)");
  expectFail({ type: "appeal.respond", id: "ap1", response: "x" }, "delegate cannot answer an appeal", ind);
  act({ type: "appeal.respond", id: "ap1", response: "Spoke to the co-chair, India is next on the list" });
  ok(s.appeals[0].response.startsWith("Spoke") && s.appeals[0].respondedBy === "c1", "EB records what action it took");
  expectFail({ type: "appeal.raise", text: "Again", parent: "nope" }, "plea needs an earlier appeal", ind);
  act({ type: "appeal.raise", id: "ap2", text: "Still skipped", parent: "ap1" }, ind);
  ok(s.appeals[1].kind === "plea" && s.appeals[1].parent === "ap1", "plea to follow up links the earlier appeal");
  ok(appealsLeft(s, sid("India")) === 0, "India has used both appeals today");
  expectFail({ type: "appeal.raise", text: "Third one" }, "third appeal in a day is refused", ind);
  act({ type: "appeal.raise", id: "ap3", seat: sid("Japan"), text: "Noise from the back" });
  expectFail({ type: "appeal.raise", seat: sid("Japan"), text: "Plea on India's", parent: "ap1" }, "plea must follow up your own appeal");
  ok(liveSummary(s, now).appeals.length === 3 && liveSummary(s, now).appeals[0].text.includes("placard"), "SG summary has every appeal with the text");

  // impeachment: 2/3 of the committee, then the SG decides
  act({ type: "impeach.raise", id: "im1", chair: "c1", reason: "Ignores appeals" }, ind);
  ok(s.impeach[0].status === "raised" && s.impeach[0].by === sid("India") && s.impeach[0].chairName === "Aarush", "delegate raises an impeachment");
  expectFail({ type: "impeach.raise", chair: "c1", reason: "Again please" }, "only one open impeachment per member", ind);
  expectFail({ type: "impeach.decide", id: "im1", accept: true, newName: "X" }, "impeachment must pass the committee first", { kind: "system" });
  act({ type: "impeach.record", id: "im1", yes: 2, no: 2, abs: 0 });
  ok(s.impeach[0].status === "failed" && s.impeach[0].vote?.needed === 3, `2 of 4 is short of 2/3 (needs 3): ${JSON.stringify(s.impeach[0])} present ${presentSeats(s).length}`);
  act({ type: "impeach.raise", id: "im2", chair: "c1", by: sid("Japan"), reason: "Unfair to small delegations" });
  act({ type: "impeach.record", id: "im2", yes: 3, no: 1, abs: 0 });
  ok(s.impeach[1].status === "sent", "3 of 4 passes: sent to the Secretariat General");
  ok(liveSummary(s, now).impeach.some((x) => x.id === "im2" && x.status === "sent"), "SG summary shows the impeachment");
  // a remark by the old chair before the change keeps the old name
  act({ type: "remark.add", seat: sid("Bhutan"), text: "Good point", ctx: "Remark" });
  tick(5);
  expectFail({ type: "impeach.decide", id: "im2", accept: true, newName: "Riya" }, "chair cannot decide their own impeachment");
  act({ type: "impeach.decide", id: "im2", accept: true, newName: "Riya", note: "Replaced after review", by: "SG" }, { kind: "system" });
  ok(s.impeach[1].status === "accepted" && s.chairs[0].name === "Riya" && s.ebChanges[0]?.from === "Aarush" && s.ebChanges[0].to === "Riya", "SG accepts: chair renamed, old → new kept");
  const rep = committeeReport(s);
  ok(rep.ebChanges.length === 1 && rep.appeals.length === 3 && rep.impeach.length === 2, "report keeps EB change, appeals and impeachments");
  ok(floorRows(s, sid("Bhutan")).some((r) => r.remarks.some((m) => m.by === "Aarush")), "old remark still credited to the old chair");
  ok(floorRows(s, sid("India")).some((r) => r.what.includes("Appeal")), "delegate record lists the appeal");

  // censure by the EB: reason + whom + how long
  expectFail({ type: "censure.raise", seat: sid("Argentina"), reason: "Abuse", how: "eb" }, "delegate cannot censure", ind);
  expectFail({ type: "censure.raise", seat: sid("Argentina"), reason: "", how: "eb" }, "EB censure needs a reason");
  act({ type: "q.add", list: "gsl", seat: sid("Argentina") });
  act({ type: "censure.raise", id: "cs1", seat: sid("Argentina"), reason: "Abusive language", how: "eb", until: s.day });
  ok(censureOf(s, sid("Argentina"))?.id === "cs1" && !presentSeats(s).some((x) => x.id === sid("Argentina")), "censured delegation is off the floor");
  ok(!s.gsl.queue.includes(sid("Argentina")), "censured delegation leaves the speakers' list");
  expectFail({ type: "q.add", list: "gsl", seat: sid("Argentina") }, "censured delegation cannot be added to a list");
  act({ type: "member.add", id: "d4", member: { kind: "delegate", name: "Arg", seat: sid("Argentina") } }, { kind: "system" });
  if (s.members.d4 && s.members.d4.status !== "in") act({ type: "member.approve", id: "d4" });
  const arg: Actor = { kind: "delegate", member: "d4", seat: sid("Argentina") };
  expectFail({ type: "amend.raise", amend: { id: "amx", doc: "dr1", by: sid("Argentina"), clause: "1", op: "add", unit: "word", to: "x" } }, "censured delegate is blocked", arg);
  act({ type: "appeal.raise", id: "ap4", text: "We apologise, please lift it" }, arg);
  ok(s.appeals.some((a) => a.id === "ap4"), "censured delegate can still appeal");
  act({ type: "day.set", day: s.day + 1 });
  ok(!censureOf(s, sid("Argentina")), "censure for the rest of the day ends the next day");
  act({ type: "day.set", day: s.day - 1 });
  act({ type: "censure.lift", id: "cs1" });
  ok(!censureOf(s, sid("Argentina")) && s.censures[0].status === "lifted", "EB lifts a censure; record is kept");

  // censure by motion: 2/3 of the others, EB can overrule
  act({ type: "censure.raise", id: "cs2", seat: sid("Japan"), reason: "Disrupts the committee", how: "motion", by: sid("Bhutan") });
  ok(s.censures[1].status === "voting" && !censureOf(s, sid("Japan")), "motion to censure waits for a vote");
  act({ type: "censure.record", id: "cs2", yes: 2, no: 1, abs: 0 });
  ok(s.censures[1].status === "passed" && s.censures[1].vote?.needed === 2, "2/3 of the others (needs 2 of 3) passes");
  act({ type: "censure.decide", id: "cs2", confirm: false });
  ok(s.censures[1].status === "overruled" && !censureOf(s, sid("Japan")), "EB overrules the committee's censure");
  act({ type: "censure.raise", id: "cs3", seat: sid("Japan"), reason: "Disrupts again", how: "motion", by: sid("Bhutan") });
  act({ type: "censure.record", id: "cs3", yes: 3, no: 0, abs: 0 });
  act({ type: "censure.decide", id: "cs3", confirm: true, until: "lift" });
  ok(censureOf(s, sid("Japan"))?.until === null, "EB upholds: censured until lifted");
  ok(floorRows(s, sid("Japan")).some((r) => r.what.startsWith("Censured")), "censure is in the delegate's record");
}

// ── Step 6: new motions ──
{
  const ind: Actor = { kind: "delegate", member: "d1", seat: sid("India") };
  const ids = ["India", "Bhutan", "Japan", "Argentina"].map(sid);
  for (const c of s.censures) if (censureOf(s, c.seat)?.id === c.id) act({ type: "censure.lift", id: c.id });
  act({ type: "att.all", v: "PV" });
  const raise = (m: Record<string, unknown>) => act({ type: "motion.raise", motion: { id: `x${Math.random().toString(36).slice(2, 8)}`, ...m } });
  const last = () => s.motions[s.motions.length - 1];

  // challenge: chair only, max 3 min, not extendable; denied → EB pushes or cancels
  expectFail({ type: "motion.raise", motion: { id: "ch0", type: "challenge", by: ids[0], topic: "Water", with: [] } }, "challenge needs who is challenged");
  act({ type: "motion.raise", motion: { id: "ch1", type: "challenge", by: ids[0], topic: "Water sharing", with: [ids[2], ids[3]], total: 600 } });
  const ch = s.motions.find((m) => m.id === "ch1")!;
  ok(ch.total === 180 && ch.with?.length === 2, "challenge capped at 3 minutes, several delegations challenged");
  act({ type: "motion.answer", id: "ch1", accept: false });
  ok(s.motions.find((m) => m.id === "ch1")?.answer === "denied", "challenged delegation denies");
  act({ type: "motion.accept", id: "ch1" });
  ok(s.floor.k === "mod" && s.floor.m.type === "challenge" && s.floor.list.cur?.seat === ids[0] && s.floor.list.queue.join() === [ids[2], ids[3]].join(), "EB pushes it: challenger then the challenged speak");
  expectFail({ type: "caucus.extend", sec: 60 }, "a challenge cannot be extended");

  // Q&A: up to n questions, one each, one follow-up
  act({ type: "motion.raise", motion: { id: "qa1", type: "qa", by: ids[0], with: [ids[2]], n: 2 } });
  act({ type: "motion.accept", id: "qa1" });
  ok(s.floor.k === "qa" && s.floor.target === ids[2] && s.floor.max === 2, "Q&A session: Japan answers up to 2 questions");
  act({ type: "qa.ask", seat: ids[1] });
  expectFail({ type: "qa.ask", seat: ids[1] }, "each delegation asks once");
  act({ type: "qa.ask", seat: ids[1], follow: true });
  expectFail({ type: "qa.ask", seat: ids[1], follow: true }, "only one follow-up");
  expectFail({ type: "qa.ask", seat: ids[2] }, "the target does not ask");
  act({ type: "qa.ask", seat: ids[0] });
  expectFail({ type: "qa.ask", seat: ids[3] }, "no more than the questions allowed");
  ok(s.log.filter((e) => e.t === "ask" && e.motion === "qa1").length === 3, "questions recorded (who asked)");
  ok(floorRows(s, ids[1]).some((r) => /Asked/.test(r.what)) && floorRows(s, ids[2]).some((r) => /Answered/.test(r.what)), "records: who asked and who answered");

  // one for one against
  expectFail({ type: "motion.raise", motion: { id: "of0", type: "ofoa", with: [ids[0], ids[0]] } }, "for and against must differ");
  act({ type: "motion.raise", motion: { id: "of1", type: "ofoa", topic: "DR 1/1", with: [ids[0], ids[1]], per: 90 } });
  act({ type: "motion.accept", id: "of1" });
  ok(s.floor.k === "mod" && s.floor.m.type === "ofoa" && s.floor.list.sec === 90 && s.floor.list.cur?.seat === ids[0] && s.floor.list.queue[0] === ids[1], "one for, one against: 90 s each");

  // presidential statement: govt + leader, max 3, yields to questions
  expectFail({ type: "motion.raise", motion: { id: "ps0", type: "pres", by: ids[0], gov: "pm" } }, "leader name needed");
  act({ type: "pres.draft", id: "pd1", gov: "pm", leader: "Narendra Modi", text: "Friends, India stands for peace and water for all." }, ind);
  ok(s.presDrafts[0]?.status === "pending", "delegate's statement waits for the EB");
  act({ type: "pres.review", id: "pd1", ok: false, remark: "Add one line on the agenda" });
  ok(s.presDrafts[0].status === "changes", "EB asks for changes");
  act({ type: "pres.draft", id: "pd2", gov: "pm", leader: "Narendra Modi", text: "Friends, India stands for peace and shared rivers." }, ind);
  act({ type: "pres.review", id: "pd2", ok: true });
  ok(s.presDrafts.length === 1 && s.presDrafts[0].status === "approved", "resubmitted and approved");
  for (let i = 1; i <= 3; i++) {
    act({ type: "motion.raise", motion: { id: `ps${i}`, type: "pres", by: ids[0], gov: "pm", leader: "Narendra Modi" } });
    act({ type: "motion.accept", id: `ps${i}` });
  }
  ok(s.floor.k === "mod" && s.floor.m.type === "pres" && s.floor.list.cur?.seat === ids[0] && s.floor.list.sec === 90, "head of state on the floor for 90 s");
  ok(s.presDrafts[0].status === "used", "approved statement is used");
  expectFail({ type: "motion.raise", motion: { id: "ps4", type: "pres", by: ids[0], gov: "pm", leader: "Narendra Modi" } }, "a 4th Presidential Statement is refused");
  act({ type: "sp.start" });
  tick(20);
  act({ type: "sp.yield", list: "floor", to: "questions", seats: [ids[1], ids[2]] });
  ok(s.log.some((e) => e.t === "yield" && e.kind === "questions" && e.seat === ids[0]), "head of state yields to questions");

  // censure as a motion → EB confirms
  act({ type: "motion.raise", motion: { id: "cn1", type: "censure", by: ids[1], with: [ids[3]], topic: "Keeps interrupting" } });
  act({ type: "motion.accept", id: "cn1" });
  const cn = s.censures[s.censures.length - 1];
  ok(cn.seat === ids[3] && cn.status === "passed" && cn.how === "motion", "censure motion passed: waits for the EB");
  act({ type: "censure.decide", id: cn.id, confirm: true, until: s.day });
  ok(!!censureOf(s, ids[3]), "EB confirms the censure");
  act({ type: "censure.lift", id: cn.id });

  // emergency debate
  act({ type: "motion.raise", motion: { id: "em1", type: "emergency", topic: "Dam burst", total: 3 * 3600 } });
  act({ type: "motion.accept", id: "em1" });
  ok(!!s.emergency && s.emergency.endedAt == null && s.floor.k === "custom", "emergency debate starts");
  expectFail({ type: "q.add", list: "gsl", seat: ids[0] }, "no speakers' list in an emergency");
  expectFail({ type: "point.raise", kind: "poi", by: ids[0], on: ids[1], source: "x" }, "only PPP in an emergency");
  act({ type: "point.raise", kind: "ppp", by: ids[0] });
  expectFail({ type: "motion.raise", motion: { id: "ps9", type: "pres", by: ids[1], gov: "president", leader: "X Y" } }, "no presidential statement in an emergency");
  expectFail({ type: "doc.submit", doc: { id: "dc0", kind: "decl", title: "Dam declaration", authors: [ids[0]], sponsors: [ids[1], ids[2], ids[3]] } }, "declaration needs an unmod first");
  act({ type: "motion.raise", motion: { id: "um1", type: "unmod", topic: "Write the declaration", total: 420 } });
  act({ type: "motion.accept", id: "um1" });
  act({ type: "caucus.end" });
  ok(s.floor.k === "custom" && s.floor.m.type === "emergency", "after the caucus, back to the emergency floor (not the GSL)");
  expectFail({ type: "doc.submit", doc: { id: "dc1", kind: "decl", title: "Dam declaration", authors: [ids[0]], sponsors: [ids[1], ids[2]] } }, "declaration needs 3 signatories");
  act({ type: "doc.submit", doc: { id: "dc2", kind: "decl", title: "Dam declaration", authors: [ids[0]], sponsors: [ids[1], ids[2], ids[3]] } }, ind);
  ok(s.docs.find((d) => d.id === "dc2")?.status === "pending", "declaration waits for EB approval");
  for (let i = 0; i < 5; i++) {
    act({ type: "motion.raise", motion: { id: `em-m${i}`, type: "mod", topic: `Relief ${i}`, total: 120, per: 90 } });
    act({ type: "motion.accept", id: `em-m${i}` });
  }
  expectFail({ type: "motion.raise", motion: { id: "em-m6", type: "mod", topic: "Relief 6", total: 120, per: 90 } }, "at most 5 moderated caucuses");
  act({ type: "emergency.end" });
  ok(s.emergency?.endedAt != null && s.floor.k === "gsl", "EB ends the emergency debate");
  act({ type: "q.add", list: "gsl", seat: ids[0] });
  ok(s.gsl.queue.includes(ids[0]) || s.gsl.cur?.seat === ids[0], "speakers' list is back");
  void last;
  void raise;
}

// ── Attendance is kept separately for each conference day ──
{
  const keep = s;
  s = newRoomState();
  act({ type: "committee.set", short: "UNHRC", full: "Human Rights", icon: "un", topic: "Privacy" });
  act({ type: "chairs.set", chairs: [{ id: "c1", name: "Aarush" }] });
  act({ type: "seats.add", seats: ["India", "Bhutan"].map((n, i) => ({ id: `a${i}`, name: n })) });
  act({ type: "session.start" });
  act({ type: "att.all", v: "P" });
  act({ type: "att.set", id: "a0", v: "PV" });
  act({ type: "day.set", day: 2 });
  ok(Object.keys(s.att).length === 0 || Object.values(s.att).every((v) => v === "A"), "Day 2 starts with its own empty roll");
  act({ type: "att.set", id: "a1", v: "PV" });
  act({ type: "day.set", day: 1 });
  ok(s.att.a0 === "PV" && s.att.a1 === "P", "Day 1 roll is exactly as left (not changed by Day 2)");
  act({ type: "att.set", id: "a1", v: "A" });
  act({ type: "day.set", day: 2 });
  ok(s.att.a1 === "PV" && s.att.a0 == null, "Day 2 roll is exactly as left (not changed by Day 1)");
  s = keep;
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
