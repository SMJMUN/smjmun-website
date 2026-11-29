"use client";

import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Gavel } from "lucide-react";
import { cn } from "@/lib/utils";
import { currentList, fmtSec } from "@/lib/dais/derive";
import type { LogEntry, Note } from "@/lib/dais/types";
import { Flag } from "../ui";
import { useR } from "../ctx";
import { TimeText } from "./timers";

const MODE_TAG: Record<string, string> = { gsl: "GSL", mod: "MOD", tour: "TOUR", cotw: "COTW", rtr: "RTR", yield: "YIELD", rights: "RIGHTS" };

export function CommenterView() {
  const { state, actor, dispatch } = useR();
  const chair = actor.kind === "chair" ? actor.chair : "";
  const list = currentList(state);
  const cur = list?.cur ?? null;
  const seats = useMemo(() => new Map(state.seats.map((x) => [x.id, x])), [state.seats]);
  const curSeat = cur ? seats.get(cur.seat) : null;
  const curRef = useRef<HTMLDivElement>(null);

  // last 40 speeches, grouped by segment, then the live one, then the queue
  const past = useMemo(() => state.log.filter((e): e is Extract<LogEntry, { t: "speech" }> => e.t === "speech").slice(-40), [state.log]);
  const segTitle = (id: string) => state.segs.find((s) => s.id === id)?.title ?? "";
  useEffect(() => {
    curRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [cur?.sp]);

  const mode = state.floor.k === "gsl" ? "gsl" : state.floor.k;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-4 border-b border-[var(--d-line)] px-5 py-3">
        {curSeat && cur ? (
          <>
            <Flag iso={curSeat.iso} name={curSeat.name} size={56} />
            <div>
              <div className="text-lg font-extrabold">{curSeat.name}</div>
              <div className="text-[10px] font-bold uppercase text-[var(--d-gold-2)]">{cur.timer.at != null ? "is speaking" : "Ready to speak"}</div>
              <TimeText t={cur.timer} className="text-3xl" />
            </div>
          </>
        ) : (
          <div className="text-sm text-[var(--d-muted)]">{state.floor.k === "gsl" ? "Nobody on the floor yet." : `${state.floor.k === "unmod" ? "Unmoderated caucus" : "Caucus"} in progress.`}</div>
        )}
        {list && list.queue.length > 0 && (
          <div className="ml-4">
            <div className="text-[9px] font-bold uppercase tracking-wider text-[var(--d-muted)]">Up next</div>
            <div className="mt-1 flex gap-2">
              {list.queue.slice(0, 6).map((id, i) => (
                <div key={id + i} className="flex w-12 flex-col items-center text-center">
                  <Flag iso={seats.get(id)?.iso} name={seats.get(id)?.name ?? ""} size={30} />
                  <span className="mt-0.5 line-clamp-1 text-[8px]">{seats.get(id)?.name}</span>
                </div>
              ))}
            </div>
          </div>
        )}
        <div className="ml-auto hidden items-center gap-1.5 rounded-full bg-[var(--d-gold-soft)] px-3 py-1 text-[10px] font-bold text-[var(--d-gold-2)] sm:flex"><Gavel size={11} /> Commenter view — notes are private to the Executive Board</div>
      </div>
      <div className="d-scroll min-h-0 flex-1 overflow-y-auto px-5 py-3">
        {past.length === 0 && !cur && <p className="py-10 text-center text-sm text-[var(--d-muted)]">Speeches appear here as delegates speak. Write a private note and rate each one.</p>}
        {past.map((e, i) => {
          const head = i === 0 || past[i - 1].seg !== e.seg ? segTitle(e.seg) : null;
          return (
            <div key={e.id}>
              {head && <div className="mb-1 mt-3 text-[9px] font-bold uppercase tracking-wider text-[var(--d-muted)]">{head}</div>}
              <SpeechRow sp={e.id} seatId={e.seat} tag={MODE_TAG[e.mode]} meta={fmtSec(Math.round(e.ms / 1000))} note={state.notes[e.id]?.[chair]} onSave={(p) => dispatch({ type: "note.set", sp: e.id, ...p })} />
            </div>
          );
        })}
        {cur && (
          <div ref={curRef}>
            <div className="mb-1 mt-3 text-[9px] font-bold uppercase tracking-wider text-[var(--d-maroon)]">Now</div>
            <SpeechRow live sp={cur.sp} seatId={cur.seat} tag={MODE_TAG[mode] ?? "GSL"} meta="" note={state.notes[cur.sp]?.[chair]} onSave={(p) => dispatch({ type: "note.set", sp: cur.sp, ...p })} />
          </div>
        )}
        {list?.queue.slice(0, 8).map((id, i) => (
          <div key={id + i} className="flex items-center gap-3 border-b border-[var(--d-line)] py-2 opacity-50">
            <Flag iso={seats.get(id)?.iso} name={seats.get(id)?.name ?? ""} size={20} />
            <span className="text-sm">{seats.get(id)?.name}</span>
            <span className="ml-auto text-[10px] text-[var(--d-muted)]">Up next</span>
          </div>
        ))}
      </div>
    </div>
  );
}

const SpeechRow = memo(function SpeechRow({ sp, seatId, tag, meta, note, onSave, live }: { sp: string; seatId: string; tag: string; meta: string; note: Note | undefined; onSave: (p: { text?: string; r?: Record<string, number> }) => void; live?: boolean }) {
  const { state } = useR();
  const seat = state.seats.find((x) => x.id === seatId);
  const q = state.settings.points.quality;
  const factors = q.on ? q.factors.filter((f) => f.on) : [];
  const [text, setText] = useState(note?.text ?? "");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirty = useRef(false);
  useEffect(() => {
    if (!dirty.current) setText(note?.text ?? "");
  }, [note?.text]);
  const change = (v: string) => {
    setText(v);
    dirty.current = true;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      onSave({ text: v });
      dirty.current = false;
    }, 600);
  };
  return (
    <div className={cn("grid gap-3 rounded-2xl border p-3 sm:grid-cols-[1fr_minmax(220px,0.9fr)]", live ? "border-[var(--d-gold)] bg-[var(--d-paper)] shadow-md" : "mb-1.5 border-[var(--d-line)] bg-[var(--d-paper)]/60")} data-sp={sp}>
      <div>
        <div className="flex items-center gap-2">
          <span className="rounded bg-[var(--d-bg-2)] px-1.5 py-0.5 text-[8px] font-black tracking-wider">{tag}</span>
          <Flag iso={seat?.iso} name={seat?.name ?? ""} size={20} />
          <span className="text-sm font-bold">{seat?.name}</span>
          {meta && <span className="ml-auto text-[10px] text-[var(--d-muted)] tnum">{meta}</span>}
        </div>
        <textarea
          value={text}
          onChange={(e) => change(e.target.value)}
          onBlur={() => {
            if (dirty.current) {
              if (timer.current) clearTimeout(timer.current);
              onSave({ text });
              dirty.current = false;
            }
          }}
          placeholder="Private note…"
          rows={live ? 3 : 1}
          className="mt-2 w-full resize-y rounded-lg border border-[var(--d-line)] bg-[var(--d-bg)] px-2.5 py-1.5 text-sm focus:border-[var(--d-gold)] focus:outline-none"
        />
      </div>
      {factors.length > 0 && (
        <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 self-center">
          {factors.map((f) => {
            const v = note?.r[f.id] ?? 0;
            return (
              <label key={f.id} className="block text-[10px]">
                <span className="flex justify-between"><span className="truncate">{f.name}</span><b className={v ? "text-[var(--d-ink)]" : "font-normal text-[var(--d-muted)]"}>{v ? `${v}/${q.max}` : "Not rated"}</b></span>
                <input type="range" min={0} max={q.max} value={v} onChange={(e) => onSave({ r: { [f.id]: Number(e.target.value) } })} className="h-3 w-full accent-[var(--d-maroon)]" aria-label={`${f.name} rating for ${seat?.name}`} />
              </label>
            );
          })}
        </div>
      )}
    </div>
  );
});
