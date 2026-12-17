"use client";

import { useEffect, useMemo, useState } from "react";
import { NotebookPen, Plus, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { presentSeats, seatName } from "@/lib/dais/derive";
import type { LogEntry } from "@/lib/dais/types";
import { Flag, Modal, SeatSearch } from "../ui";
import { useIsModerator, useR } from "../ctx";
import { toast } from "../../_lib/store";

const PTS = [-5, -2, -1, 1, 2, 5];

// ─── Remarks on delegates outside a speech ─────────────────────────
// Opened from anywhere (yield to questions, unmoderated caucus, sidebar)
// through a window event, so the modal lives once in the console.

export interface RemarkRequest {
  /** delegations to remark on (EB can add more in the modal) */
  seats: string[];
  /** what it was about, e.g. "Yield to questions from India" */
  ctx: string;
  /** record it belongs to (yield id…) */
  ref?: string | null;
  /** label per seat, e.g. "asked" / "answered" */
  roles?: Record<string, string>;
}

export function openRemark(r: RemarkRequest) {
  window.dispatchEvent(new CustomEvent<RemarkRequest>("dais:remark", { detail: r }));
}

type Row = { seat: string; text: string; pts: number; custom: string };

export function RemarkModal() {
  const { state, dispatch } = useR();
  const [req, setReq] = useState<RemarkRequest | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  useEffect(() => {
    const on = (e: Event) => {
      const r = (e as CustomEvent<RemarkRequest>).detail;
      setReq(r);
      setRows(r.seats.map((seat) => ({ seat, text: "", pts: 0, custom: "" })));
    };
    window.addEventListener("dais:remark", on);
    return () => window.removeEventListener("dais:remark", on);
  }, []);
  const close = () => setReq(null);
  if (!req) return null;
  const set = (i: number, p: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const pts = (r: Row) => (r.custom ? Number(r.custom) || 0 : r.pts);
  const filled = rows.filter((r) => r.text.trim() || pts(r));
  const save = () => {
    const actions = filled.map((r) => ({
      type: "remark.add",
      seat: r.seat,
      text: r.text.trim(),
      pts: pts(r),
      ctx: req.roles?.[r.seat] ? `${req.ctx} (${req.roles[r.seat]})` : req.ctx,
      ref: req.ref ?? null,
    }));
    if (actions.length && dispatch(actions as never)) {
      toast(`Remark saved for ${filled.map((r) => seatName(state, r.seat)).join(", ")}`);
      close();
    }
  };
  const taken = new Set(rows.map((r) => r.seat));
  return (
    <Modal open onClose={close} title={<span className="flex items-center gap-2"><NotebookPen size={17} /> Remarks</span>}>
      <div className="p-5" data-testid="remark-modal">
        <p className="mb-3 text-xs text-[var(--d-muted)]">{req.ctx}. Private to the Executive Board: goes into each delegate’s record and the committee report.</p>
        <div className="space-y-3">
          {rows.map((r, i) => (
            <div key={r.seat} className="rounded-xl border border-[var(--d-line)] bg-[var(--d-paper)] p-3" data-testid={`remark-row-${seatName(state, r.seat)}`}>
              <div className="mb-2 flex items-center gap-2 text-sm font-bold">
                <Flag iso={state.seats.find((x) => x.id === r.seat)?.iso} name={seatName(state, r.seat)} size={22} />
                {seatName(state, r.seat)}
                {req.roles?.[r.seat] && <span className="rounded bg-[var(--d-bg-2)] px-1.5 text-[10px] font-semibold uppercase text-[var(--d-muted)]">{req.roles[r.seat]}</span>}
                <button aria-label={`Remove ${seatName(state, r.seat)}`} onClick={() => setRows(rows.filter((_, j) => j !== i))} className="ml-auto text-[var(--d-muted)] hover:text-[var(--d-ink)]"><X size={14} /></button>
              </div>
              <textarea value={r.text} onChange={(e) => set(i, { text: e.target.value })} maxLength={2000} placeholder="Remark, e.g. Sharp question on funding" className="d-input min-h-[56px] text-sm" aria-label={`Remark for ${seatName(state, r.seat)}`} />
              <PointsRow value={r.pts} custom={r.custom} onPick={(v) => set(i, { pts: v, custom: "" })} onCustom={(c) => set(i, { custom: c, pts: 0 })} />
            </div>
          ))}
        </div>
        <SeatSearch
          className="mt-3"
          placeholder="Add a delegation…"
          options={presentSeats(state).filter((x) => !taken.has(x.id)).map((x) => ({ id: x.id, name: x.name, iso: x.iso }))}
          onPick={(seat) => setRows([...rows, { seat, text: "", pts: 0, custom: "" }])}
          below
        />
        <button onClick={save} disabled={!filled.length} className="d-btn d-btn-maroon mt-4 w-full" data-testid="remark-modal-save">Save remarks</button>
      </div>
    </Modal>
  );
}

function PointsRow({ value, custom, onPick, onCustom }: { value: number; custom: string; onPick: (v: number) => void; onCustom: (c: string) => void }) {
  return (
    <div className="mt-2 flex items-center gap-1" role="group" aria-label="Points">
      {PTS.map((v) => (
        <button
          key={v}
          onClick={() => onPick(value === v && !custom ? 0 : v)}
          className={cn("flex-1 rounded-lg py-1 text-xs font-bold", value === v && !custom ? (v > 0 ? "bg-[var(--d-gold)] text-white" : "bg-[var(--d-maroon)] text-white") : "bg-[var(--d-bg-2)] hover:bg-[var(--d-gold-soft)]")}
        >
          {v > 0 ? `+${v}` : v}
        </button>
      ))}
      <input value={custom} onChange={(e) => onCustom(e.target.value.replace(/[^\d-]/g, "").slice(0, 4))} placeholder="±" aria-label="Custom points" className="w-12 rounded-lg border border-[var(--d-line)] bg-[var(--d-paper)] py-1 text-center text-xs font-bold" />
    </div>
  );
}

// ─── Marks after each speech ───────────────────────────────────────
// Founder review: pressing Next asks the EB for the marks of the speech that
// just ended ("marks out of 10", then a remark and ± points). It is a card,
// not a blocking modal, so the floor keeps moving; Skip dismisses it.

type SpeechE = Extract<LogEntry, { t: "speech" }>;

export function SpeechMarksCard() {
  const { state, actor } = useR();
  const mod = useIsModerator();
  const chair = actor.kind === "chair" ? actor.chair : "";
  const last = useMemo(() => {
    for (let i = state.log.length - 1; i >= 0; i--) {
      const e = state.log[i];
      if (e.t === "speech") return e.mode === "gsl" || e.mode === "mod" ? e : null;
    }
    return null;
  }, [state.log]) as SpeechE | null;
  // only speeches that end while this console is open (not old ones on load)
  const [first] = useState(() => last?.id ?? null);
  const [closed, setClosed] = useState<string | null>(null);
  const show =
    !!last && last.id !== first && last.id !== closed && mod && state.settings.points.ask && !state.notes[last.id]?.[chair];
  if (!show || !last) return null;
  return <MarksForm key={last.id} sp={last} onDone={() => setClosed(last.id)} />;
}

function MarksForm({ sp, onDone }: { sp: SpeechE; onDone: () => void }) {
  const { state, dispatch } = useR();
  const q = state.settings.points.quality;
  const factors = q.factors.filter((f) => f.on);
  const [r, setR] = useState<Record<string, number>>({});
  const [text, setText] = useState("");
  const [pts, setPts] = useState(0);
  const [custom, setCustom] = useState("");
  const yieldedToEb = state.log.some((e) => e.t === "yield" && e.kind === "chair" && e.sp === sp.id);
  const p = custom ? Number(custom) || 0 : pts;
  const any = Object.keys(r).length > 0 || text.trim() || p;
  const save = () => {
    const actions: { type: string; [k: string]: unknown }[] = [{ type: "note.set", sp: sp.id, text: text.trim(), r }];
    if (p) actions.push({ type: "score.adjust", seat: sp.seat, pts: p, reason: text.trim().slice(0, 200) || "Speech remark" });
    if (dispatch(actions as never)) {
      toast(`Marks saved for ${seatName(state, sp.seat)}`);
      onDone();
    }
  };
  return (
    <div className="d-pop absolute right-4 top-4 z-30 w-[340px] rounded-2xl border border-[var(--d-gold)]/50 bg-[var(--d-paper)] p-3 shadow-2xl" data-testid="speech-marks">
      <div className="mb-2 flex items-center gap-2">
        <Flag iso={state.seats.find((x) => x.id === sp.seat)?.iso} name={seatName(state, sp.seat)} size={26} />
        <div className="min-w-0 flex-1 text-xs">
          <div className="font-extrabold">Marks for {seatName(state, sp.seat)}</div>
          <div className="text-[var(--d-muted)]">{yieldedToEb ? "Yielded to the Executive Board: add your remark" : `${sp.mode === "gsl" ? "GSL" : "Moderated caucus"} speech just ended`}</div>
        </div>
        <button aria-label="Skip marks" onClick={onDone} className="text-[var(--d-muted)] hover:text-[var(--d-ink)]"><X size={15} /></button>
      </div>
      {q.on && factors.map((f) => (
        <div key={f.id} className="mb-1.5">
          <div className="mb-0.5 flex justify-between text-[10px] font-bold uppercase tracking-wider text-[var(--d-muted)]">
            <span>{f.name}</span><span>{r[f.id] ? `${r[f.id]} / ${q.max}` : `out of ${q.max}`}</span>
          </div>
          {q.max > 10 ? (
            <input
              type="number"
              min={0}
              max={q.max}
              value={r[f.id] ?? ""}
              onChange={(e) => {
                const v = Math.min(q.max, Math.max(0, Math.round(Number(e.target.value) || 0)));
                setR((x) => (v ? { ...x, [f.id]: v } : Object.fromEntries(Object.entries(x).filter(([k]) => k !== f.id))));
              }}
              className="d-input !py-1 text-xs"
              aria-label={f.name}
            />
          ) : (
          <div className="flex gap-0.5" role="group" aria-label={f.name}>
            {Array.from({ length: q.max }, (_, i) => i + 1).map((v) => (
              <button
                key={v}
                onClick={() => setR((x) => (x[f.id] === v ? Object.fromEntries(Object.entries(x).filter(([k]) => k !== f.id)) : { ...x, [f.id]: v }))}
                className={cn("h-6 flex-1 rounded text-[10px] font-bold", (r[f.id] ?? 0) >= v ? "bg-[var(--d-gold)] text-white" : "bg-[var(--d-bg-2)] hover:bg-[var(--d-gold-soft)]")}
                data-testid={`mark-${f.id}-${v}`}
              >
                {v}
              </button>
            ))}
          </div>
          )}
        </div>
      ))}
      <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} placeholder="Any remarks?" className="d-input mt-1 min-h-[48px] text-sm" aria-label="Remark" data-testid="speech-marks-text" />
      <PointsRow value={pts} custom={custom} onPick={(v) => { setPts(v); setCustom(""); }} onCustom={(c) => { setCustom(c); setPts(0); }} />
      <div className="mt-2 flex gap-2">
        <button onClick={save} disabled={!any} className="d-btn d-btn-maroon d-btn-sm flex-1" data-testid="speech-marks-save">Save</button>
        <button onClick={onDone} className="d-btn d-btn-ghost d-btn-sm">Skip</button>
      </div>
    </div>
  );
}

/** Small "Remark" button for an unmoderated caucus: pick a delegation, write, save. */
export function UnmodRemarkButton({ ctx }: { ctx: string }) {
  const { state } = useR();
  const [pick, setPick] = useState(false);
  return pick ? (
    <div className="flex w-[260px] items-center gap-1">
      <SeatSearch
        autoFocus
        className="flex-1"
        placeholder="Remark on… (type a country)"
        options={presentSeats(state).map((x) => ({ id: x.id, name: x.name, iso: x.iso }))}
        onPick={(seat) => { setPick(false); openRemark({ seats: [seat], ctx }); }}
        below
      />
      <button aria-label="Cancel" onClick={() => setPick(false)} className="p-1 text-[var(--d-muted)]"><X size={14} /></button>
    </div>
  ) : (
    <button onClick={() => setPick(true)} className="d-btn d-btn-ghost d-btn-sm" data-testid="unmod-remark"><Plus size={13} /> Remark on a delegate</button>
  );
}
