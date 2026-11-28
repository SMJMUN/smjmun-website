"use client";

import { cn } from "@/lib/utils";
import { Badge, fmtClock, humanize } from "../../_components/ui";
import type { Live } from "../../_components/types";
import { remainingOf, useTick, type TimerData } from "./useLive";

export const MODE_LABEL: Record<string, string> = {
  IDLE: "Not in session",
  ROLL_CALL: "Roll call",
  GSL: "General Speakers' List",
  MODERATED_CAUCUS: "Moderated caucus",
  UNMODERATED_CAUCUS: "Unmoderated caucus",
  VOTING: "Voting procedure",
  SUSPENDED: "Session suspended",
};

export type TimerControl = (kind: "SPEAKER" | "CAUCUS", op: "start" | "pause" | "reset" | "add") => void;

export function Clock({
  t, serverNow, label, big, kind, onTimer, busy,
}: {
  t: TimerData | null;
  serverNow: () => number;
  label: string;
  big?: boolean;
  kind?: "SPEAKER" | "CAUCUS";
  /** When provided (Chair / Organizer), controls render directly under the clock. */
  onTimer?: TimerControl;
  busy?: string | null;
}) {
  useTick(t?.running ? 200 : 1000);
  const r = remainingOf(t, serverNow());
  const over = !!r && r.duration > 0 && r.remaining <= 0;
  const warn = !!r && !over && r.remaining <= 10000 && r.duration > 0;
  const pct = r && r.duration ? Math.max(0, Math.min(100, (r.remaining / r.duration) * 100)) : 0;
  return (
    <div className="min-w-0">
      <div className="mb-1 flex items-center gap-2 text-[10px] uppercase tracking-[0.24em] text-white/45">
        {label}
        {r?.running && <span className="size-1.5 animate-pulse rounded-full bg-emerald-400" />}
        {r && !r.running && r.elapsed > 0 && !over && <span className="text-amber-300">paused</span>}
      </div>
      <div
        className={cn(
          "font-[family-name:var(--font-playfair)] font-bold tabular-nums leading-none transition-colors",
          big ? "text-5xl sm:text-6xl" : "text-3xl",
          over ? "text-red-400" : warn ? "text-amber-300" : "text-white"
        )}
        aria-live="off"
      >
        {r ? (over ? `+${fmtClock(-r.remaining)}` : fmtClock(r.remaining)) : "—:—"}
      </div>
      {over && <div className="mt-1 text-xs font-semibold uppercase tracking-[0.18em] text-red-400">Time elapsed</div>}
      {r && r.duration > 0 && (
        <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/10">
          <div className={cn("h-full rounded-full", over ? "bg-red-500" : "bg-[#BB8B57]")} style={{ width: `${pct}%` }} />
        </div>
      )}
      {onTimer && kind && t && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {t.running ? (
            <TimerBtn primary onClick={() => onTimer(kind, "pause")} disabled={busy === `t-${kind}-pause`}>❚❚ Pause</TimerBtn>
          ) : (
            <TimerBtn primary onClick={() => onTimer(kind, "start")} disabled={!t.durationMs || busy === `t-${kind}-start`}>
              ▶ {t.elapsedMs > 0 ? "Resume" : "Start"}
            </TimerBtn>
          )}
          <TimerBtn onClick={() => onTimer(kind, "reset")} disabled={busy === `t-${kind}-reset`}>↺ Reset</TimerBtn>
          <TimerBtn onClick={() => onTimer(kind, "add")} disabled={busy === `t-${kind}-add`}>+30s</TimerBtn>
        </div>
      )}
    </div>
  );
}

function TimerBtn({ primary, className, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { primary?: boolean }) {
  return (
    <button
      {...p}
      className={cn(
        "h-8 rounded-[10px] px-3 text-xs font-medium transition disabled:opacity-40",
        primary ? "bg-[#BB8B57] text-[#0A0A0A] hover:bg-[#c99a66]" : "border border-white/15 text-white/75 hover:border-white/40 hover:text-white",
        className
      )}
    />
  );
}

/** Live panel shared by every role; the Chair also gets timer controls in place. */
export function LiveDisplay({ s, serverNow, onTimer, busy }: { s: Live; serverNow: () => number; onTimer?: TimerControl; busy?: string | null }) {
  const mode = s.committee.liveMode;
  const inCaucus = !!s.caucus;
  const current = inCaucus ? s.caucus!.current : s.gsl.current;
  const queue = inCaucus ? s.caucus!.queue : s.gsl.queue;
  return (
    <div className="overflow-hidden rounded-[24px] border border-white/[0.08] bg-gradient-to-br from-[#151515] to-[#0d0d0d]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] px-5 py-3">
        <div className="flex items-center gap-2">
          <span className={cn("size-2 rounded-full", s.session ? (mode === "SUSPENDED" ? "bg-amber-400" : "bg-emerald-400 animate-pulse") : "bg-white/25")} />
          <span className="text-sm font-medium text-white">{MODE_LABEL[mode]}</span>
          {s.session && <span className="text-xs text-white/40">· Session {s.session.number}{s.session.title ? ` — ${s.session.title}` : ""}</span>}
        </div>
        <span className="text-xs text-white/45">
          {s.attendanceSummary.present}/{s.attendanceSummary.total} present
        </span>
      </div>

      {s.committee.notice && (
        <div className="border-b border-[#BB8B57]/20 bg-[#BB8B57]/[0.07] px-5 py-2.5 text-sm text-[#e6c79f]">
          <span className="mr-2 text-[10px] font-semibold uppercase tracking-[0.2em] text-[#BB8B57]">Notice</span>
          {s.committee.notice}
        </div>
      )}

      {s.vote ? (
        <div className="px-5 py-6">
          <div className="text-[10px] uppercase tracking-[0.24em] text-[#BB8B57]">{humanize(s.vote.type)} vote · {humanize(s.vote.threshold)}</div>
          <div className="mt-1 font-[family-name:var(--font-playfair)] text-2xl font-bold text-white sm:text-3xl">{s.vote.title}</div>
          <div className="mt-3 text-sm text-white/60">
            {s.vote.castCount} of {s.vote.eligibleCount} eligible delegates have voted
            {s.vote.applyVeto && <Badge tone="red" className="ml-2">Veto applies</Badge>}
          </div>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10">
            <div className="h-full bg-[#BB8B57]" style={{ width: `${s.vote.eligibleCount ? (s.vote.castCount / s.vote.eligibleCount) * 100 : 0}%` }} />
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 px-5 py-6 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <div className="min-w-0">
            {inCaucus && (
              <div className="mb-3">
                <div className="text-[10px] uppercase tracking-[0.24em] text-[#BB8B57]">{s.caucus!.moderated ? "Moderated caucus topic" : "Unmoderated caucus"}</div>
                <div className="mt-0.5 text-lg text-white">{s.caucus!.topic || (s.caucus!.moderated ? "General discussion" : "Informal negotiation")}</div>
              </div>
            )}
            {(!inCaucus || s.caucus!.moderated) && (
              <>
                <div className="text-[10px] uppercase tracking-[0.24em] text-white/45">Has the floor</div>
                <div className="mt-1 truncate font-[family-name:var(--font-playfair)] text-3xl font-bold text-white sm:text-4xl">
                  {current ? current.label : <span className="text-white/30">—</span>}
                </div>
                <div className="mt-4 text-[10px] uppercase tracking-[0.24em] text-white/45">Up next</div>
                {queue.length ? (
                  <ol className="mt-1.5 flex flex-wrap gap-1.5">
                    {queue.slice(0, 8).map((q, i) => (
                      <li key={q.id} className="rounded-full border border-white/10 px-2.5 py-0.5 text-xs text-white/75">
                        <span className="mr-1 text-white/35">{i + 1}.</span>{q.label}
                      </li>
                    ))}
                    {queue.length > 8 && <li className="px-1 text-xs text-white/40">+{queue.length - 8} more</li>}
                  </ol>
                ) : (
                  <div className="mt-1 text-sm text-white/35">Speakers&apos; list is empty</div>
                )}
              </>
            )}
            {inCaucus && !s.caucus!.moderated && (
              <p className="text-sm text-white/55">Delegates may move freely to negotiate and draft. Proceedings resume when the caucus ends.</p>
            )}
          </div>
          <div className="grid grid-cols-2 gap-5 md:grid-cols-1">
            {(!inCaucus || s.caucus!.moderated) && (
              <Clock t={s.timers.SPEAKER} serverNow={serverNow} label="Speaker" big={!inCaucus} kind="SPEAKER" onTimer={onTimer} busy={busy} />
            )}
            {inCaucus && (
              <Clock t={s.timers.CAUCUS} serverNow={serverNow} label="Caucus" big={!s.caucus!.moderated} kind="CAUCUS" onTimer={onTimer} busy={busy} />
            )}
          </div>
        </div>
      )}

      {s.lastVote && !s.vote && (
        <div className="border-t border-white/[0.06] px-5 py-2.5 text-xs text-white/50">
          Last vote: <span className="text-white/80">{s.lastVote.title}</span> —{" "}
          <span className={s.lastVote.outcome === "PASSED" ? "text-emerald-300" : "text-red-300"}>{s.lastVote.outcome}</span> ({s.lastVote.yes}–{s.lastVote.no}–{s.lastVote.abstain})
        </div>
      )}
    </div>
  );
}
