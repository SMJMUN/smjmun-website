import assert from "node:assert/strict";
import { newRoomState } from "../lib/dais/defaults";
import { apply } from "../lib/dais/engine";
import { planRoomSeatSync, wantedSeats } from "../lib/dais/room-sync";

let n = 0;
const ok = (c: unknown, m: string) => {
  assert.ok(c, m);
  n++;
};

const sys = { now: 1_000_000, actor: { kind: "system" as const } };
const applyAll = (s: ReturnType<typeof newRoomState>, actions: { type: string; [k: string]: unknown }[]) => {
  let cur = s;
  for (const a of actions) cur = apply(cur, a, sys);
  return cur;
};

// 1. Setup room with 50 seats (15 named + 35 extra) synced to 26 allotted delegates → shrinks to 26
{
  let s = newRoomState();
  const initialSeats = [
    ...Array.from({ length: 15 }, (_, i) => ({ id: `s${i}`, name: `Country ${i + 1}`, person: `Old ${i + 1}` })),
    ...Array.from({ length: 35 }, (_, i) => ({ id: `x${i}`, name: `Extra ${i + 1}` })),
  ];
  s = apply(s, { type: "seats.add", seats: initialSeats }, sys);
  ok(s.seats.length === 50, "starts with 50 seats");

  const participants = [
    ...Array.from({ length: 15 }, (_, i) => ({
      firstName: "Del",
      lastName: String(i + 1),
      institution: "School A",
      portfolio: `Country ${i + 1}`,
      category: "DELEGATE",
    })),
    ...Array.from({ length: 11 }, (_, i) => ({
      firstName: "New",
      lastName: String(i + 1),
      institution: "School B",
      portfolio: `NewCountry ${i + 1}`,
      category: "DELEGATE",
    })),
  ];
  const want = wantedSeats(participants, []);
  ok(want.length === 26, "26 wanted seats");

  const plan = planRoomSeatSync({ state: s, want, vetoPortfolios: [], allowPrune: true });
  ok(plan.removed.length === 35, "removes all 35 unallotted seats in setup");
  ok(plan.added.length === 11, "adds the 11 new seats");
  ok(plan.updated === 15, "updates names/schools on 15 existing seats");
  ok(plan.stale.length === 0, "no stale seats left in setup");

  const next = applyAll(s, plan.actions);
  ok(next.seats.length === 26, `final room has 26 seats (got ${next.seats.length})`);
  ok(next.seats.every((x) => x.person), "all 26 seats carry delegate names");
}

// 2. Rollcall/live room: unused stale seats removed, active seats preserved as stale
{
  let s = newRoomState();
  s = applyAll(s, [
    { type: "committee.set", short: "WHO" },
    {
      type: "seats.add",
      seats: [
        { id: "a", name: "India", person: "Aarav" },
        { id: "b", name: "Brazil", person: "Bruno" },
        { id: "c", name: "Canada", person: "Chloe" },
      ],
    },
    { type: "session.start" },
    { type: "att.set", id: "b", v: "P" },
  ]);
  const want = wantedSeats(
    [{ firstName: "Aarav", lastName: "", institution: null, portfolio: "India", category: "DELEGATE" }],
    []
  );
  const plan = planRoomSeatSync({ state: s, want, vetoPortfolios: [], allowPrune: true });
  ok(plan.removed.length === 1 && plan.removed[0] === "Canada", "removes absent/unused stale seat Canada");
  ok(plan.stale.length === 1 && plan.stale[0] === "Brazil", "keeps active seat Brazil and marks stale");
  const next = applyAll(s, plan.actions);
  ok(next.seats.length === 2, "2 seats remain (India + active Brazil)");
}

// 3. UNSC room created empty before allotment, then updated with P5 → vetoCustom synced
{
  const s = newRoomState();
  s.settings.voting.veto = "custom";
  const participants = [
    { firstName: "A", lastName: "1", institution: null, portfolio: "China", category: "DELEGATE" },
    { firstName: "B", lastName: "2", institution: null, portfolio: "France", category: "DELEGATE" },
    { firstName: "C", lastName: "3", institution: null, portfolio: "India", category: "DELEGATE" },
  ];
  const want = wantedSeats(participants, []);
  const plan = planRoomSeatSync({ state: s, want, vetoPortfolios: ["China", "France", "Russia", "United Kingdom", "United States"], allowPrune: true });
  const next = applyAll(s, plan.actions);
  ok(next.seats.length === 3, "3 seats added");
  ok(next.settings.voting.vetoCustom.length === 2, "P5 vetoCustom updated for China & France");
}

console.log(`room-sync: ${n} checks passed`);
