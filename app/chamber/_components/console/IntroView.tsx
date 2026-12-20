"use client";

import { useState } from "react";
import { ArrowLeft, BookOpen, Check, ChevronLeft, ChevronRight, FileText, Maximize2, Minimize2, Minus, Pause, Play, Plus, Presentation, MessagesSquare, RotateCcw, SkipForward } from "lucide-react";
import { cn } from "@/lib/utils";
import { seatName } from "@/lib/dais/derive";
import { Flag } from "../ui";
import { useIsModerator, useR } from "../ctx";
import { serverNow } from "../../_lib/store";
import { fileUrl } from "./DocumentsModal";
import { TimeBar, TimeText } from "./timers";

const STAGES = [
  { name: "Reading time", short: "Reading", icon: BookOpen, hint: "Delegates read the document" },
  { name: "Presentation", short: "Presentation", icon: Presentation, hint: "Sponsors present the document" },
  { name: "Q&A", short: "Q&A", icon: MessagesSquare, hint: "Questions from delegates" },
];

export function embedFor(link: string | null): string | null {
  if (!link) return null;
  const m = link.match(/docs\.google\.com\/(document|presentation|spreadsheets)\/d\/([\w-]+)/);
  if (m) return `https://docs.google.com/${m[1]}/d/${m[2]}/preview`;
  return null;
}

export function DocViewer({ className }: { className?: string }) {
  const { state, code, seat } = useR();
  const intro = state.intro;
  const doc = intro ? state.docs.find((d) => d.id === intro.doc) : null;
  if (!doc) return null;
  const src = doc.file ? fileUrl(code, seat.token, doc.file.id) + "#view=FitH" : embedFor(doc.link);
  return (
    <div className={cn("overflow-hidden rounded-2xl border border-[var(--d-line)] bg-white shadow-inner", className)}>
      {src ? (
        <iframe src={src} title={doc.title} className="h-full w-full" />
      ) : (
        <div className="flex h-full flex-col items-center justify-center p-8 text-center text-[var(--d-muted)]">
          <FileText size={40} />
          <p className="mt-2 font-bold text-[var(--d-ink)]">{doc.code} · {doc.title}</p>
          {doc.link ? (
            <a href={doc.link} target="_blank" rel="noreferrer noopener" className="mt-2 text-sm font-semibold text-[var(--d-maroon)] underline">Open the shared document</a>
          ) : (
            <p className="mt-1 text-xs">No PDF was attached.</p>
          )}
        </div>
      )}
    </div>
  );
}

export function IntroView() {
  const { state, dispatch } = useR();
  const mod = useIsModerator();
  const intro = state.intro!;
  const doc = state.docs.find((d) => d.id === intro.doc);
  const mins = intro.mins;
  if (!doc) return null;
  const total = mins.reduce((a, b) => a + b, 0);
  const setStage = (i: number, v: number) => {
    const next = [...mins] as [number, number, number];
    next[i] = Math.max(0, Math.min(120, v));
    dispatch({ type: "intro.plan", mins: next });
  };

  if (intro.stage < 0) {
    const ends = new Date(serverNow() + total * 60_000);
    return (
      <div className="grid h-full min-h-0 gap-4 p-4 lg:grid-cols-[1.3fr_1fr]">
        <DocViewer className="min-h-[50vh] lg:min-h-0" />
        <div className="d-scroll flex min-h-0 flex-col overflow-y-auto">
          <button onClick={() => dispatch({ type: "intro.close" })} className="mb-2 inline-flex items-center gap-1 self-start text-[10px] font-bold uppercase tracking-wider text-[var(--d-muted)] hover:text-[var(--d-ink)]"><ArrowLeft size={12} /> Order of proceedings</button>
          <div className="flex items-center gap-2">
            <span className="rounded-md bg-[var(--d-ink)] px-1.5 py-0.5 text-[10px] font-bold text-white">{doc.code}</span>
            <span className="text-[11px] text-[var(--d-muted)]">{state.settings.docs[doc.kind].one}</span>
          </div>
          <h2 className="mt-1 text-2xl font-extrabold tracking-tight">{doc.title}</h2>
          <div className="mt-4 space-y-2">
            {STAGES.map((s, i) => (
              <div key={s.name} className="rounded-2xl border border-[var(--d-line)] bg-[var(--d-paper)] p-3">
                <div className="flex items-center gap-3">
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--d-bg-2)]"><s.icon size={16} /></span>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-bold">{s.name}</div>
                    <div className="text-[11px] text-[var(--d-muted)]">{mins[i] ? s.hint : "Skipped"}</div>
                  </div>
                  {mod && <button aria-label="Less" onClick={() => setStage(i, mins[i] - 1)} className="rounded-lg border border-[var(--d-line)] p-1"><Minus size={12} /></button>}
                  <span className="w-12 text-center text-2xl font-black tnum">{mins[i]}<span className="text-[10px] font-semibold text-[var(--d-muted)]">min</span></span>
                  {mod && <button aria-label="More" onClick={() => setStage(i, mins[i] + 1)} className="rounded-lg border border-[var(--d-line)] p-1"><Plus size={12} /></button>}
                </div>
                {mod && (
                  <div className="mt-2 flex justify-end gap-1">
                    {[0, 2, 5, 10].map((v) => (
                      <button key={v} onClick={() => setStage(i, v)} className={cn("rounded-full px-2.5 py-0.5 text-[10px] font-bold", mins[i] === v ? "bg-[var(--d-ink)] text-white" : "bg-[var(--d-bg-2)] text-[var(--d-muted)]")}>{v}</button>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className="mt-3 rounded-2xl border border-[var(--d-line)] bg-[var(--d-paper)] p-3">
            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[var(--d-muted)]">Floor time <span className="text-xl font-black text-[var(--d-ink)] tnum">{total}<span className="text-[10px]">min</span></span></div>
            <div className="mt-2 flex h-1.5 overflow-hidden rounded-full bg-[var(--d-line)]">
              {mins.map((m, i) => (
                <div key={i} className={["bg-[var(--d-gold)]", "bg-[var(--d-maroon)]", "bg-[var(--d-ink)]"][i]} style={{ width: total ? `${(m / total) * 100}%` : 0 }} />
              ))}
            </div>
            <p className="mt-2 text-[11px] text-[var(--d-muted)]">
              {total ? `Ends about ${ends.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}. ${doc.kind === "dr" ? "Goes to vote after the last stage." : ""}` : "Every stage is at 0, so the paper is introduced now."}
            </p>
          </div>
          {mod && (
            <div className="mt-4 flex items-center gap-3">
              <button onClick={() => dispatch({ type: "intro.begin" })} className="d-btn d-btn-maroon d-btn-lg flex-1"><Check size={15} /> Begin the introduction</button>
              <button onClick={() => dispatch({ type: "intro.finish" })} className="text-xs font-semibold text-[var(--d-muted)] hover:text-[var(--d-ink)]"><SkipForward size={12} className="mr-1 inline" />Skip the timers</button>
            </div>
          )}
        </div>
      </div>
    );
  }

  return <IntroRunning />;
}

function IntroRunning() {
  const { state, dispatch } = useR();
  const mod = useIsModerator();
  const intro = state.intro!;
  const doc = state.docs.find((d) => d.id === intro.doc)!;
  const [big, setBig] = useState(true);
  const run = intro.timer.at != null;
  const stage = STAGES[intro.stage];
  const nextStage = intro.mins.findIndex((m, i) => i > intro.stage && m > 0);
  const prevStage = [...intro.mins.keys()].reverse().find((i) => i < intro.stage && intro.mins[i] > 0);
  return (
    <div className="relative flex h-full min-h-0 flex-col p-3">
      <div className="mb-2 flex flex-wrap items-center justify-center gap-1.5">
        {STAGES.map((s, i) =>
          intro.mins[i] > 0 ? (
            <button
              key={s.name}
              disabled={!mod}
              onClick={() => dispatch({ type: "intro.stage", i })}
              className={cn("flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold", i === intro.stage ? "bg-[var(--d-gold)] text-white" : i < intro.stage ? "bg-[var(--d-ink)] text-white/70" : "bg-[var(--d-paper)] text-[var(--d-muted)] ring-1 ring-[var(--d-line)]")}
            >
              <span className="flex h-4 w-4 items-center justify-center rounded-full bg-white/25 text-[9px]">{i + 1}</span> {s.short} <span className="opacity-70">{intro.mins[i]} min</span>
            </button>
          ) : null
        )}
        {mod && <button onClick={() => dispatch({ type: "intro.finish" })} className="flex items-center gap-1 rounded-full bg-[var(--d-maroon)] px-3 py-1 text-[11px] font-bold text-white"><Check size={11} /> Finish</button>}
      </div>
      <DocViewer className="min-h-0 flex-1" />
      <div className={cn("d-pop absolute right-6 top-14 z-10 rounded-2xl border border-[var(--d-line)] bg-[var(--d-paper)] p-3 shadow-2xl transition-all", big ? "w-[300px]" : "w-[200px]")}>
        <div className="flex items-center gap-2">
          <span className={cn("h-2 w-2 rounded-full", run ? "bg-[var(--d-maroon)] animate-pulse" : "bg-[var(--d-line-2)]")} />
          <span className="text-[10px] font-extrabold uppercase tracking-wider">{stage?.name}</span>
          <span className="ml-auto flex -space-x-1">
            {doc.sponsors.slice(0, 4).map((s) => <Flag key={s} iso={state.seats.find((x) => x.id === s)?.iso} name={seatName(state, s)} size={16} ring />)}
          </span>
          <button aria-label={big ? "Shrink" : "Enlarge"} onClick={() => setBig(!big)} className="text-[var(--d-muted)]">{big ? <Minimize2 size={12} /> : <Maximize2 size={12} />}</button>
        </div>
        <div className="text-center"><TimeText t={intro.timer} className={big ? "text-6xl" : "text-4xl"} onClick={mod ? () => dispatch({ type: "intro.clock", op: "toggle" }) : undefined} /></div>
        <TimeBar t={intro.timer} />
        {mod && (
          <>
            {big && (
              <div className="mt-2 flex justify-center gap-1">
                <button onClick={() => dispatch({ type: "intro.clock", op: "add", sec: 30 })} className="rounded-full bg-[var(--d-gold-soft)] px-2.5 py-0.5 text-[10px] font-bold text-[var(--d-gold-2)]">+30 s</button>
                <button onClick={() => dispatch({ type: "intro.clock", op: "add", sec: 60 })} className="rounded-full bg-[var(--d-gold-soft)] px-2.5 py-0.5 text-[10px] font-bold text-[var(--d-gold-2)]">+1 min</button>
                <button onClick={() => { const v = Number(prompt("Add or remove seconds (e.g. 45 or -30)") ?? 0); if (v) dispatch({ type: "intro.clock", op: "add", sec: v }); }} className="rounded-full bg-[var(--d-gold-soft)] px-2.5 py-0.5 text-[10px] font-bold text-[var(--d-gold-2)]">Custom</button>
              </div>
            )}
            <div className="mt-2 flex items-center gap-1.5">
              <button aria-label="Previous stage" disabled={prevStage == null} onClick={() => prevStage != null && dispatch({ type: "intro.stage", i: prevStage })} className="rounded-lg p-1.5 hover:bg-[var(--d-bg-2)] disabled:opacity-30"><ChevronLeft size={15} /></button>
              <button aria-label="Reset" onClick={() => dispatch({ type: "intro.clock", op: "reset" })} className="rounded-lg p-1.5 hover:bg-[var(--d-bg-2)]"><RotateCcw size={14} /></button>
              <button onClick={() => dispatch({ type: "intro.clock", op: "toggle" })} className="d-btn d-btn-maroon d-btn-sm flex-1">{run ? <Pause size={12} /> : <Play size={12} />}{run ? "Pause" : "Start"}</button>
              <button aria-label="Next stage" onClick={() => (nextStage >= 0 ? dispatch({ type: "intro.stage", i: nextStage }) : dispatch({ type: "intro.finish" }))} className="rounded-lg p-1.5 hover:bg-[var(--d-bg-2)]"><ChevronRight size={15} /></button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
