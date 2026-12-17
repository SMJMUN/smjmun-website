/**
 * SMJ Chamber — founder review round 2 (Dec 2026) engine checks.
 * Run: npx tsx scripts/chamber-review2-test.ts
 */
import { apply, EngineError, type Action } from "../lib/dais/engine";
import { newRoomState } from "../lib/dais/defaults";
import { remaining } from "../lib/dais/derive";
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

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
