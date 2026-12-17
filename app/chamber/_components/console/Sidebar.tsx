"use client";

import { useMemo, useRef, useState } from "react";
import { GripVertical, PanelLeftClose, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { byName, currentList, presentSeats } from "@/lib/dais/derive";
import { CommitteeIcon, Flag } from "../ui";
import { useIsModerator, useR } from "../ctx";
import { useT } from "../../_lib/i18n";
import { AddSeat, BulkAttendance, Counters, RollCallList } from "./RollCallList";
import { TopicEditor } from "./RollCallScreen";
import { openRemark } from "./FloorRemarks";

export function Sidebar({ width, onCollapse, rollcall }: { width: number; onCollapse: () => void; rollcall: boolean }) {
  const { state, dispatch } = useR();
  const t = useT();
  const mod = useIsModerator();
  const list = currentList(state);
  const f = state.floor;
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of state.log) if (e.t === "speech") m.set(e.seat, (m.get(e.seat) ?? 0) + 1);
    return m;
  }, [state.log]);
  const seatById = useMemo(() => new Map(state.seats.map((x) => [x.id, x])), [state.seats]);
  const present = useMemo(() => presentSeats(state), [state]);
  const queued = new Set([...(list?.queue ?? []), ...(list?.cur ? [list.cur.seat] : [])]);
  const rest = present.filter((x) => !queued.has(x.id));
  const absentCount = state.seats.length - present.length;

  const onSeatClick = (id: string) => {
    if (!mod) return;
    if (f.k === "cotw") dispatch({ type: "cotw.speaker", seat: id });
    else if (f.k === "unmod") openRemark({ seats: [id], ctx: `Unmoderated caucus${f.m.topic ? `: ${f.m.topic}` : ""}` });
    else if (f.k === "gsl" || f.k === "mod" || f.k === "tour") dispatch({ type: "q.add", seat: id });
    else if (f.k === "qa") dispatch({ type: "qa.ask", seat: id });
    else dispatch({ type: "q.add", seat: id, list: "gsl" });
  };

  // drag & drop reorder
  const drag = useRef<number | null>(null);
  const [over, setOver] = useState<number | null>(null);

  return (
    <aside className="d-side flex h-full flex-col" style={{ width }} data-tour="sidebar">
      <div className="border-b border-[var(--d-side-line)] p-3">
        <div className="flex items-start gap-2.5">
          <CommitteeIcon icon={state.committee.icon} size={40} />
          <div className="min-w-0 flex-1">
            <div className="truncate text-lg font-extrabold leading-tight">{state.committee.short}</div>
            <div className="truncate text-[10px] text-[var(--d-side-muted)]">{state.committee.full}</div>
            <TopicEditor />
          </div>
          <button onClick={onCollapse} aria-label="Collapse sidebar" title="Collapse sidebar" className="rounded-lg p-1 text-[var(--d-side-muted)] hover:bg-white/10 hover:text-white">
            <PanelLeftClose size={16} />
          </button>
        </div>
        <div className="mt-3 flex items-end justify-between gap-2">
          <Counters compact />
          <div className="w-[46%]"><AddSeat /></div>
        </div>
        {rollcall && <div className="mt-3"><BulkAttendance size="sm" /></div>}
      </div>

      <div className="d-scroll min-h-0 flex-1 overflow-y-auto p-2">
        {rollcall ? (
          <RollCallList compact />
        ) : (
          <>
            {list && (list.cur || list.queue.length > 0) && (
              <ul className="mb-2 space-y-0.5">
                {list.cur && (
                  <SeatRow
                    seat={seatById.get(list.cur.seat)}
                    count={counts.get(list.cur.seat) ?? 0}
                    label={list.cur.timer.at != null ? t("speaking") : t("readyToSpeak")}
                    active
                  />
                )}
                {list.queue.map((id, i) => (
                  <li
                    key={id + i}
                    draggable={mod}
                    onDragStart={() => (drag.current = i)}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setOver(i);
                    }}
                    onDragLeave={() => setOver(null)}
                    onDrop={() => {
                      if (drag.current != null && drag.current !== i) dispatch({ type: "q.move", from: drag.current, to: i });
                      drag.current = null;
                      setOver(null);
                    }}
                    className={cn("group d-side-row flex items-center gap-2 px-2 py-1.5", over === i && "ring-1 ring-[var(--d-gold)]")}
                  >
                    <span className="w-4 text-center text-[10px] font-bold text-[var(--d-side-muted)] tnum">{i + 1}</span>
                    <FlagWithCount seat={seatById.get(id)} count={counts.get(id) ?? 0} />
                    <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">{seatById.get(id)?.name}</span>
                    {list.pin === id && <span className="text-[8px] font-bold uppercase text-[var(--d-gold)]">Proposer</span>}
                    {mod && (
                      <>
                        <button aria-label="Remove from list" onClick={() => dispatch({ type: "q.remove", seat: id })} className="hidden rounded p-0.5 text-[var(--d-side-muted)] hover:text-white group-hover:block"><X size={12} /></button>
                        <GripVertical size={13} className="cursor-grab text-white/25" />
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {list && (list.cur || list.queue.length > 0) && rest.length > 0 && <div className="mx-2 my-2 border-t border-[var(--d-side-line)]" />}
            <ul className="space-y-0.5">
              {rest.map((x) => (
                <li key={x.id}>
                  <button
                    onClick={() => onSeatClick(x.id)}
                    disabled={!mod}
                    className={cn("d-side-row flex w-full items-center gap-2 px-2 py-1.5 text-left", f.k === "cotw" && f.cur === x.id && "bg-white/10")}
                    title={f.k === "cotw" ? `${x.name} has the floor` : `Add ${x.name} to the list`}
                  >
                    <span className="w-4" />
                    <FlagWithCount seat={x} count={counts.get(x.id) ?? 0} />
                    <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-[var(--d-side-text)]/90">{x.name}</span>
                    {x.observer && <span className="text-[8px] font-bold uppercase text-[var(--d-side-muted)]">Obs</span>}
                  </button>
                </li>
              ))}
            </ul>
            {absentCount > 0 && <p className="px-3 py-3 text-[10px] text-[var(--d-side-muted)]">{absentCount} absent — use Roll Call to mark them present.</p>}
            {state.seats.length > 0 && present.length === 0 && <p className="px-3 py-3 text-xs text-[var(--d-side-muted)]">Nobody is marked present.</p>}
          </>
        )}
      </div>
    </aside>
  );
}

function FlagWithCount({ seat, count }: { seat: { name: string; iso: string | null } | undefined; count: number }) {
  if (!seat) return null;
  return (
    <span className="relative">
      <Flag iso={seat.iso} name={seat.name} size={24} />
      {count > 0 && <span className="absolute -bottom-1 -right-1 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-[var(--d-gold)] px-0.5 text-[8px] font-black text-white ring-2 ring-[var(--d-side)]">{count}</span>}
    </span>
  );
}

function SeatRow({ seat, count, label, active }: { seat: { name: string; iso: string | null } | undefined; count: number; label: string; active?: boolean }) {
  if (!seat) return null;
  return (
    <li className={cn("flex items-center gap-2 rounded-xl px-2 py-2", active && "bg-[var(--d-gold)]/15 ring-1 ring-[var(--d-gold)]/40")}>
      <span className="w-4" />
      <FlagWithCount seat={seat} count={count} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-bold">{seat.name}</span>
        <span className="block text-[8px] font-bold uppercase tracking-wider text-[var(--d-gold)]">{label}</span>
      </span>
    </li>
  );
}

export function useSortedSeats() {
  const { state } = useR();
  return useMemo(() => [...state.seats].sort(byName), [state.seats]);
}
