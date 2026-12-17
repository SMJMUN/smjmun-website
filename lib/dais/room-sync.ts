import { findCountry } from "./countries";
import { uid } from "./engine";
import type { RoomState } from "./types";

export interface WantedSeat {
  name: string;
  person?: string;
  school?: string;
  observer: boolean;
}

export interface RoomSyncMember {
  firstName: string;
  lastName: string;
  institution: string | null;
  portfolio: string | null;
  category: string;
}

export const seatKey = (s: string) => (findCountry(s)?.name ?? s).trim().toLowerCase();
export const memberName = (p: Pick<RoomSyncMember, "firstName" | "lastName">) => `${p.firstName} ${p.lastName}`.trim();

/** Desired seats for a committee based on its allotted delegates (or permitted list if empty). */
export function wantedSeats(participants: RoomSyncMember[], portfolios: string[]): WantedSeat[] {
  const seen = new Set<string>();
  const out: WantedSeat[] = [];
  for (const p of participants) {
    if (!p.portfolio) continue;
    const name = findCountry(p.portfolio)?.name ?? p.portfolio;
    const k = seatKey(name);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({
      name,
      person: memberName(p).slice(0, 80) || undefined,
      school: p.institution?.slice(0, 120) || undefined,
      observer: p.category === "PRESS",
    });
  }
  // Nobody placed in the committee at all: start from its country list.
  if (!participants.length) {
    for (const n of portfolios) {
      const name = findCountry(n)?.name ?? n;
      const k = seatKey(name);
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ name, person: undefined, school: undefined, observer: false });
    }
  }
  return out;
}

/** True if a seat has any recorded presence or session activity that should not be erased. */
export function seatHasActivity(s: RoomState, seatId: string): boolean {
  const att = s.att[seatId];
  if (att === "P" || att === "PV") return true;
  if (s.everPresent.includes(seatId)) return true;
  if (
    s.log.some(
      (l) =>
        (l.t === "speech" && l.seat === seatId) ||
        (l.t === "motion" && l.by === seatId) ||
        (l.t === "doc" && l.seats.includes(seatId)) ||
        (l.t === "vote" && !!l.ballots && seatId in l.ballots)
    )
  ) {
    return true;
  }
  if (s.gsl.cur?.seat === seatId || s.gsl.queue.includes(seatId)) return true;
  if (s.floor.k === "mod" || s.floor.k === "tour") {
    if (s.floor.list.cur?.seat === seatId || s.floor.list.queue.includes(seatId)) return true;
    if (s.floor.k === "tour" && s.floor.done.includes(seatId)) return true;
  }
  if (s.floor.k === "cotw" && (s.floor.cur === seatId || (s.floor.spoke[seatId] ?? 0) > 0)) return true;
  if (s.aside?.seat === seatId) return true;
  if (s.motions.some((m) => m.by === seatId)) return true;
  if (s.docs.some((d) => d.sponsors.includes(seatId) || d.by === seatId)) return true;
  if (s.amends.some((a) => a.by === seatId)) return true;
  if (s.vote && seatId in s.vote.ballots) return true;
  if (s.awards.noms.some((n) => n.seat === seatId)) return true;
  if (s.awards.marks[seatId] && Object.keys(s.awards.marks[seatId]).length > 0) return true;
  return false;
}

/**
 * Diff a room's seats against the committee's current allotment (`want`).
 * Removes unallotted/duplicate seats when the room is still in setup or the
 * seat has no session activity; keeps active-session seats and reports them
 * in `stale`.
 */
export function planRoomSeatSync(opts: {
  state: RoomState;
  want: WantedSeat[];
  vetoPortfolios: string[];
  allowPrune: boolean;
}) {
  const { state: s, want, vetoPortfolios, allowPrune } = opts;
  const wantKeys = new Set(want.map((w) => seatKey(w.name)));
  const bySeat = new Map<string, RoomState["seats"][number]>();
  const extraSeats: RoomState["seats"][number][] = [];

  for (const seat of s.seats) {
    const k = seatKey(seat.name);
    if (!wantKeys.has(k) || bySeat.has(k)) extraSeats.push(seat);
    else bySeat.set(k, seat);
  }

  const actions: { type: string; [k: string]: unknown }[] = [];
  const removed: string[] = [];
  const stale: string[] = [];

  for (const seat of extraSeats) {
    const canRemove = allowPrune && (s.phase === "setup" || (s.phase !== "ended" && !seatHasActivity(s, seat.id)));
    if (canRemove) {
      actions.push({ type: "seat.remove", id: seat.id });
      removed.push(seat.name);
    } else if (!wantKeys.has(seatKey(seat.name))) {
      stale.push(seat.name);
    }
  }

  const add = want.filter((w) => !bySeat.has(seatKey(w.name)));
  const addedSeats = add.map((w) => ({ id: uid("s"), ...w }));
  if (addedSeats.length) actions.push({ type: "seats.add", seats: addedSeats });

  let updated = 0;
  for (const w of want) {
    const seat = bySeat.get(seatKey(w.name));
    if (!seat) continue;
    const wantPerson = w.person ?? "";
    const wantSchool = w.school ?? "";
    if ((seat.person ?? "") !== wantPerson || (seat.school ?? "") !== wantSchool) {
      actions.push({ type: "seat.person", id: seat.id, person: wantPerson, school: wantSchool });
      updated++;
    }
    if (!!seat.observer !== w.observer) {
      actions.push({ type: "seat.observer", id: seat.id, on: w.observer });
    }
  }

  if (s.phase === "setup" && vetoPortfolios.length && s.settings.voting.veto === "custom") {
    const vetoKeys = new Set(vetoPortfolios.map(seatKey));
    const finalVeto = [...bySeat.values(), ...addedSeats].filter((x) => vetoKeys.has(seatKey(x.name))).map((x) => x.id);
    const curVeto = s.settings.voting.vetoCustom;
    if (finalVeto.length !== curVeto.length || finalVeto.some((id, i) => curVeto[i] !== id)) {
      actions.push({ type: "settings.patch", section: "voting", value: { vetoCustom: finalVeto } });
    }
  }

  return {
    actions,
    added: add.map((a) => a.name),
    removed,
    updated,
    stale,
  };
}
