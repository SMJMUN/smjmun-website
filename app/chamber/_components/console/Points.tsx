"use client";

import { useState } from "react";
import { AlertTriangle, Hand, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { dueText, POINT_NAMES, pointText, pendingSources, presentSeats, seatName, type PointLog } from "@/lib/dais/derive";
import type { PointKind, SourceDue } from "@/lib/dais/types";
import { Flag, Modal, SeatSearch } from "../ui";
import { useIsModerator, useR } from "../ctx";
import { toast, useNow } from "../../_lib/store";

const KINDS: { k: PointKind; hint: string }[] = [
  { k: "poi", hint: "Asks the speaker for the source of a fact" },
  { k: "poc", hint: "Asks the speaker to clarify what they said" },
  { k: "ppi", hint: "A question on the rules of procedure" },
  { k: "ppp", hint: "Personal comfort, e.g. washroom (no marks)" },
];

/** Speaker on the floor right now, if any (the usual target of a point). */
function useSpeaker() {
  const { state } = useR();
  const f = state.floor;
  const list = f.k === "mod" || f.k === "tour" ? f.list : f.k === "gsl" ? state.gsl : null;
  return list?.cur?.seat ?? null;
}

// ─── Record a point ────────────────────────────────────────────────

export function PointsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title={<span className="flex items-center gap-2"><Hand size={17} /> Points</span>}>
      {open && <PointsBody onClose={onClose} />}
    </Modal>
  );
}

function PointsBody({ onClose }: { onClose: () => void }) {
  const { state, dispatch } = useR();
  const now = useNow();
  const speaker = useSpeaker();
  const [kind, setKind] = useState<PointKind | null>(null);
  const [by, setBy] = useState<string | null>(null);
  const [on, setOn] = useState<string | null>(speaker);
  const [given, setGiven] = useState<boolean | null>(null);
  const [source, setSource] = useState("");
  const [due, setDue] = useState<"today" | "tomorrow" | "time">("tomorrow");
  const [at, setAt] = useState("");
  // after a Parliamentary Inquiry / Clarification: "give marks?"
  const [ask, setAsk] = useState<{ id: string; kind: PointKind; by: string } | null>(null);
  const present = presentSeats(state).map((x) => ({ id: x.id, name: x.name, iso: x.iso }));
  const pending = pendingSources(state, now);
  const today = state.log.filter((e): e is PointLog => e.t === "point" && (e.day ?? 1) === state.day).reverse();
  const marks = state.settings.points.pointMarks;

  const dueOf = (): SourceDue => {
    if (due === "today") return { day: state.day };
    if (due === "time" && at) {
      const [h, m] = at.split(":").map(Number);
      const d = new Date(now);
      d.setHours(h, m, 0, 0);
      if (d.getTime() < now) d.setDate(d.getDate() + 1);
      return { at: d.getTime() };
    }
    return { day: state.day + 1 };
  };
  const valid = kind && by && (kind !== "poi" || (on && given !== null && (!given || source.trim()) && (given || due !== "time" || at)));
  const reset = () => {
    setKind(null);
    setBy(null);
    setOn(speaker);
    setGiven(null);
    setSource("");
    setDue("tomorrow");
    setAt("");
  };
  const save = () => {
    if (!valid || !kind || !by) return;
    const pid = `pt${Date.now().toString(36)}`;
    const ok = dispatch({
      type: "point.raise",
      id: pid,
      kind,
      by,
      on: on && on !== by ? on : null,
      ...(kind === "poi" ? (given ? { source: source.trim() } : { due: dueOf() }) : {}),
    });
    if (!ok) return;
    if ((kind === "ppi" || kind === "poc") && marks > 0) setAsk({ id: pid, kind, by });
    else {
      toast(kind === "poi" && !given ? `Source pending from ${seatName(state, on!)}. You’ll be reminded.` : `${POINT_NAMES[kind]} recorded`);
      reset();
    }
  };

  if (ask)
    return (
      <div className="p-5" data-testid="point-marks-ask">
        <p className="text-sm">
          <b>{seatName(state, ask.by)}</b> raised a {POINT_NAMES[ask.kind]}. Give them <b>+{marks}</b> for the rules of procedure (ROP)?
        </p>
        <div className="mt-4 flex gap-2">
          <button
            onClick={() => {
              if (dispatch({ type: "point.marks", id: ask.id, marks })) toast(`+${marks} to ${seatName(state, ask.by)} (ROP)`);
              setAsk(null);
              reset();
            }}
            className="d-btn d-btn-gold flex-1"
          >
            Yes, +{marks}
          </button>
          <button onClick={() => { setAsk(null); reset(); }} className="d-btn d-btn-ghost flex-1">No marks</button>
        </div>
      </div>
    );

  return (
    <div className="p-5">
      {pending.length > 0 && (
        <div className="mb-4 rounded-xl border border-[var(--d-maroon)]/30 bg-[var(--d-maroon-soft)] p-3" data-testid="pending-sources">
          <div className="mb-2 text-[10px] font-extrabold uppercase tracking-wider text-[var(--d-maroon)]">Sources still to collect</div>
          <div className="space-y-2">{pending.map((p) => <SourceRow key={p.e.id} e={p.e} overdue={p.overdue} />)}</div>
        </div>
      )}

      <label className="d-label">Which point?</label>
      <div className="grid grid-cols-2 gap-1.5">
        {KINDS.map(({ k, hint }) => (
          <button key={k} onClick={() => setKind(k)} className={cn("rounded-xl border p-2 text-left", kind === k ? "border-[var(--d-ink)] bg-[var(--d-ink)] text-white" : "border-[var(--d-line)] bg-[var(--d-paper)] hover:border-[var(--d-gold)]")} data-testid={`point-${k}`}>
            <div className="text-xs font-bold">{POINT_NAMES[k]}</div>
            <div className={cn("text-[10px]", kind === k ? "text-white/70" : "text-[var(--d-muted)]")}>{hint}</div>
          </button>
        ))}
      </div>

      {kind && (
        <>
          <label className="d-label mt-4">Raised by</label>
          <SeatPick value={by} onPick={setBy} options={present} placeholder="Type country…" testid="point-by" />
          {kind !== "ppp" && kind !== "ppi" && (
            <>
              <label className="d-label mt-3">Raised on (the speaker)</label>
              <SeatPick value={on} onPick={setOn} options={present.filter((x) => x.id !== by)} placeholder="Type country…" testid="point-on" />
            </>
          )}
          {kind === "poi" && (
            <>
              <label className="d-label mt-3">Did {on ? seatName(state, on) : "the speaker"} give the source?</label>
              <div className="flex gap-1.5">
                <button onClick={() => setGiven(true)} className={cn("d-btn d-btn-sm flex-1", given === true ? "d-btn-ink" : "d-btn-ghost")} data-testid="source-yes">Yes</button>
                <button onClick={() => setGiven(false)} className={cn("d-btn d-btn-sm flex-1", given === false ? "d-btn-maroon" : "d-btn-ghost")} data-testid="source-no">No, owes it</button>
              </div>
              {given === true && <input autoFocus value={source} onChange={(e) => setSource(e.target.value)} maxLength={200} placeholder="Name of the source, e.g. Times of India, 3 March" className="d-input mt-2" aria-label="Source" />}
              {given === false && (
                <div className="mt-2">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--d-muted)]">Source due</div>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {(["today", "tomorrow", "time"] as const).map((d) => (
                      <button key={d} onClick={() => setDue(d)} className={cn("rounded-lg border px-2.5 py-1 text-xs font-semibold", due === d ? "border-[var(--d-ink)] bg-[var(--d-ink)] text-white" : "border-[var(--d-line)]")}>
                        {d === "today" ? `End of Day ${state.day}` : d === "tomorrow" ? `End of Day ${state.day + 1}` : "By a time"}
                      </button>
                    ))}
                    {due === "time" && <input type="time" value={at} onChange={(e) => setAt(e.target.value)} className="d-input !w-auto !py-1 text-xs" aria-label="Due time" />}
                  </div>
                </div>
              )}
            </>
          )}
          <button onClick={save} disabled={!valid} className="d-btn d-btn-maroon mt-4 w-full" data-testid="point-save">Record the point</button>
        </>
      )}

      {today.length > 0 && (
        <div className="mt-5">
          <div className="mb-1 text-[10px] font-extrabold uppercase tracking-wider text-[var(--d-muted)]">Day {state.day} points</div>
          <ul className="space-y-1 text-xs">
            {today.map((e) => <li key={e.id} className="rounded-lg bg-[var(--d-bg-2)] px-2 py-1">{pointText(state, e)}</li>)}
          </ul>
        </div>
      )}
      <button onClick={onClose} className="sr-only">Close</button>
    </div>
  );
}

export function SeatPick({ value, onPick, options, placeholder, testid }: { value: string | null; onPick: (id: string | null) => void; options: { id: string; name: string; iso: string | null }[]; placeholder: string; testid: string }) {
  const { state } = useR();
  if (value)
    return (
      <div className="flex items-center gap-2 rounded-xl border border-[var(--d-line)] bg-[var(--d-bg-2)] px-3 py-1.5" data-testid={testid}>
        <Flag iso={state.seats.find((x) => x.id === value)?.iso} name={seatName(state, value)} size={20} />
        <span className="flex-1 text-sm font-semibold">{seatName(state, value)}</span>
        <button onClick={() => onPick(null)} className="text-[10px] font-bold text-[var(--d-muted)] hover:text-[var(--d-ink)]">CHANGE</button>
      </div>
    );
  return <div data-testid={testid}><SeatSearch placeholder={placeholder} options={options} onPick={onPick} below /></div>;
}

// ─── A source still owed ───────────────────────────────────────────

function SourceRow({ e, overdue }: { e: PointLog; overdue: boolean }) {
  const { state, dispatch } = useR();
  const [mode, setMode] = useState<null | "source" | "deduct" | "remark" | "more">(null);
  const [text, setText] = useState("");
  const [pts, setPts] = useState(state.settings.points.sourcePenalty || 1);
  const owner = e.on ? seatName(state, e.on) : "?";
  const done = (ok: boolean, msg: string) => {
    if (ok) {
      toast(msg);
      setMode(null);
      setText("");
    }
  };
  return (
    <div className="rounded-lg bg-[var(--d-paper)] p-2 text-xs" data-testid={`source-${owner}`}>
      <div className="flex items-start gap-2">
        <Flag iso={state.seats.find((x) => x.id === e.on)?.iso} name={owner} size={20} />
        <div className="min-w-0 flex-1">
          <b>{owner}</b> owes a source{e.by ? ` (asked by ${seatName(state, e.by)})` : ""}, Day {e.day ?? 1}
          <div className={cn("text-[11px]", overdue ? "font-bold text-[var(--d-maroon)]" : "text-[var(--d-muted)]")}>{overdue ? "Overdue: was due " : "Due "}{dueText(e.due)}</div>
        </div>
      </div>
      {mode === null ? (
        <div className="mt-1.5 flex flex-wrap gap-1">
          <button onClick={() => setMode("source")} className="d-btn d-btn-ink d-btn-sm" data-testid="source-received">Source received</button>
          <button onClick={() => setMode("deduct")} className="d-btn d-btn-sm bg-[var(--d-maroon)] text-white">Deduct marks</button>
          <button onClick={() => setMode("remark")} className="d-btn d-btn-ghost d-btn-sm">Remark</button>
          <button onClick={() => setMode("more")} className="d-btn d-btn-ghost d-btn-sm">More time</button>
          <button onClick={() => done(dispatch({ type: "point.settle", id: e.id, how: "waive" }), "Let go, no marks taken")} className="d-btn d-btn-ghost d-btn-sm">Let go</button>
        </div>
      ) : mode === "more" ? (
        <div className="mt-1.5 flex flex-wrap gap-1">
          <button onClick={() => done(dispatch({ type: "point.due", id: e.id, due: { day: state.day } }), "Due by the end of today")} className="d-btn d-btn-ghost d-btn-sm">End of Day {state.day}</button>
          <button onClick={() => done(dispatch({ type: "point.due", id: e.id, due: { day: state.day + 1 } }), "Due by the end of tomorrow")} className="d-btn d-btn-ghost d-btn-sm">End of Day {state.day + 1}</button>
          <button onClick={() => setMode(null)} className="p-1 text-[var(--d-muted)]" aria-label="Cancel"><X size={13} /></button>
        </div>
      ) : (
        <div className="mt-1.5 flex items-center gap-1">
          {mode === "deduct" && (
            <input type="number" min={1} max={100} value={pts} onChange={(x) => setPts(Number(x.target.value))} className="d-input !w-14 !py-1 text-center text-xs" aria-label="Marks to deduct" />
          )}
          <input
            autoFocus
            value={text}
            onChange={(x) => setText(x.target.value)}
            maxLength={mode === "source" ? 200 : 500}
            placeholder={mode === "source" ? "Name of the source" : mode === "deduct" ? "Remark (optional)" : "Remark"}
            className="d-input !py-1 text-xs"
            aria-label={mode === "source" ? "Source" : "Remark"}
          />
          <button
            disabled={(mode === "source" || mode === "remark") && !text.trim()}
            onClick={() =>
              mode === "source"
                ? done(dispatch({ type: "point.source", id: e.id, source: text.trim() }), `Source recorded for ${owner}`)
                : mode === "deduct"
                  ? done(dispatch({ type: "point.settle", id: e.id, how: "deduct", pts, remark: text.trim() }), `−${pts} for ${owner}`)
                  : done(dispatch({ type: "point.settle", id: e.id, how: "remark", remark: text.trim() }), `Remark saved for ${owner}`)
            }
            className="d-btn d-btn-maroon d-btn-sm"
            data-testid="source-save"
          >
            Save
          </button>
          <button onClick={() => setMode(null)} className="p-1 text-[var(--d-muted)]" aria-label="Cancel"><X size={13} /></button>
        </div>
      )}
    </div>
  );
}

// ─── Overdue source reminder ───────────────────────────────────────
// Founder: when a source is still missing by the time the EB gave (or the
// next day), pop up and ask: deduct marks, write a remark, or what?

export function OverdueSources() {
  const { state } = useR();
  const mod = useIsModerator();
  const now = useNow();
  const [later, setLater] = useState<string[]>([]);
  const due = pendingSources(state, now).filter((p) => p.overdue && !later.includes(p.e.id));
  if (!mod || !due.length || state.phase !== "live") return null;
  return (
    <Modal open onClose={() => setLater([...later, ...due.map((p) => p.e.id)])} title={<span className="flex items-center gap-2 text-[var(--d-maroon)]"><AlertTriangle size={17} /> Source not submitted</span>}>
      <div className="p-5" data-testid="overdue-sources">
        {due.map(({ e }) => (
          <p key={e.id} className="mb-2 text-sm">
            {e.by ? <b>{seatName(state, e.by)}</b> : "A delegate"} raised a Point of Information on <b>{e.on ? seatName(state, e.on) : "a delegate"}</b> on Day {e.day ?? 1}. {e.on ? seatName(state, e.on) : "They"} had to give the source {dueText(e.due)}, and it has not been submitted. What would you like to do?
          </p>
        ))}
        <div className="space-y-2">{due.map((p) => <SourceRow key={p.e.id} e={p.e} overdue />)}</div>
        <button onClick={() => setLater([...later, ...due.map((p) => p.e.id)])} className="mt-3 w-full text-center text-xs font-semibold text-[var(--d-muted)] hover:text-[var(--d-ink)]">Remind me later</button>
      </div>
    </Modal>
  );
}
