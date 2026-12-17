"use client";

import { EmergencyStage } from "./NewMotions";
import { useMemo, useRef, useState } from "react";
import { Clock3, Coffee, Pause, Pencil, Play, RotateCcw, Square } from "lucide-react";
import { cn } from "@/lib/utils";
import { fmtSec, motionLabel, presentSeats, seatName } from "@/lib/dais/derive";
import { Flag, MinSec, Popover, SeatSearch } from "../ui";
import { useIsModerator, useR } from "../ctx";
import { useNow } from "../../_lib/store";
import { useT } from "../../_lib/i18n";
import { TimeBar, TimeText } from "./timers";
import { UnmodRemarkButton } from "./FloorRemarks";

export function ExtendPopover({ open, onClose, anchor }: { open: boolean; onClose: () => void; anchor: React.RefObject<HTMLElement | null> }) {
  const { dispatch } = useR();
  const [mins, setMins] = useState(5);
  const [custom, setCustom] = useState("");
  return (
    <Popover open={open} onClose={onClose} anchor={anchor} className="w-[230px]" align="center">
      <div className="mb-2 text-[10px] font-extrabold uppercase tracking-wider">Extend the caucus</div>
      <div className="grid grid-cols-2 gap-1.5">
        {[5, 10].map((m) => (
          <button key={m} onClick={() => { setMins(m); setCustom(""); }} className={cn("rounded-lg py-1.5 text-xs font-bold", mins === m && !custom ? "bg-[var(--d-ink)] text-white" : "bg-[var(--d-bg-2)]")}>{m}m</button>
        ))}
      </div>
      <input value={custom} onChange={(e) => setCustom(e.target.value.replace(/[^\d.]/g, ""))} placeholder="Custom minutes" className="d-input mt-2 !py-1.5 text-xs" />
      <button
        onClick={() => {
          const m = custom ? Number(custom) : mins;
          if (m > 0 && dispatch({ type: "caucus.extend", sec: Math.round(m * 60) })) onClose();
        }}
        className="d-btn d-btn-maroon d-btn-sm mt-2 w-full"
      >
        + Add
      </button>
    </Popover>
  );
}

/** Fix the motion that is already on the floor (name, topic, proposer, time). */
export function EditMotionButton({ small }: { small?: boolean }) {
  const { state, dispatch } = useR();
  const ref = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const f = state.floor;
  const m = f.k === "gsl" ? null : f.m;
  const [name, setName] = useState("");
  const [topic, setTopic] = useState("");
  const [by, setBy] = useState<string | null>(null);
  const [total, setTotal] = useState(0);
  if (!m) return null;
  const openIt = () => {
    setName(m.name);
    setTopic(m.topic);
    setBy(m.by);
    setTotal(m.total);
    setOpen(true);
  };
  const timed = f.k !== "tour";
  const save = () => {
    const a: Record<string, unknown> = { type: "caucus.edit", topic, by };
    if (m.type === "custom") a.name = name;
    if (timed) a.total = total;
    if (dispatch(a as never)) setOpen(false);
  };
  return (
    <>
      <button ref={ref} onClick={openIt} className={small ? "d-tool d-tool-sm !px-3" : "d-tool !px-4"} data-on={open} data-testid="motion-edit">
        <Pencil size={small ? 12 : 14} /><span>Edit</span>
      </button>
      <Popover open={open} onClose={() => setOpen(false)} anchor={ref} className="w-[300px]" align="center">
        <div className="mb-2 text-[10px] font-extrabold uppercase tracking-wider">Edit this motion</div>
        {m.type === "custom" && (
          <>
            <label className="d-label">Motion name</label>
            <input className="d-input mb-2 !py-1.5 text-sm" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
          </>
        )}
        {m.type !== "custom" && m.type !== "suspend" && (
          <>
            <label className="d-label">Agenda</label>
            <input className="d-input mb-2 !py-1.5 text-sm" value={topic} maxLength={160} onChange={(e) => setTopic(e.target.value)} />
          </>
        )}
        <label className="d-label">Proposed by</label>
        {by ? (
          <div className="mb-2 flex items-center gap-2 rounded-xl border border-[var(--d-line)] bg-[var(--d-bg-2)] px-2.5 py-1.5">
            <span className="flex-1 text-sm font-semibold">{seatName(state, by)}</span>
            <button onClick={() => setBy(null)} className="text-[10px] font-bold text-[var(--d-muted)] hover:text-[var(--d-ink)]">CHANGE</button>
          </div>
        ) : (
          <div className="mb-2"><SeatSearch placeholder="Type country name…" options={presentSeats(state).map((x) => ({ id: x.id, name: x.name, iso: x.iso }))} onPick={(id) => setBy(id)} below /></div>
        )}
        {timed && (
          <>
            <label className="d-label">{f.k === "custom" || f.k === "suspend" ? "Time (0 = no clock)" : "Total time"}</label>
            <MinSec value={total} onChange={setTotal} />
          </>
        )}
        <button onClick={save} className="d-btn d-btn-maroon d-btn-sm mt-3 w-full">Save</button>
      </Popover>
    </>
  );
}

function ClockControls({ running }: { running: boolean }) {
  const { dispatch } = useR();
  const t = useT();
  const ref = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <div className="d-deck flex flex-wrap items-center gap-2" data-tour="controls">
      <button aria-label="Reset clock" title="Reset clock" onClick={() => dispatch({ type: "clock.reset" })} className="d-btn d-btn-ghost h-12 !px-3"><RotateCcw size={15} /></button>
      <button onClick={() => dispatch({ type: running ? "clock.pause" : "clock.start" })} className={cn("d-btn d-btn-lg h-12 min-w-[130px]", running ? "d-btn-gold" : "d-btn-maroon")}>
        {running ? <Pause size={15} /> : <Play size={15} />} {running ? t("pause") : t("start")}
      </button>
      <div className="d-tray" role="group" aria-label="Caucus">
        <button ref={ref} onClick={() => setOpen(true)} className="d-tool !px-4" data-on={open}><Clock3 size={15} /><span>{t("extend")}</span></button>
        <EditMotionButton />
        <button onClick={() => dispatch({ type: "caucus.end" })} className="d-tool !px-4 !text-[var(--d-maroon)]"><Square size={14} /><span>{t("endCaucus")}</span></button>
      </div>
      <ExtendPopover open={open} onClose={() => setOpen(false)} anchor={ref} />
    </div>
  );
}

function Label({ title, by }: { title: string; by: string | null }) {
  const { state } = useR();
  const t = useT();
  const seat = by ? state.seats.find((x) => x.id === by) : null;
  return (
    <div className="max-w-[180px]">
      <div className="text-lg font-black uppercase leading-tight tracking-tight">{title}</div>
      {seat && (
        <div className="mt-1 flex items-center gap-1.5 text-[11px] text-[var(--d-muted)]">
          {t("raisedBy")} <Flag iso={seat.iso} name={seat.name} size={14} /> <b className="text-[var(--d-ink)]">{seat.name}</b>
        </div>
      )}
    </div>
  );
}

export function UnmodStage() {
  const { state } = useR();
  const mod = useIsModerator();
  const f = state.floor;
  if (f.k !== "unmod") return null;
  const run = f.timer.at != null;
  return (
    <div className="relative flex h-full flex-col items-center justify-center px-6">
      <div className="absolute left-6 top-1/2 hidden -translate-y-1/2 lg:block"><Label title={motionLabel(state, f.m)} by={f.m.by} /></div>
      <div className="mb-2 lg:hidden"><Label title={motionLabel(state, f.m)} by={f.m.by} /></div>
      {f.m.topic && <div className="mb-2 text-sm font-semibold text-[var(--d-muted)]">{f.m.topic}</div>}
      <TimeText t={f.timer} className="text-[22vw] leading-none sm:text-[150px]" />
      <TimeBar t={f.timer} className="mt-3 w-[min(420px,80%)]" />
      {mod && <div className="mt-6"><ClockControls running={run} /></div>}
      {mod && (
        <div className="mt-4 flex flex-col items-center gap-1">
          <UnmodRemarkButton ctx={`Unmoderated caucus${f.m.topic ? `: ${f.m.topic}` : ""}`} />
          <p className="text-[10px] text-[var(--d-muted)]">Tip: click a delegation in the sidebar to write a remark.</p>
        </div>
      )}
    </div>
  );
}

export function CotwStage() {
  const { state, dispatch } = useR();
  const mod = useIsModerator();
  const now = useNow();
  const f = state.floor;
  const present = useMemo(() => presentSeats(state), [state]);
  if (f.k !== "cotw") return null;
  const run = f.timer.at != null;
  const spoke = (id: string) => (f.spoke[id] ?? 0) + (f.cur === id && f.curAt != null ? now - f.curAt : 0);
  return (
    <div className="relative flex h-full min-h-0 flex-col items-center px-4 pt-6">
      <div className="absolute left-6 top-1/2 hidden -translate-y-1/2 xl:block"><Label title={motionLabel(state, f.m)} by={f.m.by} /></div>
      <div className="mb-1 xl:hidden"><Label title={motionLabel(state, f.m)} by={f.m.by} /></div>
      {state.settings.motions.cotwTimer && <TimeText t={f.timer} className="text-[18vw] leading-none sm:text-[110px]" />}
      {state.settings.motions.cotwTimer && <TimeBar t={f.timer} className="mt-2 w-[min(380px,80%)]" />}
      <div className="mt-4 w-full max-w-[760px] rounded-2xl border border-[var(--d-line)] bg-[var(--d-paper)] p-3">
        <div className="mb-2 text-center text-[11px] text-[var(--d-muted)]">
          {f.cur ? <>Speaking: <b className="text-[var(--d-ink)]">{seatName(state, f.cur)}</b></> : mod ? "Tap the delegation that has the floor — their speaking time is tracked." : "Nobody has the floor"}
        </div>
        <div className="d-scroll grid max-h-[38vh] grid-cols-4 gap-1 overflow-y-auto sm:grid-cols-6 md:grid-cols-8">
          {present.map((x) => {
            const ms = spoke(x.id);
            const on = f.cur === x.id;
            return (
              <button
                key={x.id}
                disabled={!mod}
                data-testid={`cotw-${x.name}`}
                aria-pressed={on}
                onClick={() => dispatch({ type: "cotw.speaker", seat: on ? null : x.id })}
                className={cn("flex flex-col items-center rounded-xl p-1.5 transition", on ? "bg-[var(--d-gold-soft)] ring-2 ring-[var(--d-gold)]" : "hover:bg-[var(--d-bg)]")}
              >
                <Flag iso={x.iso} name={x.name} size={34} className={on ? "d-live-ring" : ""} />
                <span className="mt-1 line-clamp-1 w-full text-center text-[9px] font-semibold">{x.name}</span>
                {ms >= 1000 && <span className="text-[9px] font-bold text-[var(--d-gold-2)] tnum">{fmtSec(Math.round(ms / 1000))}</span>}
              </button>
            );
          })}
        </div>
      </div>
      {mod && <div className="my-5"><ClockControls running={run} /></div>}
    </div>
  );
}

export function NoticeStage() {
  const { state, dispatch } = useR();
  const mod = useIsModerator();
  const t = useT();
  const f = state.floor;
  if (f.k !== "custom" && f.k !== "suspend") return null;
  if (f.m.type === "emergency") return <EmergencyStage />;
  const run = !!f.timer && f.timer.at != null;
  return (
    <div className="flex h-full flex-col items-center justify-center px-6 text-center">
      {f.k === "suspend" && <Coffee size={42} className="mb-3 text-[var(--d-gold-2)]" />}
      <div className="text-[11px] font-bold uppercase tracking-[0.2em] text-[var(--d-gold-2)]">{f.k === "suspend" ? "Motion passed" : "Motion passed"}</div>
      <h2 className="mt-2 max-w-2xl text-4xl font-extrabold tracking-tight sm:text-5xl">{f.k === "suspend" ? t("suspended") : motionLabel(state, f.m)}</h2>
      {f.m.topic && <p className="mt-2 text-[var(--d-muted)]">{f.m.topic}</p>}
      {f.m.by && <p className="mt-1 text-sm text-[var(--d-muted)]">{t("raisedBy")} <b className="text-[var(--d-ink)]">{seatName(state, f.m.by)}</b></p>}
      {f.timer && (
        <>
          <TimeText t={f.timer} className="mt-4 text-8xl" />
          <TimeBar t={f.timer} className="mt-2 w-[min(380px,80%)]" />
        </>
      )}
      {mod && (
        <div className="mt-6 flex gap-2">
          {f.timer && (
            <button onClick={() => dispatch({ type: run ? "clock.pause" : "clock.start" })} className="d-btn d-btn-maroon d-btn-lg">
              {run ? <Pause size={15} /> : <Play size={15} />} {run ? t("pause") : t("start")}
            </button>
          )}
          <div className="d-tray"><EditMotionButton /></div>
          <button onClick={() => dispatch({ type: "caucus.end" })} className="d-btn d-btn-ink d-btn-lg">{f.k === "suspend" ? "Resume session" : "Back to the speakers' list"}</button>
        </div>
      )}
    </div>
  );
}
