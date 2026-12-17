"use client";

import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import { fmt, remaining, running } from "@/lib/dais/derive";
import type { RoomState, Timer } from "@/lib/dais/types";
import { useNow } from "../../_lib/store";
import { knock } from "../../_lib/sound";

export function TimeText({ t, className, onClick, title }: { t: Timer | null | undefined; className?: string; onClick?: () => void; title?: string }) {
  const now = useNow();
  if (!t) return null;
  const ms = remaining(t, now);
  const over = ms < 0;
  const Tag = onClick ? "button" : "span";
  return (
    <Tag onClick={onClick} title={title} className={cn("tnum font-black tracking-tight", over && "text-[var(--d-maroon)]", onClick && "cursor-pointer select-none", className)}>
      {fmt(Math.max(ms, over ? ms : 0))}
    </Tag>
  );
}

export function TimeBar({ t, className, total }: { t: Timer | null | undefined; className?: string; total?: number }) {
  const now = useNow();
  if (!t) return <div className={cn("h-1.5 rounded-full bg-[var(--d-line)]", className)} />;
  const dur = total ?? t.dur;
  const pct = dur > 0 ? Math.max(0, Math.min(1, remaining(t, now) / dur)) : 0;
  return (
    <div className={cn("h-1.5 overflow-hidden rounded-full bg-[var(--d-line)]", className)}>
      <div className={cn("h-full rounded-full transition-[width] duration-200 ease-linear", pct < 0.15 ? "bg-[var(--d-maroon)]" : "bg-[var(--d-gold)]")} style={{ width: `${pct * 100}%` }} />
    </div>
  );
}

/** The timer that matters right now (used for sounds). */
export function primaryTimer(s: RoomState): Timer | null {
  if (s.aside && running(s.aside.timer)) return s.aside.timer;
  if (s.vote?.phase === "rights") return s.vote.rights.timer;
  if (s.intro && s.intro.stage >= 0) return s.intro.timer;
  const f = s.floor;
  if (f.k === "gsl") return s.gsl.cur?.timer ?? null;
  if (f.k === "mod" || f.k === "tour") return f.list.cur?.timer ?? null;
  if (f.k === "unmod" || f.k === "cotw") return f.timer;
  if (f.k === "qa") return null;
  return f.timer ?? null;
}

/** Plays a knock when the running timer crosses the warning mark, and a double knock at 0:00. */
export function SoundWatcher({ state }: { state: RoomState }) {
  const now = useNow();
  const prev = useRef<{ ms: number; key: string } | null>(null);
  const t = primaryTimer(state);
  const enabled = state.settings.sound.gavel;
  const warn = state.settings.sound.knockAt * 1000;
  useEffect(() => {
    if (!t || !running(t)) {
      prev.current = null;
      return;
    }
    const key = `${t.dur}:${t.at}`;
    const ms = remaining(t, now);
    const p = prev.current;
    if (enabled && p && p.key.split(":")[0] === key.split(":")[0]) {
      if (warn > 0 && p.ms > warn && ms <= warn && ms > 0) knock(1);
      if (p.ms > 0 && ms <= 0) knock(2);
    }
    prev.current = { ms, key };
  }, [now, t, enabled, warn]);
  return null;
}
