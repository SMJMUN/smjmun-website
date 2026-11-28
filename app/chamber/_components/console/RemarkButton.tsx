"use client";

import { useMemo, useRef, useState } from "react";
import { NotebookPen } from "lucide-react";
import { cn } from "@/lib/utils";
import { seatName } from "@/lib/dais/derive";
import { Flag, Popover } from "../ui";
import { useR } from "../ctx";
import { toast } from "../../_lib/store";

const PTS = [-2, -1, 1, 2, 5];

/**
 * Moderator's remark on a speech: what was good or wrong ("answered the
 * yield well", "nothing on the agenda") plus points up or down, written in
 * one go while the room keeps moving. Works for the speaker now on the floor
 * and the last few who spoke, so the chair can write it right after "Next".
 * The remark is the chair's private note on that speech (records, report,
 * scoreboard history); the points go into the scoreboard as an adjustment.
 */
export function RemarkButton({ current }: { current: { seat: string; sp: string } | null }) {
  const { state, dispatch, actor } = useR();
  const ref = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [pts, setPts] = useState(0);
  const [custom, setCustom] = useState("");
  const chair = actor.kind === "chair" ? actor.chair : "";

  // the speaker on the floor + the last 4 finished speeches (newest first)
  const options = useMemo(() => {
    const out: { sp: string; seat: string; live: boolean }[] = [];
    if (current) out.push({ sp: current.sp, seat: current.seat, live: true });
    for (let i = state.log.length - 1; i >= 0 && out.length < 5; i--) {
      const e = state.log[i];
      if (e.t === "speech" && !out.some((o) => o.sp === e.id)) out.push({ sp: e.id, seat: e.seat, live: false });
    }
    return out;
  }, [current, state.log]);

  const sel = options.find((o) => o.sp === pick) ?? options[0] ?? null;
  const hasNote = (sp: string) => !!state.notes[sp]?.[chair]?.text;
  const adjSum = sel ? state.adj.filter((a) => a.seat === sel.seat).reduce((n, a) => n + a.pts, 0) : 0;

  function choose(sp: string) {
    setPick(sp);
    setText(state.notes[sp]?.[chair]?.text ?? "");
    setPts(0);
    setCustom("");
  }
  function openIt() {
    const first = options[0];
    if (first) {
      setPick(first.sp);
      setText(state.notes[first.sp]?.[chair]?.text ?? "");
    }
    setPts(0);
    setCustom("");
    setOpen(true);
  }
  function save() {
    if (!sel) return;
    const p = custom ? Number(custom) : pts;
    const actions: { type: string; [k: string]: unknown }[] = [{ type: "note.set", sp: sel.sp, text: text.trim() }];
    if (p) actions.push({ type: "score.adjust", seat: sel.seat, pts: p, reason: text.trim().slice(0, 200) || "Speech remark" });
    if (dispatch(actions as never)) {
      toast(`Saved for ${seatName(state, sel.seat)}${p ? ` · ${p > 0 ? "+" : ""}${p} pts` : ""}`);
      setOpen(false);
    }
  }

  return (
    <>
      <button ref={ref} onClick={openIt} disabled={!options.length} className="d-tool" data-on={open} aria-label="Remark and points" title="Remark and points on a speech" data-testid="remark-button">
        <NotebookPen size={15} />
        <span>Remark</span>
        {current && hasNote(current.sp) && <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-[var(--d-gold)]" />}
      </button>
      <Popover open={open} onClose={() => setOpen(false)} anchor={ref} className="w-[340px]">
        <div className="mb-2 flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider"><NotebookPen size={12} /> Remark & points</div>
        {sel && (
          <>
            <div className="mb-2 flex flex-wrap gap-1" role="group" aria-label="Which speech">
              {options.map((o) => (
                <button
                  key={o.sp}
                  onClick={() => choose(o.sp)}
                  className={cn("flex items-center gap-1.5 rounded-full border py-0.5 pl-0.5 pr-2 text-[11px] font-semibold", o.sp === sel.sp ? "border-[var(--d-ink)] bg-[var(--d-ink)] text-white" : "border-[var(--d-line)] bg-[var(--d-paper)]")}
                >
                  <Flag iso={state.seats.find((x) => x.id === o.seat)?.iso} name={seatName(state, o.seat)} size={18} />
                  {seatName(state, o.seat)}
                  {o.live && <span className="text-[8px] uppercase opacity-70">now</span>}
                  {hasNote(o.sp) && <span className="h-1.5 w-1.5 rounded-full bg-[var(--d-gold)]" />}
                </button>
              ))}
            </div>
            <textarea
              autoFocus
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={2000}
              placeholder="What did they say? e.g. Answered China's point well · Nothing on the agenda"
              className="d-input min-h-[78px] text-sm"
              aria-label="Remark"
              data-testid="remark-text"
            />
            <div className="mt-2 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[var(--d-muted)]">
              <span>Points</span>
              <span className="normal-case tracking-normal">adjusted so far: <b className={cn(adjSum > 0 ? "text-[var(--d-gold-2)]" : adjSum < 0 ? "text-[var(--d-maroon)]" : "text-[var(--d-ink)]")}>{adjSum > 0 ? "+" : ""}{adjSum}</b></span>
            </div>
            <div className="mt-1 flex items-center gap-1" role="group" aria-label="Points">
              {PTS.map((v) => (
                <button
                  key={v}
                  onClick={() => { setPts(pts === v ? 0 : v); setCustom(""); }}
                  className={cn("flex-1 rounded-lg py-1.5 text-xs font-bold", pts === v && !custom ? (v > 0 ? "bg-[var(--d-gold)] text-white" : "bg-[var(--d-maroon)] text-white") : "bg-[var(--d-bg-2)] hover:bg-[var(--d-gold-soft)]")}
                  data-testid={`remark-pts-${v}`}
                >
                  {v > 0 ? `+${v}` : v}
                </button>
              ))}
              <input value={custom} onChange={(e) => setCustom(e.target.value.replace(/[^\d-]/g, "").slice(0, 4))} placeholder="±" aria-label="Custom points" className="w-12 rounded-lg border border-[var(--d-line)] bg-[var(--d-paper)] py-1.5 text-center text-xs font-bold" />
            </div>
            <button onClick={save} disabled={!text.trim() && !pts && !custom} className="d-btn d-btn-maroon d-btn-sm mt-3 w-full" data-testid="remark-save">Save remark{pts || custom ? " & points" : ""}</button>
            <p className="mt-1.5 text-[10px] text-[var(--d-muted)]">Private to the Executive Board. Shows in the delegate’s record, the scoreboard history and the committee report.</p>
          </>
        )}
      </Popover>
    </>
  );
}
