"use client";

// Appeals, Plea to Follow Up, Impeachment and Censure (SMJMUN rules, founder review 2).
// - Appeals need no vote; 2 per delegate per day (appeals + pleas together).
// - The EB is asked "what action did you take?" for every appeal.
// - Impeachment: 2/3 of the committee, then the Secretariat General decides.
// - Censure: by the EB (reason required) or by a motion passed by 2/3, which the EB can overrule.

import { useState } from "react";
import { Ban, Scale, ShieldAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import { appealsLeft, censureOf, MAX_APPEALS_PER_DAY, presentSeats, seatName } from "@/lib/dais/derive";
import type { Appeal, Censure, Impeachment, RoomState } from "@/lib/dais/types";
import { Flag, Modal } from "../ui";
import { useR } from "../ctx";
import { toast } from "../../_lib/store";
import { SeatPick } from "./Points";

export function untilText(c: Pick<Censure, "until">) {
  return c.until == null ? "until the Executive Board lifts it" : `until the end of Day ${c.until}`;
}

const time = (at: number) => new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/** Appeals still waiting for the EB's answer, plus votes and decisions the EB owes. */
export function disciplineBadge(s: RoomState) {
  return (s.appeals ?? []).filter((a) => !a.response).length + (s.impeach ?? []).filter((x) => x.status === "raised").length + (s.censures ?? []).filter((c) => c.status === "voting" || c.status === "passed").length;
}

function chairName(s: RoomState, id: string | null) {
  if (!id) return "the Executive Board";
  if (id === "org") return "the Secretariat General";
  return s.chairs.find((c) => c.id === id)?.name ?? "the Executive Board";
}

// ─── Chair console: Appeals & Censure ─────────────────────────────

type Pane = "appeals" | "impeach" | "censure";

export function DisciplineModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { state } = useR();
  const [pane, setPane] = useState<Pane>("appeals");
  const n = {
    appeals: state.appeals.filter((a) => !a.response).length,
    impeach: state.impeach.filter((x) => x.status === "raised").length,
    censure: state.censures.filter((c) => c.status === "voting" || c.status === "passed").length,
  };
  return (
    <Modal open={open} onClose={onClose} wide title={<span className="flex items-center gap-2"><Scale size={17} /> Appeals &amp; Censure</span>}>
      {open && (
        <div className="p-5" data-testid="discipline">
          <div className="mb-4 flex gap-1 rounded-xl bg-[var(--d-bg-2)] p-1">
            {([["appeals", "Appeals"], ["impeach", "Impeachment"], ["censure", "Censure"]] as [Pane, string][]).map(([k, l]) => (
              <button key={k} onClick={() => setPane(k)} className={cn("flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-bold", pane === k ? "bg-[var(--d-ink)] text-white" : "text-[var(--d-ink)]")} data-testid={`disc-${k}`}>
                {l}
                {n[k] > 0 && <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--d-maroon)] px-1 text-[9px] text-white">{n[k]}</span>}
              </button>
            ))}
          </div>
          {pane === "appeals" ? <AppealsPane /> : pane === "impeach" ? <ImpeachPane /> : <CensurePane />}
        </div>
      )}
    </Modal>
  );
}

function AppealsPane() {
  const { state, dispatch } = useR();
  const [seat, setSeat] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [parent, setParent] = useState<string | null>(null);
  const present = presentSeats(state).map((x) => ({ id: x.id, name: x.name, iso: x.iso }));
  const earlier = seat ? state.appeals.filter((a) => a.seat === seat && a.kind === "appeal") : [];
  const list = [...state.appeals].reverse();
  const raise = () => {
    if (!seat) return;
    if (dispatch({ type: "appeal.raise", seat, text: text.trim(), ...(parent ? { parent } : {}) })) {
      toast(parent ? "Plea to follow up recorded" : "Appeal recorded");
      setSeat(null);
      setText("");
      setParent(null);
    }
  };
  return (
    <div>
      <p className="mb-3 text-xs text-[var(--d-muted)]">Appeals need no vote. Each delegation can make {MAX_APPEALS_PER_DAY} a day (appeals and pleas together). The Secretariat General sees every appeal and your answer.</p>
      {list.length === 0 && <p className="py-4 text-center text-sm text-[var(--d-muted)]">No appeals yet.</p>}
      <ul className="space-y-2">{list.map((a) => <AppealRow key={a.id} a={a} />)}</ul>
      <details className="mt-4 rounded-xl border border-[var(--d-line)] p-3">
        <summary className="cursor-pointer text-xs font-bold">Record an appeal raised in the room</summary>
        <label className="d-label mt-3">Raised by</label>
        <SeatPick value={seat} onPick={(v) => { setSeat(v); setParent(null); }} options={present} placeholder="Type country…" testid="appeal-seat" />
        {seat && (
          <>
            <div className="mt-1 text-[11px] text-[var(--d-muted)]">{appealsLeft(state, seat)} of {MAX_APPEALS_PER_DAY} left today</div>
            {earlier.length > 0 && (
              <select value={parent ?? ""} onChange={(e) => setParent(e.target.value || null)} className="d-input mt-2 text-xs" aria-label="Follow up of">
                <option value="">New appeal</option>
                {earlier.map((p) => <option key={p.id} value={p.id}>Plea to follow up: {p.text.slice(0, 60)}</option>)}
              </select>
            )}
            <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} rows={2} placeholder="What is the appeal about?" className="d-input mt-2 text-sm" aria-label="Appeal" />
            <button onClick={raise} disabled={text.trim().length < 3} className="d-btn d-btn-maroon mt-2 w-full">Record</button>
          </>
        )}
      </details>
    </div>
  );
}

function AppealRow({ a }: { a: Appeal }) {
  const { state } = useR();
  const parent = a.parent ? state.appeals.find((x) => x.id === a.parent) : null;
  return (
    <li className={cn("rounded-xl border p-3 text-sm", a.response ? "border-[var(--d-line)] bg-[var(--d-paper)]" : "border-[var(--d-maroon)]/40 bg-[var(--d-maroon-soft)]")} data-testid={`appeal-${seatName(state, a.seat)}`}>
      <div className="flex items-center gap-2">
        <Flag iso={state.seats.find((x) => x.id === a.seat)?.iso} name={seatName(state, a.seat)} size={20} />
        <b className="flex-1">{seatName(state, a.seat)}</b>
        <span className="rounded bg-[var(--d-ink)] px-1.5 text-[9px] font-bold uppercase text-white">{a.kind === "plea" ? "Plea to follow up" : "Appeal"}</span>
        <span className="text-[10px] text-[var(--d-muted)]">Day {a.day} · {time(a.at)}</span>
      </div>
      {parent && <div className="mt-1 text-[11px] text-[var(--d-muted)]">Follows up: “{parent.text}”{parent.response ? ` (EB: ${parent.response})` : ""}</div>}
      <p className="mt-1">“{a.text}”</p>
      {a.response ? (
        <div className="mt-1.5 text-xs"><b>Action taken</b> ({chairName(state, a.respondedBy)}): {a.response}</div>
      ) : (
        <RespondBox a={a} />
      )}
    </li>
  );
}

function RespondBox({ a, onDone }: { a: Appeal; onDone?: () => void }) {
  const { dispatch } = useR();
  const [text, setText] = useState("");
  return (
    <div className="mt-2 flex gap-1.5">
      <input value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} placeholder="What action did you take?" className="d-input !py-1.5 text-xs" aria-label="Action taken" data-testid="appeal-response" />
      <button
        disabled={!text.trim()}
        onClick={() => {
          if (dispatch({ type: "appeal.respond", id: a.id, response: text.trim() })) {
            toast("Answer saved. The Secretariat General can see it.");
            setText("");
            onDone?.();
          }
        }}
        className="d-btn d-btn-maroon d-btn-sm"
        data-testid="appeal-respond"
      >
        Save
      </button>
    </div>
  );
}

function VoteCounts({ onSave, label }: { onSave: (v: { yes: number; no: number; abs: number }) => void; label: string }) {
  const [v, setV] = useState({ yes: "", no: "", abs: "" });
  const n = (x: string) => Math.max(0, Math.floor(Number(x) || 0));
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
      {(["yes", "no", "abs"] as const).map((k) => (
        <label key={k} className="flex items-center gap-1">
          {k === "yes" ? "For" : k === "no" ? "Against" : "Abstain"}
          <input type="number" min={0} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} className="d-input !w-14 !py-1 text-center text-xs" aria-label={k === "yes" ? "For" : k === "no" ? "Against" : "Abstain"} />
        </label>
      ))}
      <button onClick={() => onSave({ yes: n(v.yes), no: n(v.no), abs: n(v.abs) })} disabled={!v.yes && !v.no && !v.abs} className="d-btn d-btn-ink d-btn-sm" data-testid="record-vote">{label}</button>
    </div>
  );
}

const IMPEACH_STATUS: Record<Impeachment["status"], string> = {
  raised: "Waiting for the committee vote (2/3)",
  failed: "Failed in committee",
  sent: "Passed. With the Secretariat General",
  accepted: "Accepted by the Secretariat General",
  declined: "Declined by the Secretariat General",
};

function ImpeachPane() {
  const { state, dispatch } = useR();
  const [chair, setChair] = useState("");
  const [by, setBy] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const present = presentSeats(state).map((x) => ({ id: x.id, name: x.name, iso: x.iso }));
  const needed = Math.ceil((presentSeats(state).length * 2) / 3);
  const list = [...state.impeach].reverse();
  return (
    <div>
      <p className="mb-3 text-xs text-[var(--d-muted)]">Impeachment needs 2/3 of the committee ({needed} of {presentSeats(state).length} present). If it passes, it goes to the Secretariat General with the appeal history.</p>
      {list.length === 0 && <p className="py-4 text-center text-sm text-[var(--d-muted)]">No impeachment raised.</p>}
      <ul className="space-y-2">
        {list.map((im) => (
          <li key={im.id} className="rounded-xl border border-[var(--d-line)] bg-[var(--d-paper)] p-3 text-sm" data-testid={`impeach-${im.chairName}`}>
            <div className="flex items-center gap-2">
              <b className="flex-1">Impeach {im.chairName}</b>
              <span className="text-[10px] text-[var(--d-muted)]">Day {im.day} · {time(im.at)}</span>
            </div>
            <div className="text-[11px] text-[var(--d-muted)]">Raised by {im.by ? seatName(state, im.by) : "the floor"}</div>
            <p className="mt-1">“{im.reason}”</p>
            {im.vote && <div className="mt-1 text-xs">Vote: {im.vote.yes} for, {im.vote.no} against, {im.vote.abs} abstain (needed {im.vote.needed})</div>}
            <div className={cn("mt-1 text-xs font-bold", im.status === "failed" || im.status === "declined" ? "text-[var(--d-muted)]" : "text-[var(--d-maroon)]")}>{IMPEACH_STATUS[im.status]}</div>
            {im.decision && <div className="text-xs">{im.decision.by}{im.decision.newName ? `: new member ${im.decision.newName}` : ""}{im.decision.note ? ` · ${im.decision.note}` : ""}</div>}
            {im.status === "raised" && <VoteCounts label="Record vote" onSave={(v) => dispatch({ type: "impeach.record", id: im.id, ...v }) && toast("Vote recorded")} />}
          </li>
        ))}
      </ul>
      <details className="mt-4 rounded-xl border border-[var(--d-line)] p-3">
        <summary className="cursor-pointer text-xs font-bold">Record an impeachment raised in the room</summary>
        <label className="d-label mt-3">Member of the Executive Board</label>
        <select value={chair} onChange={(e) => setChair(e.target.value)} className="d-input text-sm" aria-label="Member">
          <option value="">Choose…</option>
          {state.chairs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <label className="d-label mt-3">Raised by</label>
        <SeatPick value={by} onPick={setBy} options={present} placeholder="Type country…" testid="impeach-by" />
        <textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} rows={2} placeholder="Why do the delegates want the change?" className="d-input mt-2 text-sm" aria-label="Reason" />
        <button
          disabled={!chair || reason.trim().length < 3}
          onClick={() => {
            if (dispatch({ type: "impeach.raise", chair, by, reason: reason.trim() })) {
              toast("Impeachment recorded. Take the vote.");
              setChair("");
              setBy(null);
              setReason("");
            }
          }}
          className="d-btn d-btn-maroon mt-2 w-full"
        >
          Record
        </button>
      </details>
    </div>
  );
}

/** "For how long?" Founder: the EB is asked how long the censure lasts. */
function UntilPick({ value, onChange }: { value: number | "lift"; onChange: (v: number | "lift") => void }) {
  const { state } = useR();
  const days = [state.day, state.day + 1, state.day + 2];
  return (
    <div>
      <div className="d-label mt-3">For how long?</div>
      <div className="flex flex-wrap gap-1.5">
        {days.map((d) => (
          <button key={d} onClick={() => onChange(d)} className={cn("rounded-lg border px-2.5 py-1 text-xs font-semibold", value === d ? "border-[var(--d-ink)] bg-[var(--d-ink)] text-white" : "border-[var(--d-line)]")} data-testid={`until-${d}`}>
            {d === state.day ? `Rest of Day ${d}` : `Until end of Day ${d}`}
          </button>
        ))}
        <button onClick={() => onChange("lift")} className={cn("rounded-lg border px-2.5 py-1 text-xs font-semibold", value === "lift" ? "border-[var(--d-ink)] bg-[var(--d-ink)] text-white" : "border-[var(--d-line)]")} data-testid="until-lift">Until we lift it</button>
      </div>
    </div>
  );
}

const CENSURE_STATUS: Record<Censure["status"], string> = {
  voting: "Waiting for the committee vote (2/3)",
  passed: "Passed by the committee. Confirm or overrule",
  failed: "Failed in committee",
  active: "In force",
  overruled: "Overruled by the Executive Board",
  lifted: "Lifted",
};

function CensurePane() {
  const { state, dispatch } = useR();
  const [how, setHow] = useState<"eb" | "motion">("eb");
  const [seat, setSeat] = useState<string | null>(null);
  const [by, setBy] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [until, setUntil] = useState<number | "lift">(state.day);
  const present = presentSeats(state).map((x) => ({ id: x.id, name: x.name, iso: x.iso }));
  const list = [...state.censures].reverse();
  const save = () => {
    if (!seat) return;
    const ok = dispatch({ type: "censure.raise", seat, reason: reason.trim(), how, ...(how === "motion" ? { by } : { until }) });
    if (ok) {
      toast(how === "eb" ? `${seatName(state, seat)} is censured ${untilText({ until: until === "lift" ? null : until })}` : "Motion to censure recorded. Take the vote.");
      setSeat(null);
      setBy(null);
      setReason("");
    }
  };
  return (
    <div>
      <p className="mb-3 text-xs text-[var(--d-muted)]">A censured delegation cannot take part in this committee until the censure ends. Their records are kept.</p>
      {list.length === 0 && <p className="py-4 text-center text-sm text-[var(--d-muted)]">No censure.</p>}
      <ul className="space-y-2">{list.map((c) => <CensureRow key={c.id} c={c} />)}</ul>
      <div className="mt-4 rounded-xl border border-[var(--d-line)] p-3">
        <div className="text-xs font-bold">Censure a delegation</div>
        <div className="mt-2 flex gap-1 rounded-lg bg-[var(--d-bg-2)] p-1">
          <button onClick={() => setHow("eb")} className={cn("flex-1 rounded-md py-1 text-xs font-bold", how === "eb" ? "bg-[var(--d-ink)] text-white" : "")} data-testid="censure-eb">By the Executive Board</button>
          <button onClick={() => setHow("motion")} className={cn("flex-1 rounded-md py-1 text-xs font-bold", how === "motion" ? "bg-[var(--d-ink)] text-white" : "")} data-testid="censure-motion">Motion by a delegate</button>
        </div>
        <label className="d-label mt-3">Whom?</label>
        <SeatPick value={seat} onPick={setSeat} options={present} placeholder="Type country…" testid="censure-seat" />
        {how === "motion" && (
          <>
            <label className="d-label mt-3">Moved by</label>
            <SeatPick value={by} onPick={setBy} options={present.filter((x) => x.id !== seat)} placeholder="Type country…" testid="censure-by" />
          </>
        )}
        <label className="d-label mt-3">Why?</label>
        <textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} rows={2} placeholder="Reason for the censure" className="d-input text-sm" aria-label="Censure reason" />
        {how === "eb" && <UntilPick value={until} onChange={setUntil} />}
        <button onClick={save} disabled={!seat || reason.trim().length < 3 || (how === "motion" && !by)} className="d-btn d-btn-maroon mt-3 w-full" data-testid="censure-save">
          {how === "eb" ? "Censure" : "Record the motion"}
        </button>
      </div>
    </div>
  );
}

function CensureRow({ c }: { c: Censure }) {
  const { state, dispatch } = useR();
  const [until, setUntil] = useState<number | "lift">(state.day);
  const [deciding, setDeciding] = useState(false);
  const inForce = censureOf(state, c.seat)?.id === c.id;
  return (
    <li className="rounded-xl border border-[var(--d-line)] bg-[var(--d-paper)] p-3 text-sm" data-testid={`censure-${seatName(state, c.seat)}`}>
      <div className="flex items-center gap-2">
        <Flag iso={state.seats.find((x) => x.id === c.seat)?.iso} name={seatName(state, c.seat)} size={20} />
        <b className="flex-1">{seatName(state, c.seat)}</b>
        <span className="text-[10px] text-[var(--d-muted)]">Day {c.day} · {time(c.at)}</span>
      </div>
      <div className="text-[11px] text-[var(--d-muted)]">{c.how === "eb" ? "By the Executive Board" : `Motion by ${c.by ? seatName(state, c.by) : "a delegate"}`}</div>
      <p className="mt-1">“{c.reason}”</p>
      {c.vote && <div className="mt-1 text-xs">Vote: {c.vote.yes} for, {c.vote.no} against, {c.vote.abs} abstain (needed {c.vote.needed})</div>}
      <div className={cn("mt-1 text-xs font-bold", c.status === "active" || c.status === "passed" || c.status === "voting" ? "text-[var(--d-maroon)]" : "text-[var(--d-muted)]")}>
        {CENSURE_STATUS[c.status]}
        {c.status === "active" && ` ${untilText(c)}`}
        {c.status === "active" && !inForce && " (ended)"}
      </div>
      {c.status === "voting" && <VoteCounts label="Record vote" onSave={(v) => dispatch({ type: "censure.record", id: c.id, ...v }) && toast("Vote recorded")} />}
      {c.status === "passed" &&
        (deciding ? (
          <div>
            <UntilPick value={until} onChange={setUntil} />
            <button onClick={() => dispatch({ type: "censure.decide", id: c.id, confirm: true, until }) && toast("Censure in force")} className="d-btn d-btn-maroon d-btn-sm mt-2" data-testid="censure-confirm">Confirm censure</button>
          </div>
        ) : (
          <div className="mt-2 flex gap-1.5">
            <button onClick={() => setDeciding(true)} className="d-btn d-btn-maroon d-btn-sm" data-testid="censure-uphold">Uphold</button>
            <button onClick={() => dispatch({ type: "censure.decide", id: c.id, confirm: false }) && toast("Censure overruled")} className="d-btn d-btn-ghost d-btn-sm" data-testid="censure-overrule">Overrule</button>
          </div>
        ))}
      {inForce && <button onClick={() => confirm(`Lift the censure on ${seatName(state, c.seat)}?`) && dispatch({ type: "censure.lift", id: c.id })} className="d-btn d-btn-ghost d-btn-sm mt-2" data-testid="censure-lift">Lift censure</button>}
    </li>
  );
}

// ─── EB popup: a new appeal came in ────────────────────────────────

export function AppealPopup() {
  const { state, actor } = useR();
  const [later, setLater] = useState<string[]>([]);
  if (actor.kind !== "chair" || state.phase === "ended") return null;
  const open = state.appeals.filter((a) => !a.response && !later.includes(a.id));
  const a = open[0];
  if (!a) return null;
  const parent = a.parent ? state.appeals.find((x) => x.id === a.parent) : null;
  return (
    <Modal open onClose={() => setLater([...later, a.id])} title={<span className="flex items-center gap-2 text-[var(--d-maroon)]"><ShieldAlert size={17} /> {a.kind === "plea" ? "Plea to follow up" : "Appeal"} from {seatName(state, a.seat)}</span>}>
      <div className="p-5" data-testid="appeal-popup">
        {a.kind === "plea" && <p className="mb-2 text-xs font-bold text-[var(--d-maroon)]">The appeal came again.{parent ? ` Earlier: “${parent.text}”${parent.response ? `, your action: ${parent.response}` : ""}` : ""}</p>}
        <p className="text-sm">
          <b>{seatName(state, a.seat)}</b> {a.kind === "plea" ? "follows up" : "appeals"}: “{a.text}”
        </p>
        <p className="mt-3 text-sm font-semibold">What action did you take?</p>
        <RespondBox a={a} />
        <button onClick={() => setLater([...later, a.id])} className="mt-3 w-full text-center text-xs font-semibold text-[var(--d-muted)] hover:text-[var(--d-ink)]">Answer later</button>
        {open.length > 1 && <p className="mt-1 text-center text-[10px] text-[var(--d-muted)]">{open.length - 1} more waiting</p>}
      </div>
    </Modal>
  );
}

// ─── Delegate: Appeal / Plea to Follow Up / Impeachment ────────────

export function DelegateRights() {
  const { state, actor, dispatch } = useR();
  const [mode, setMode] = useState<null | "appeal" | "plea" | "impeach">(null);
  const [text, setText] = useState("");
  const [parent, setParent] = useState("");
  const [chair, setChair] = useState("");
  if (actor.kind !== "delegate") return null;
  const left = appealsLeft(state, actor.seat);
  const mine = state.appeals.filter((a) => a.seat === actor.seat);
  const earlier = mine.filter((a) => a.kind === "appeal");
  const reset = () => {
    setMode(null);
    setText("");
    setParent("");
    setChair("");
  };
  const send = () => {
    const ok =
      mode === "impeach"
        ? dispatch({ type: "impeach.raise", chair, reason: text.trim() })
        : dispatch({ type: "appeal.raise", text: text.trim(), ...(mode === "plea" ? { parent } : {}) });
    if (ok) {
      toast(mode === "impeach" ? "Sent. The Executive Board will take the committee's vote." : "Sent to the Executive Board and the Secretariat General.");
      reset();
    }
  };
  return (
    <div className="mt-6" data-testid="delegate-rights">
      <div className="d-label">Appeals</div>
      <p className="mb-2 text-[11px] text-[var(--d-muted)]">{left} of {MAX_APPEALS_PER_DAY} appeals left today (appeals and pleas together).</p>
      <div className="grid grid-cols-3 gap-2">
        <button onClick={() => setMode("appeal")} disabled={!left} className={cn("d-btn d-btn-sm", mode === "appeal" ? "d-btn-ink" : "d-btn-ghost")} data-testid="d-appeal">Appeal</button>
        <button onClick={() => setMode("plea")} disabled={!left || !earlier.length} className={cn("d-btn d-btn-sm", mode === "plea" ? "d-btn-ink" : "d-btn-ghost")} data-testid="d-plea">Plea to Follow Up</button>
        <button onClick={() => setMode("impeach")} className={cn("d-btn d-btn-sm", mode === "impeach" ? "d-btn-ink" : "d-btn-ghost")} data-testid="d-impeach">Impeachment</button>
      </div>
      {mode && (
        <div className="mt-3 rounded-2xl border border-[var(--d-line)] bg-[var(--d-paper)] p-3">
          {mode === "plea" && (
            <select value={parent} onChange={(e) => setParent(e.target.value)} className="d-input mb-2 text-xs" aria-label="Earlier appeal">
              <option value="">Which appeal?</option>
              {earlier.map((p) => <option key={p.id} value={p.id}>Day {p.day}: {p.text.slice(0, 60)}</option>)}
            </select>
          )}
          {mode === "impeach" && (
            <select value={chair} onChange={(e) => setChair(e.target.value)} className="d-input mb-2 text-xs" aria-label="Member of the Executive Board">
              <option value="">Which member of the Executive Board?</option>
              {state.chairs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          )}
          <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} rows={3} className="d-input text-sm" aria-label="Details" data-testid="d-rights-text"
            placeholder={mode === "impeach" ? "Why should this member be changed? It needs 2/3 of the committee, then the Secretariat General decides." : mode === "plea" ? "Your appeal was not addressed. What is still wrong?" : "What is your appeal about?"} />
          <div className="mt-2 flex gap-2">
            <button onClick={send} disabled={text.trim().length < 3 || (mode === "plea" && !parent) || (mode === "impeach" && !chair)} className="d-btn d-btn-maroon flex-1" data-testid="d-rights-send">Send</button>
            <button onClick={reset} className="d-btn d-btn-ghost">Cancel</button>
          </div>
        </div>
      )}
      {mine.length > 0 && (
        <ul className="mt-3 space-y-1.5 text-xs">
          {[...mine].reverse().map((a) => (
            <li key={a.id} className="rounded-xl bg-[var(--d-bg-2)] px-3 py-2">
              <b>{a.kind === "plea" ? "Plea" : "Appeal"}</b> · Day {a.day}: {a.text}
              <div className="text-[var(--d-muted)]">{a.response ? `Executive Board: ${a.response}` : "Waiting for the Executive Board"}</div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ─── Delegate: censured ────────────────────────────────────────────

export function CensuredScreen({ c }: { c: Censure }) {
  const { state } = useR();
  return (
    <div className="flex flex-col items-center p-6 text-center" data-testid="censured">
      <Ban className="text-[var(--d-maroon)]" size={40} />
      <h1 className="mt-3 text-xl font-extrabold">You have been censured</h1>
      <p className="mt-2 text-sm">You cannot take part in this committee session {untilText(c)}.</p>
      <p className="mt-3 rounded-xl bg-[var(--d-maroon-soft)] px-3 py-2 text-xs"><b>Reason:</b> {c.reason}</p>
      <p className="mt-3 text-[11px] text-[var(--d-muted)]">{state.committee.short} · Your records are kept. You can still send an appeal below.</p>
    </div>
  );
}
