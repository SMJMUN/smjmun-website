"use client";

import { useEffect, useRef, useState } from "react";
import { CalendarDays, Megaphone, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useIsModerator, useR } from "./ctx";
import { Popover } from "./ui";
import { knock } from "../_lib/sound";

const DISMISS_KEY = "smj-dais:announce-dismissed";

/** Organizer / Committee Head announcement ("Lunch in 10 minutes"), shown on every screen in the room. */
export function AnnounceBanner({ dark }: { dark?: boolean }) {
  const { state, actor, dispatch } = useR();
  const a = state.announce;
  const [dismissed, setDismissed] = useState<string | null>(() => {
    try {
      return sessionStorage.getItem(DISMISS_KEY);
    } catch {
      return null;
    }
  });
  const seen = useRef<string | null>(a?.id ?? null);
  useEffect(() => {
    if (a && seen.current !== a.id) {
      seen.current = a.id;
      try {
        knock(2);
      } catch {
        /* sound is optional */
      }
    }
  }, [a]);
  if (!a || dismissed === a.id) return null;
  const isChair = actor.kind === "chair";
  const acked = isChair && actor.kind === "chair" && (a.acks ?? []).some((x) => x.chair === actor.chair);
  return (
    <div role="status" data-testid="announce" className={cn("relative z-20 flex items-start gap-2.5 px-4 py-2.5 text-sm shadow-md d-fade", dark ? "bg-[var(--d-gold)] text-[var(--d-ink)]" : "bg-[var(--d-maroon)] text-white")}>
      <Megaphone size={17} className="mt-0.5 shrink-0" />
      <div className="min-w-0 flex-1">
        <div className="font-bold leading-snug">{a.text}</div>
        <div className="text-[10px] opacity-80">{a.from} · {new Date(a.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</div>
      </div>
      {isChair && (
        <button
          disabled={acked}
          data-testid="announce-ack"
          onClick={() => dispatch({ type: "announce.ack", id: a.id })}
          className="shrink-0 rounded-md bg-white px-2 py-1 text-[10px] font-bold text-[var(--d-maroon)] disabled:bg-white/20 disabled:text-white"
          title="Tell the Secretariat General you've seen this"
        >
          {acked ? "✓ Acknowledged" : "Got it"}
        </button>
      )}
      {isChair && (
        <button onClick={() => dispatch({ type: "announce.clear" })} className="shrink-0 rounded-md bg-white/15 px-2 py-1 text-[10px] font-bold hover:bg-white/25">Clear for everyone</button>
      )}
      <button
        aria-label="Hide announcement"
        onClick={() => {
          setDismissed(a.id);
          try {
            sessionStorage.setItem(DISMISS_KEY, a.id);
          } catch {
            /* ignore */
          }
        }}
        className="shrink-0 rounded-md p-1 hover:bg-white/15"
      >
        <X size={15} />
      </button>
    </div>
  );
}

/** "Day 2" chip — the moderator moves the committee to the next conference day. */
export function DayChip() {
  const { state, dispatch } = useR();
  const mod = useIsModerator();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const days = Array.from({ length: Math.max(4, state.day + 1) }, (_, i) => i + 1);
  return (
    <>
      <button
        ref={ref}
        onClick={() => mod && setOpen(!open)}
        title={mod ? "Change the conference day" : "Conference day"}
        data-testid="day-chip"
        className={cn("d-tool d-tool-sm !px-2", mod && "hover:!bg-[var(--d-paper)]")}
      >
        <CalendarDays size={12} /> Day {state.day}
      </button>
      <Popover open={open} onClose={() => setOpen(false)} anchor={ref} side="bottom" className="w-56 p-3">
        <div className="text-xs font-extrabold">Conference day</div>
        <p className="mt-0.5 text-[10px] text-[var(--d-muted)]">Speeches, motions and marks are recorded against the day, so the report shows Day 1 / Day 2 / Day 3 separately.</p>
        <div className="mt-2 grid grid-cols-4 gap-1">
          {days.map((d) => (
            <button
              key={d}
              data-testid={`day-${d}`}
              onClick={() => {
                const fresh = d > state.day && !state.segs.some((x) => x.day === d) && (state.phase === "live" || state.phase === "ended");
                if (d !== state.day && (d < state.day ? confirm(`Go back to Day ${d}? New activity will be recorded on Day ${d}.`) : !fresh || confirm(`Start Day ${d}? The roll call is taken again and motions still on the floor lapse.`))) dispatch({ type: "day.set", day: d });
                setOpen(false);
              }}
              className={cn("rounded-lg py-1.5 text-xs font-bold", d === state.day ? "bg-[var(--d-ink)] text-white" : "bg-[var(--d-bg-2)] hover:bg-[var(--d-gold-soft)]")}
            >
              {d}
            </button>
          ))}
        </div>
      </Popover>
    </>
  );
}
