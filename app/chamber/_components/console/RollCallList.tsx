"use client";

import { memo, useMemo, useState } from "react";
import { Binoculars, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { byName, counts, censureOf } from "@/lib/dais/derive";
import { uid } from "@/lib/dais/engine";
import type { Att, Seat } from "@/lib/dais/types";
import { Flag } from "../ui";
import { useR } from "../ctx";

export function Counters({ dark = true, compact }: { dark?: boolean; compact?: boolean }) {
  const { state } = useR();
  const c = counts(state);
  const items = [
    ["Present", c.present, "Delegations present (P or P+V)"],
    ["2/3", c.twoThirds, "Votes needed for a two-thirds majority"],
    ["½+1", c.simple, "Votes needed for a simple majority"],
  ] as const;
  return (
    <div className="flex gap-2" data-tour="quorum">
      {items.map(([label, n, title]) => (
        <div key={label} title={title} className="flex flex-col items-center">
          <span className={cn("text-[9px] font-bold uppercase tracking-wider", dark ? "text-[var(--d-side-muted)]" : "text-[var(--d-muted)]")}>{label}</span>
          <span
            className={cn(
              "mt-0.5 flex items-center justify-center rounded-full font-black tnum",
              compact ? "h-7 min-w-7 px-1 text-[12px]" : "h-9 min-w-9 px-1.5 text-sm",
              dark ? "border border-[var(--d-gold)]/60 text-[var(--d-gold)]" : "border border-[var(--d-gold)] text-[var(--d-gold-2)]"
            )}
          >
            {n}
          </span>
        </div>
      ))}
    </div>
  );
}

export function AddSeat({ dark = true }: { dark?: boolean }) {
  const { dispatch } = useR();
  const [v, setV] = useState("");
  const add = () => {
    const n = v.trim();
    if (!n) return;
    if (dispatch({ type: "seats.add", seats: [{ id: uid("s"), name: n }] })) setV("");
  };
  return (
    <div className={cn("flex items-center gap-1 rounded-xl px-2", dark ? "bg-white/5 ring-1 ring-white/10 focus-within:ring-[var(--d-gold)]" : "border border-[var(--d-line)] bg-[var(--d-paper)]")}>
      <Plus size={13} className={dark ? "text-[var(--d-side-muted)]" : "text-[var(--d-muted)]"} />
      <input
        value={v}
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && add()}
        placeholder="Add a seat"
        aria-label="Add a seat"
        className={cn("w-full bg-transparent py-1.5 text-xs focus:outline-none", dark ? "text-white placeholder:text-[var(--d-side-muted)]" : "")}
      />
    </div>
  );
}

export function BulkAttendance({ size = "md" }: { size?: "sm" | "md" }) {
  const { dispatch } = useR();
  const cls = size === "sm" ? "py-1.5 text-[10px]" : "py-2.5 text-[11px]";
  return (
    <div className="grid grid-cols-3 gap-1.5">
      <button onClick={() => dispatch({ type: "att.all", v: "A" })} className={cn("rounded-lg bg-[var(--d-maroon)]/25 font-extrabold uppercase tracking-wider text-[#f3b9b6] ring-1 ring-[var(--d-maroon)]/60 hover:bg-[var(--d-maroon)]/40", cls)}>Clear all</button>
      <button onClick={() => dispatch({ type: "att.all", v: "P" })} className={cn("rounded-lg bg-white/10 font-extrabold uppercase tracking-wider text-white ring-1 ring-white/15 hover:bg-white/15", cls)}>All present</button>
      <button onClick={() => dispatch({ type: "att.all", v: "PV" })} className={cn("rounded-lg bg-[var(--d-gold)]/20 font-extrabold uppercase tracking-wider text-[var(--d-gold)] ring-1 ring-[var(--d-gold)]/50 hover:bg-[var(--d-gold)]/30", cls)}>All P+V</button>
    </div>
  );
}

export const AttSwitch = memo(function AttSwitch({ seat, value, onSet }: { seat: Seat; value: Att | undefined; onSet: (v: Att) => void }) {
  const opts: Att[] = seat.observer ? ["A", "P"] : ["A", "P", "PV"];
  return (
    <div className="d-att" role="radiogroup" aria-label={`${seat.name} attendance`}>
      {opts.map((o) => (
        <button key={o} role="radio" aria-checked={value === o} data-on={value === o ? o : undefined} onClick={() => onSet(o)} title={o === "A" ? "Absent" : o === "P" ? "Present" : "Present and voting"}>
          {o === "PV" ? "PV" : o}
        </button>
      ))}
    </div>
  );
});

/** Full roll-call list (roll call screen, sidebar Roll Call tab, voting roll call). */
export function RollCallList({ compact }: { compact?: boolean }) {
  const { state, dispatch } = useR();
  const seats = useMemo(() => [...state.seats].sort(byName), [state.seats]);
  return (
    <ul className="space-y-1">
      {seats.map((x) => (
        <li key={x.id} className={cn("d-side-row flex items-center gap-2.5", compact ? "px-2 py-1.5" : "px-3 py-2")}>
          <Flag iso={x.iso} name={x.name} size={compact ? 22 : 30} />
          <span className={cn("min-w-0 flex-1 truncate font-semibold", compact ? "text-[12px]" : "text-[15px]")}>{x.name}</span>
          {censureOf(state, x.id) && <span className="rounded bg-[var(--d-maroon)] px-1 text-[8px] font-bold uppercase text-white" title="Censured: not on the floor">Censured</span>}
          <button
            onClick={() => dispatch({ type: "seat.observer", id: x.id, on: !x.observer })}
            title={x.observer ? "Observer — click to make a full member" : "Make observer"}
            aria-label={`${x.name} observer status`}
            className={cn("flex flex-col items-center rounded-lg px-1 py-0.5 transition", x.observer ? "text-[var(--d-gold)]" : "text-white/20 hover:text-white/50")}
          >
            <Binoculars size={compact ? 13 : 15} />
            {x.observer && !compact && <span className="text-[7px] font-bold uppercase">Observer</span>}
          </button>
          <AttSwitch seat={x} value={state.att[x.id]} onSet={(v) => dispatch({ type: "att.set", id: x.id, v })} />
        </li>
      ))}
    </ul>
  );
}
