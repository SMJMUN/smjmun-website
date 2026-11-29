"use client";

import { useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, ChevronRight, Eye, EyeOff, GripVertical, Minus, Pause, Play, RotateCcw, Scale, ShieldAlert, Smartphone, SkipForward, Undo2, Users, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { P5, findCountry } from "@/lib/dais/countries";
import { counts, neededToPass, seatName, tally, vetoHolders, votingSeats } from "@/lib/dais/derive";
import { allowedBallots, nextBallotIdx } from "@/lib/dais/engine";
import type { Ballot, Settings } from "@/lib/dais/types";
import { Flag, Modal, Toggle } from "../ui";
import { useIsModerator, useR } from "../ctx";
import { useT } from "../../_lib/i18n";
import { BulkAttendance, RollCallList } from "./RollCallList";
import { TimeBar, TimeText } from "./timers";

// ─── Voting rule panels (shared with Settings → Voting) ─────────────

export function useVotingPatch() {
  const { dispatch } = useR();
  return (v: Partial<Settings["voting"]>) => dispatch({ type: "settings.patch", section: "voting", value: v });
}

export function ThresholdPanel() {
  const { state } = useR();
  const patch = useVotingPatch();
  const v = state.settings.voting;
  const voters = votingSeats(state).length;
  const need = neededToPass(state, voters);
  const opts = [
    ["simple", "Simple", "More for than against", "1/2+1"],
    ["two3", "2/3", "Two thirds of counted votes", "2/3"],
    ["consensus", "Consensus", "No votes against", "all"],
  ] as const;
  return (
    <div className="space-y-2">
      <div className="flex items-baseline gap-2"><span className="text-[11px] text-[var(--d-muted)]">To pass</span><span className="text-3xl font-black tnum">{need}</span><span className="text-xs text-[var(--d-muted)]">of {voters}</span></div>
      {opts.map(([k, title, sub, dots]) => (
        <button key={k} onClick={() => patch({ threshold: k })} className={cn("flex w-full items-center gap-3 rounded-xl border p-2.5 text-left", v.threshold === k ? "border-[var(--d-ink)] bg-[var(--d-ink)] text-white" : "border-[var(--d-line)] bg-[var(--d-paper)]")}>
          <span className="w-10 text-center text-xs font-black">{dots}</span>
          <span><span className="block text-sm font-bold">{title}</span><span className={cn("text-[10px]", v.threshold === k ? "text-white/60" : "text-[var(--d-muted)]")}>{sub}</span></span>
        </button>
      ))}
      <p className="rounded-lg bg-[var(--d-bg-2)] p-2 text-[10px] text-[var(--d-muted)]">{need} of {voters} in favour, if every present delegation votes.</p>
      <div className="d-label !mt-4">Quorum</div>
      <div className="grid grid-cols-2 gap-1.5">
        {([[0, "None"], [0.25, "1/4"], [0.34, "1/3"], [0.5, "1/2"]] as const).map(([q, l]) => (
          <button key={l} onClick={() => patch({ quorum: q })} className={cn("rounded-lg py-1.5 text-xs font-bold", v.quorum === q ? "bg-[var(--d-ink)] text-white" : "bg-[var(--d-paper)] ring-1 ring-[var(--d-line)]")}>{l}</button>
        ))}
      </div>
      <p className="text-[10px] text-[var(--d-muted)]">{v.quorum ? `At least ${Math.ceil(state.seats.filter((x) => !x.observer).length * v.quorum)} voting delegations must be present.` : "No quorum rule."}</p>
    </div>
  );
}

export function AbstainPanel() {
  const { state } = useR();
  const patch = useVotingPatch();
  const v = state.settings.voting;
  return (
    <div className="space-y-3 text-sm">
      <Row label="Allow abstentions"><Toggle on={v.abstain} onChange={(x) => patch({ abstain: x })} /></Row>
      <Row label="Count abstentions in the total"><Toggle on={v.countAbstain} onChange={(x) => patch({ countAbstain: x })} /></Row>
      <p className="rounded-lg bg-[var(--d-bg-2)] p-2 text-[10px] text-[var(--d-muted)]">
        {v.countAbstain ? "On: abstentions join the denominator, so they make a resolution harder to pass." : "Off: the threshold is measured against For + Against only. Abstentions are not counted."}
      </p>
      <div className="d-label !mt-4">Ballot choices</div>
      <Row label="Votes with rights"><Toggle on={v.withRights} onChange={(x) => patch({ withRights: x })} /></Row>
      <Row label="Pass"><Toggle on={v.pass} onChange={(x) => patch({ pass: x })} /></Row>
      <p className="rounded-lg bg-[var(--d-bg-2)] p-2 text-[10px] text-[var(--d-muted)]">A delegation that passes is asked again at the end and must then vote For or Against. Present-and-voting delegations can never abstain.</p>
    </div>
  );
}

export function VetoPanel() {
  const { state } = useR();
  const patch = useVotingPatch();
  const v = state.settings.voting;
  const p5 = P5.map((n) => ({ n, seat: state.seats.find((x) => x.iso === findCountry(n)?.iso) }));
  const holders = vetoHolders(state);
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-1.5">
        {([["off", "Off"], ["p5", "P5"], ["unanimous", "Unanimous"], ["custom", "Custom"]] as const).map(([k, l]) => (
          <button key={k} onClick={() => patch({ veto: k })} className={cn("rounded-lg py-1.5 text-xs font-bold", v.veto === k ? "bg-[var(--d-ink)] text-white" : "bg-[var(--d-paper)] ring-1 ring-[var(--d-line)]")}>{l}</button>
        ))}
      </div>
      {v.veto === "p5" && (
        <ul className="space-y-1">
          {p5.map(({ n, seat }) => (
            <li key={n} className={cn("flex items-center gap-2 rounded-lg bg-[var(--d-paper)] px-2 py-1.5 text-xs ring-1 ring-[var(--d-line)]", !seat && "opacity-60")}>
              <Flag iso={findCountry(n)?.iso} name={n} size={20} />
              <span className="flex-1 font-semibold">{n}</span>
              {!seat && <span className="text-[9px] text-[var(--d-maroon)]">Not in this committee</span>}
            </li>
          ))}
          <p className="text-[10px] text-[var(--d-muted)]">The P5 list is fixed. Choose Custom to pick your own.</p>
        </ul>
      )}
      {v.veto === "unanimous" && <p className="text-[10px] text-[var(--d-muted)]">Every delegation holds a veto: one vote against fails the resolution.</p>}
      {v.veto === "custom" && (
        <ul className="d-scroll max-h-[240px] space-y-1 overflow-y-auto">
          {[...state.seats].sort((a, b) => a.name.localeCompare(b.name)).map((x) => (
            <li key={x.id}>
              <button
                onClick={() => patch({ vetoCustom: holders.has(x.id) ? v.vetoCustom.filter((y) => y !== x.id) : [...v.vetoCustom, x.id] })}
                className={cn("flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs", holders.has(x.id) ? "bg-[var(--d-maroon-soft)] ring-1 ring-[var(--d-maroon)]/40" : "bg-[var(--d-paper)] ring-1 ring-[var(--d-line)]")}
              >
                <Flag iso={x.iso} name={x.name} size={18} />
                <span className="flex-1 font-semibold">{x.name}</span>
                {holders.has(x.id) && <ShieldAlert size={12} className="text-[var(--d-maroon)]" />}
              </button>
            </li>
          ))}
        </ul>
      )}
      {v.veto !== "off" && <p className="text-[10px] text-[var(--d-muted)]">One vote against from a veto holder fails the resolution, whatever the count.</p>}
    </div>
  );
}

export function DevicesPanel() {
  const { state, dispatch } = useR();
  const v = state.vote;
  const on = v ? v.devices : state.settings.voting.devices;
  const joined = new Set(Object.values(state.members).filter((m) => m.kind === "delegate" && m.status === "in").map((m) => m.seat));
  const voters = votingSeats(state);
  const missing = voters.filter((x) => !joined.has(x.id));
  return (
    <div className="space-y-2 text-sm">
      <Row label="Vote on devices">
        <Toggle
          on={on}
          onChange={(x) => {
            dispatch({ type: "settings.patch", section: "voting", value: { devices: x } });
            if (v?.phase === "setup") dispatch({ type: "vote.devices", on: x });
          }}
        />
      </Row>
      <p className="rounded-lg bg-[var(--d-bg-2)] p-2 text-[10px] text-[var(--d-muted)]">Each delegation votes on its own phone or laptop. You see how many have voted, not how, until everyone has voted or you reveal the vote.</p>
      {on && (
        <div className="rounded-lg border border-[var(--d-line)] bg-[var(--d-paper)] p-2 text-[11px]">
          <b>{voters.length - missing.length}</b> of {voters.length} voting delegations have joined.
          {missing.length > 0 && <p className="mt-1 text-[var(--d-maroon)]">Voting can start once everyone has joined: {missing.slice(0, 6).map((x) => x.name).join(", ")}{missing.length > 6 ? "…" : ""}</p>}
        </div>
      )}
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="flex items-center justify-between gap-3"><span className="text-[13px] font-medium">{label}</span>{children}</div>;
}

// ─── Vote view ────────────────────────────────────────────────────

export function VoteView() {
  const { state } = useR();
  const v = state.vote!;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <Crumbs />
      <div className="min-h-0 flex-1">
        {v.phase === "setup" && <VoteSetup />}
        {v.phase === "ballot" && (v.devices ? <DeviceBallot /> : <Ballots />)}
        {v.phase === "rights" && <Rights />}
        {v.phase === "result" && <Result />}
      </div>
    </div>
  );
}

function Crumbs() {
  const { state, dispatch } = useR();
  const mod = useIsModerator();
  const v = state.vote!;
  const t = tally(v);
  const unique = new Set(v.seq).size;
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-[var(--d-line)] px-4 py-2 text-[11px]">
      {mod && <button onClick={() => dispatch({ type: "vote.close" })} className="inline-flex items-center gap-1 font-semibold text-[var(--d-muted)] hover:text-[var(--d-ink)]"><ArrowLeft size={12} /> Session</button>}
      <ChevronRight size={11} className="text-[var(--d-muted)]" />
      <span className="font-bold">{v.title}</span>
      <span className="ml-auto flex items-center gap-2">
        <span className="text-[9px] font-bold uppercase tracking-wider text-[var(--d-muted)]">{v.phase === "rights" ? "Rights speakers" : v.phase === "result" ? "Result" : "Voting"}</span>
        {v.phase !== "setup" && (
          <>
            <span className="h-1.5 w-24 overflow-hidden rounded-full bg-[var(--d-line)]"><span className="block h-full bg-[var(--d-gold)]" style={{ width: `${unique ? (Math.min(t.cast - t.pass, unique) / unique) * 100 : 0}%` }} /></span>
            <span className="font-bold tnum">{Math.max(0, t.cast - t.pass)}/{unique}</span>
          </>
        )}
      </span>
    </div>
  );
}

function VoteSetup() {
  const { state, dispatch } = useR();
  const mod = useIsModerator();
  const [panel, setPanel] = useState<"threshold" | "abstain" | "veto" | "devices" | null>(null);
  const c = counts(state);
  const v = state.vote!;
  const drs = state.docs.filter((d) => d.kind === "dr" && d.status !== "pending");
  const tabs = [
    ["threshold", Scale, "Pass threshold"],
    ["abstain", Minus, "Abstain"],
    ["veto", ShieldAlert, "Veto"],
    ["devices", Smartphone, "Voting"],
  ] as const;
  return (
    <div className="flex h-full min-h-0 justify-center gap-3 p-4">
      <div className="hidden flex-col gap-2 pt-12 sm:flex">
        {[["Present", c.present], ["2/3", c.twoThirds], ["½+1", c.simple]].map(([l, n]) => (
          <div key={l as string} className="flex flex-col items-center rounded-xl bg-[var(--d-side)] px-2 py-1.5 text-white">
            <span className="text-[8px] font-bold uppercase text-[var(--d-side-muted)]">{l}</span>
            <span className="text-lg font-black text-[var(--d-gold)] tnum">{n}</span>
          </div>
        ))}
      </div>
      <div className="d-side flex w-full max-w-[520px] min-h-0 flex-col overflow-hidden rounded-[1.4rem] shadow-2xl">
        <div className="border-b border-[var(--d-side-line)] p-4">
          <div className="flex items-center justify-between">
            <span className="text-sm font-extrabold">Roll Call</span>
            <span className="text-[11px] text-[var(--d-side-muted)]">{c.present}/{c.total} Present</span>
          </div>
          {v.amend && (
            <div className="mt-2 rounded-lg bg-white/10 px-2 py-1.5 text-xs text-white ring-1 ring-white/10">
              <b>{v.title}</b>
              <div className="text-[10px] text-[var(--d-side-muted)]">Amendment vote · simple majority · Yes / No{state.settings.voting.abstain ? " / Abstain" : ""} · no veto</div>
            </div>
          )}
          {mod && !v.amend && drs.length > 0 && (
            <select
              value={v.doc ?? ""}
              onChange={(e) => dispatch({ type: "vote.retarget", doc: e.target.value || null, title: "Substantive vote" })}
              className="mt-2 w-full rounded-lg bg-white/10 px-2 py-1.5 text-xs text-white ring-1 ring-white/10 focus:outline-none"
              aria-label="What are we voting on"
            >
              {drs.map((d) => <option key={d.id} value={d.id} className="text-black">{d.code} · {d.title}</option>)}
              <option value="" className="text-black">Other substantive vote</option>
            </select>
          )}
          {mod && <div className="mt-3"><BulkAttendance size="sm" /></div>}
        </div>
        <div className="d-scroll min-h-0 flex-1 overflow-y-auto p-2"><RollCallList compact /></div>
        {mod && (
          <div className="border-t border-[var(--d-side-line)] p-3">
            <button onClick={() => dispatch({ type: "vote.start" })} className="w-full rounded-xl bg-[#f4ebe0] py-3 text-xs font-extrabold uppercase tracking-[0.14em] text-[var(--d-ink)] hover:bg-white">Start voting</button>
          </div>
        )}
      </div>
      {mod && (
        <div className="flex gap-2">
          {panel && (
            <div className="d-pop d-card d-scroll w-[270px] overflow-y-auto p-4">
              <div className="mb-3 flex items-center justify-between">
                <div><div className="text-sm font-extrabold">{tabs.find((x) => x[0] === panel)![2]}</div><div className="text-[10px] text-[var(--d-muted)]">Changes apply instantly. No save required.</div></div>
                <button aria-label="Close panel" onClick={() => setPanel(null)}><X size={14} /></button>
              </div>
              {panel === "threshold" && <ThresholdPanel />}
              {panel === "abstain" && <AbstainPanel />}
              {panel === "veto" && <VetoPanel />}
              {panel === "devices" && <DevicesPanel />}
            </div>
          )}
          <div className="flex flex-col gap-1.5">
            {tabs.map(([k, Icon, label]) => (
              <button key={k} onClick={() => setPanel(panel === k ? null : k)} title={label} className={cn("flex w-14 flex-col items-center gap-1 rounded-xl px-1 py-2 text-[8px] font-bold leading-tight", panel === k ? "bg-[var(--d-gold)] text-white" : "bg-[var(--d-side)] text-[var(--d-side-muted)] hover:text-white")}>
                <Icon size={15} />
                {label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

const BTN: Record<Ballot, { label: string; sub?: string; cls: string }> = {
  Y: { label: "In favour", cls: "bg-[var(--d-gold)] text-white hover:bg-[var(--d-gold-2)]" },
  YR: { label: "In favour", sub: "with rights", cls: "bg-[var(--d-gold-2)] text-white hover:brightness-110" },
  A: { label: "Abstain", cls: "bg-[var(--d-paper)] text-[var(--d-ink)] ring-1 ring-[var(--d-line)] hover:ring-[var(--d-gold)]" },
  P: { label: "Pass", cls: "bg-[var(--d-paper)] text-[var(--d-ink)] ring-1 ring-[var(--d-line)] hover:ring-[var(--d-gold)]" },
  NR: { label: "Against", sub: "with rights", cls: "bg-[var(--d-maroon-dark)] text-white hover:brightness-125" },
  N: { label: "Against", cls: "bg-[var(--d-maroon)] text-white hover:bg-[var(--d-maroon-2)]" },
};

export function BallotButtons({ seat, idx, onCast, size = "lg" }: { seat: string; idx: number; onCast: (b: Ballot) => void; size?: "lg" | "sm" }) {
  const { state } = useR();
  const v = state.vote!;
  const allowed = new Set(allowedBallots(state, v, seat, idx));
  const cfg = state.settings.voting;
  const pv = state.att[seat] === "PV";
  const order: Ballot[] = ["Y", "YR", "A", "P", "NR", "N"];
  const current = v.ballots[seat];
  return (
    <div className={cn("grid gap-2", size === "lg" ? "grid-cols-3 sm:grid-cols-6" : "grid-cols-2")}>
      {order.map((b) => {
        if ((b === "YR" || b === "NR") && !cfg.withRights) return null;
        if (b === "P" && !cfg.pass) return null;
        // amendments: a plain Yes / No (/ Abstain) vote
        if (v.amend && (b === "P" || b === "YR" || b === "NR")) return null;
        if (b === "A" && !cfg.abstain) return null;
        const disabled = !allowed.has(b);
        const label = b === "A" && pv ? "P+V cannot abstain" : BTN[b].label;
        return (
          <button
            key={b}
            disabled={disabled}
            onClick={() => onCast(b)}
            className={cn(
              "flex flex-col items-center justify-center rounded-xl px-2 font-extrabold shadow-sm transition disabled:opacity-35",
              size === "lg" ? "min-h-[58px] text-[13px]" : "min-h-[52px] text-sm",
              BTN[b].cls,
              current === b && "ring-4 ring-[var(--d-gold)]/50"
            )}
          >
            <span className="flex items-center gap-1">{b === "Y" || b === "YR" ? <Check size={13} /> : b === "N" || b === "NR" ? <X size={13} /> : b === "P" ? <SkipForward size={12} /> : <Minus size={12} />}{label}</span>
            {BTN[b].sub && <span className="text-[9px] font-semibold opacity-80">{BTN[b].sub}</span>}
          </button>
        );
      })}
    </div>
  );
}

function TallyBar({ hidden, onToggle }: { hidden: boolean; onToggle: () => void }) {
  const { state } = useR();
  const t = tally(state.vote!);
  const total = Math.max(1, t.yes + t.no + t.abs);
  return (
    <div className="mx-auto mt-4 w-full max-w-[520px]">
      {!hidden && (
        <>
          <div className="flex h-2 overflow-hidden rounded-full bg-[var(--d-line)]">
            <div className="bg-[var(--d-maroon)]" style={{ width: `${(t.no / total) * 100}%` }} />
            <div className="bg-[var(--d-line-2)]" style={{ width: `${(t.abs / total) * 100}%` }} />
            <div className="ml-auto bg-[var(--d-gold)]" style={{ width: `${(t.yes / total) * 100}%` }} />
          </div>
          <div className="mt-1 flex justify-between text-[11px] font-bold">
            <span className="text-[var(--d-maroon)]">{t.no} against</span>
            <span className="text-[var(--d-muted)]">{t.cast - t.pass} voted{t.abs ? ` · ${t.abs} abstain` : ""}</span>
            <span className="text-[var(--d-gold-2)]">{t.yes} for</span>
          </div>
        </>
      )}
      <button onClick={onToggle} className="mx-auto mt-1 flex items-center gap-1 text-[10px] font-semibold text-[var(--d-muted)]">{hidden ? <Eye size={11} /> : <EyeOff size={11} />}{hidden ? "Show tally" : "Hide tally"}</button>
    </div>
  );
}

function Ballots() {
  const { state, dispatch } = useR();
  const mod = useIsModerator();
  const v = state.vote!;
  const [hideTally, setHideTally] = useState(false);
  const [vetoAsk, setVetoAsk] = useState<{ seat: string; b: Ballot; idx: number } | null>(null);
  const holders = useMemo(() => vetoHolders(state), [state]);
  const seats = useMemo(() => new Map(state.seats.map((x) => [x.id, x])), [state.seats]);
  const done = nextBallotIdx(v) >= v.seq.length;
  const idx = Math.min(v.idx, v.seq.length - 1);
  const seatId = v.seq[idx];
  const seat = seats.get(seatId);
  const isSecond = idx > v.seq.indexOf(seatId);
  const cast = (b: Ballot) => {
    if ((b === "N" || b === "NR") && holders.has(seatId) && !v.vetoes.includes(seatId)) {
      setVetoAsk({ seat: seatId, b, idx });
      return;
    }
    dispatch({ type: "vote.cast", seat: seatId, b, idx });
  };
  const window = [-3, -2, -1, 0, 1, 2, 3];
  return (
    <div className="flex h-full flex-col items-center justify-center px-4 py-4">
      <div className="mb-1 flex items-center gap-2 text-xs font-bold text-[var(--d-muted)]">
        {Math.min(idx + 1, v.seq.length)} / {new Set(v.seq).size}
        {v.second.length > 0 && <span className="rounded-full bg-[var(--d-gold-soft)] px-2 py-0.5 text-[10px] text-[var(--d-gold-2)]">{v.second.length} to vote again at the end</span>}
      </div>
      <div className="flex items-center justify-center gap-3 py-3">
        {window.map((o) => {
          const i = idx + o;
          if (i < 0 || i >= v.seq.length) return <span key={o} className="w-[56px]" />;
          const id = v.seq[i];
          const x = seats.get(id);
          const b = v.ballots[id];
          const center = o === 0;
          const size = center ? 150 : Math.abs(o) === 1 ? 70 : Math.abs(o) === 2 ? 54 : 40;
          return (
            <button key={o} disabled={!mod || center} onClick={() => dispatch({ type: "vote.goto", idx: i })} title={center ? undefined : `Redo ${x?.name}'s vote`} className={cn("relative flex flex-col items-center transition", !center && "opacity-80 hover:opacity-100", Math.abs(o) === 3 && "hidden sm:flex")}>
              <Flag iso={x?.iso} name={x?.name ?? ""} size={size} className={cn(center && "ring-4 ring-[var(--d-gold)] ring-offset-4 ring-offset-[var(--d-bg)]")} />
              {!center && b && b !== "P" && <span className={cn("absolute -bottom-1 right-0 flex h-5 w-5 items-center justify-center rounded-full text-white ring-2 ring-[var(--d-bg)]", b === "Y" || b === "YR" ? "bg-[var(--d-gold)]" : b === "A" ? "bg-[var(--d-muted)]" : "bg-[var(--d-maroon)]")}>{b === "Y" || b === "YR" ? <Check size={11} /> : b === "A" ? <Minus size={11} /> : <X size={11} />}</span>}
              {!center && b === "P" && <span className="absolute -bottom-1 right-0 rounded-full bg-[var(--d-ink)] px-1 text-[8px] font-bold text-white">DI</span>}
              {!center && Math.abs(o) <= 2 && <span className="mt-1 max-w-[70px] truncate text-[9px] text-[var(--d-muted)]">{x?.name}</span>}
            </button>
          );
        })}
      </div>
      <div className="mt-2 text-center">
        <div className="text-3xl font-extrabold tracking-tight">{done ? "All delegations have voted" : seat?.name}</div>
        {!done && isSecond && <div className="text-xs font-semibold text-[var(--d-gold-2)]">Second round — must vote For or Against</div>}
        {!done && v.ballots[seatId] && !isSecond && <div className="mt-1 inline-block rounded-full bg-[var(--d-bg-2)] px-2 py-0.5 text-[10px] font-semibold">Recorded: {v.ballots[seatId]}</div>}
        {holders.has(seatId) && !done && <div className="mt-1 inline-flex items-center gap-1 rounded-full bg-[var(--d-maroon-soft)] px-2 py-0.5 text-[10px] font-bold text-[var(--d-maroon)]"><ShieldAlert size={10} /> Holds a veto</div>}
      </div>
      {mod && !done && <div className="mt-5 w-full max-w-[760px]"><BallotButtons seat={seatId} idx={idx} onCast={cast} /></div>}
      {mod && (
        <div className="mt-3 flex w-full max-w-[760px] items-center gap-2">
          <button onClick={() => dispatch({ type: "vote.goto", idx: Math.max(0, idx - 1) })} disabled={idx === 0} className="d-btn d-btn-ghost d-btn-sm"><Undo2 size={12} /> Back</button>
          <span className="flex-1" />
          {done && <button onClick={() => dispatch({ type: "vote.finish" })} className="d-btn d-btn-maroon d-btn-lg">Keep and continue <ArrowRight size={14} /></button>}
        </div>
      )}
      <TallyBar hidden={hideTally} onToggle={() => setHideTally(!hideTally)} />
      <Modal open={!!vetoAsk} onClose={() => setVetoAsk(null)} className="max-w-sm">
        {vetoAsk && (
          <div className="p-6 text-center">
            <span className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-[var(--d-ink)] text-white"><ShieldAlert size={18} /></span>
            <h3 className="mt-3 text-lg font-extrabold">This is a veto. Record it?</h3>
            <p className="mt-1 text-sm text-[var(--d-muted)]">{seatName(state, vetoAsk.seat)} holds a veto. An Against vote from this delegation fails this resolution, whatever the count.</p>
            <div className="mt-5 grid grid-cols-2 gap-2">
              <button onClick={() => setVetoAsk(null)} className="d-btn d-btn-ghost">Cancel</button>
              <button onClick={() => { dispatch({ type: "vote.cast", seat: vetoAsk.seat, b: vetoAsk.b, idx: vetoAsk.idx }); setVetoAsk(null); }} className="d-btn d-btn-maroon"><ShieldAlert size={13} /> Record the veto</button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

function DeviceBallot() {
  const { state, dispatch } = useR();
  const mod = useIsModerator();
  const v = state.vote!;
  const unique = [...new Set(v.seq)];
  const voted = unique.filter((x) => v.ballots[x] && v.ballots[x] !== "P");
  const waiting = unique.filter((x) => !v.ballots[x] || (v.ballots[x] === "P" && v.second.includes(x)));
  const done = nextBallotIdx(v) >= v.seq.length;
  return (
    <div className="flex h-full flex-col items-center justify-center p-6 text-center">
      <Smartphone size={34} className="text-[var(--d-gold-2)]" />
      <h2 className="mt-2 text-3xl font-extrabold tracking-tight">Voting on devices</h2>
      <p className="mt-1 text-sm text-[var(--d-muted)]">Delegations are voting on their phones.</p>
      <div className="mt-4 text-6xl font-black tnum">{voted.length}<span className="text-2xl text-[var(--d-muted)]">/{unique.length}</span></div>
      <div className="mt-4 flex max-w-xl flex-wrap justify-center gap-1.5">
        {waiting.map((id) => {
          const x = state.seats.find((s) => s.id === id);
          return <Flag key={id} iso={x?.iso} name={x?.name ?? ""} size={30} className="opacity-60" />;
        })}
      </div>
      {mod && (
        <div className="mt-6 flex gap-2">
          {!v.revealed && <button onClick={() => dispatch({ type: "vote.reveal" })} className="d-btn d-btn-ghost"><Eye size={13} /> Reveal the vote</button>}
          {done && <button onClick={() => dispatch({ type: "vote.finish" })} className="d-btn d-btn-maroon d-btn-lg">Continue <ArrowRight size={14} /></button>}
        </div>
      )}
      {v.revealed && <TallyBar hidden={false} onToggle={() => {}} />}
    </div>
  );
}

function Rights() {
  const { state, dispatch } = useR();
  const mod = useIsModerator();
  const v = state.vote!;
  const r = v.rights;
  const seatId = r.list[r.idx];
  const seat = state.seats.find((x) => x.id === seatId);
  const run = r.timer.at != null;
  const drag = useRef<number | null>(null);
  const last = r.idx >= r.list.length - 1;
  return (
    <div className="grid h-full min-h-0 gap-4 p-4 lg:grid-cols-[1fr_300px]">
      <div className="flex flex-col items-center justify-center text-center">
        <div className="text-xs font-bold text-[var(--d-muted)]">Rights speaker {r.idx + 1} of {r.list.length}</div>
        <Flag iso={seat?.iso} name={seat?.name ?? ""} size={150} className={cn("mt-3 ring-4 ring-[var(--d-gold)] ring-offset-4 ring-offset-[var(--d-bg)]", run && "d-live-ring")} />
        <div className="mt-4 text-3xl font-extrabold">{seat?.name}</div>
        <div className="text-xs text-[var(--d-muted)]">{v.ballots[seatId] === "YR" ? "In favour, with rights" : "Against, with rights"}</div>
        <TimeText t={r.timer} className="mt-2 text-7xl" onClick={mod ? () => dispatch({ type: "vote.rights", op: "toggle" }) : undefined} />
        <TimeBar t={r.timer} className="mt-2 w-[min(360px,80%)]" />
        {mod && (
          <>
            <div className="mt-4 flex items-center gap-2">
              <button onClick={() => dispatch({ type: "vote.rights", op: "back" })} disabled={r.idx === 0} className="d-btn d-btn-ghost d-btn-sm"><Undo2 size={12} /> Back</button>
              <button aria-label="Reset" onClick={() => dispatch({ type: "vote.rights", op: "reset" })} className="d-btn d-btn-ghost d-btn-sm !px-2"><RotateCcw size={12} /></button>
              <button onClick={() => dispatch({ type: "vote.rights", op: "toggle" })} className="d-btn d-btn-maroon">{run ? <Pause size={13} /> : <Play size={13} />}{run ? "Pause" : "Start"}</button>
              {last ? (
                <button onClick={() => dispatch({ type: "vote.rights", op: "result" })} className="d-btn d-btn-gold">See the result <ArrowRight size={13} /></button>
              ) : (
                <button onClick={() => dispatch({ type: "vote.rights", op: "next" })} className="d-btn d-btn-ink">Next rights speaker <SkipForward size={13} /></button>
              )}
            </div>
            <div className="mt-3 flex items-center gap-1 text-[10px]">
              <span className="mr-1 font-bold uppercase tracking-wider text-[var(--d-muted)]">Speaking time</span>
              {[30, 45, 60, 90, 120].map((s) => (
                <button key={s} onClick={() => dispatch({ type: "vote.rights", op: "time", sec: s })} className={cn("rounded-full px-2 py-0.5 font-bold", r.sec === s ? "bg-[var(--d-ink)] text-white" : "bg-[var(--d-paper)] ring-1 ring-[var(--d-line)]")}>{s}s</button>
              ))}
            </div>
          </>
        )}
      </div>
      <div className="d-card h-fit p-2">
        <ul className="space-y-1">
          {r.list.map((id, i) => {
            const x = state.seats.find((s) => s.id === id);
            return (
              <li
                key={id}
                draggable={mod}
                onDragStart={() => (drag.current = i)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => { if (drag.current != null && drag.current !== i) dispatch({ type: "vote.rights", op: "move", from: drag.current, to: i }); drag.current = null; }}
                className={cn("flex items-center gap-2 rounded-xl px-2 py-2 text-sm", i === r.idx ? "bg-[var(--d-ink)] text-white" : i < r.idx ? "opacity-50" : "")}
              >
                <span className="w-4 text-center text-[10px] font-bold">{i + 1}</span>
                <Flag iso={x?.iso} name={x?.name ?? ""} size={22} />
                <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{x?.name}</span><span className="text-[9px] opacity-70">{i === r.idx ? "Up now" : v.ballots[id] === "YR" ? "For, with rights" : "Against, with rights"}</span></span>
                <span className="text-[10px] tnum opacity-70">{Math.floor(r.sec / 60)}:{String(r.sec % 60).padStart(2, "0")}</span>
                {mod && <GripVertical size={12} className="opacity-40" />}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

function Result() {
  const { state, dispatch } = useR();
  const mod = useIsModerator();
  const t = useT();
  const v = state.vote!;
  const r = v.result!;
  const nextDr = v.amend ? undefined : state.docs.find((d) => d.kind === "dr" && d.status === "introduced" && d.id !== v.doc);
  const look = {
    passed: ["bg-[linear-gradient(135deg,#bb8b57,#8c6233)]", t("passed")],
    failed: ["bg-[linear-gradient(135deg,#3a3338,#18171c)]", t("failed")],
    vetoed: ["bg-[linear-gradient(135deg,#83090e,#3d0407)]", t("vetoed")],
    noquorum: ["bg-[linear-gradient(135deg,#5a5258,#2b2930)]", "No quorum"],
  }[r.outcome];
  const total = Math.max(1, r.yes + r.no);
  return (
    <div className="flex h-full flex-col items-center justify-center p-6">
      <div className="text-xs font-semibold text-[var(--d-muted)]">Result for {v.title.split(" · ")[0]}</div>
      <div className={cn("d-pop mt-3 w-full max-w-[460px] rounded-[1.6rem] p-7 text-center text-white shadow-2xl", look[0])}>
        <div className="flex items-center justify-center gap-2 text-3xl font-extrabold">{r.outcome === "vetoed" ? <ShieldAlert size={26} /> : r.outcome === "passed" ? <Check size={26} /> : <X size={26} />}{look[1]}</div>
        <div className="mt-1 text-sm opacity-75">{v.title.split(" · ").slice(1).join(" · ") || v.title}</div>
        <div className="mt-6 grid grid-cols-4 gap-2">
          {[[r.yes, "For"], [r.no, "Against"], [r.abs, "Abstain"], [r.rights, "With rights"]].map(([n, l]) => (
            <div key={l as string}><div className="text-3xl font-black tnum">{n}</div><div className="text-[10px] uppercase tracking-wider opacity-70">{l}</div></div>
          ))}
        </div>
        {r.veto && <div className="mt-4 inline-flex items-center gap-1 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold"><ShieldAlert size={12} /> {state.settings.voting.veto === "p5" ? "P5 veto exercised" : "Veto exercised"} · {v.vetoes.map((x) => seatName(state, x)).join(", ")}</div>}
        {r.outcome === "noquorum" && <div className="mt-4 text-xs opacity-80">Quorum was not met, so the vote does not stand.</div>}
        <div className="mt-2 text-[10px] opacity-60">Needed {r.needed} in favour</div>
      </div>
      <div className="mt-4 w-full max-w-[460px]">
        <div className="flex h-2 overflow-hidden rounded-full bg-[var(--d-line)]">
          <div className="bg-[var(--d-maroon)]" style={{ width: `${(r.no / total) * 100}%` }} />
          <div className="ml-auto bg-[var(--d-gold)]" style={{ width: `${(r.yes / total) * 100}%` }} />
        </div>
        <div className="mt-1 flex justify-between text-[11px] font-bold"><span className="text-[var(--d-maroon)]">{r.no} against</span><span className="text-[var(--d-muted)]">{r.yes + r.no + r.abs} voted</span><span className="text-[var(--d-gold-2)]">{r.yes} for</span></div>
      </div>
      {mod && (
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button onClick={() => dispatch({ type: "vote.ballot" })} className="d-btn d-btn-ghost"><Undo2 size={13} /> Back to the ballot</button>
          <button onClick={() => dispatch({ type: "vote.again" })} className="d-btn d-btn-ghost"><RotateCcw size={13} /> Vote again</button>
          {nextDr ? (
            <button onClick={() => dispatch({ type: "vote.close", next: true })} className="d-btn d-btn-ink">Next {state.settings.docs.dr.one.toLowerCase()} <ArrowRight size={13} /></button>
          ) : (
            <button onClick={() => dispatch({ type: "vote.close" })} className="d-btn d-btn-maroon"><Users size={13} /> Back to session</button>
          )}
        </div>
      )}
    </div>
  );
}
