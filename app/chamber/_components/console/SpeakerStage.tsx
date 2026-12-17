"use client";

import { useMemo, useRef, useState } from "react";
import { Clock3, CornerUpRight, MessageSquareReply, Pause, Play, RotateCcw, SkipForward, Users, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { fmt, fmtSec, GOV_NAMES, modRoom, motionLabel, presentSeats, remaining, seatName, YIELD_NAMES, type YieldLog } from "@/lib/dais/derive";
import type { Motion, SpeakerList, YieldKind } from "@/lib/dais/types";
import { Flag, Popover, SeatSearch } from "../ui";
import { useIsModerator, useR } from "../ctx";
import { useNow } from "../../_lib/store";
import { useT } from "../../_lib/i18n";
import { TimeBar, TimeText } from "./timers";
import { EditMotionButton, ExtendPopover } from "./ClockStages";
import { RemarkButton } from "./RemarkButton";
import { openRemark } from "./FloorRemarks";

export function SpeakerStage() {
  const { state, dispatch } = useR();
  const t = useT();
  const mod = useIsModerator();
  const f = state.floor;
  const list: SpeakerList = f.k === "mod" || f.k === "tour" ? f.list : state.gsl;
  const seats = useMemo(() => new Map(state.seats.map((x) => [x.id, x])), [state.seats]);
  const cur = list.cur;
  const curSeat = cur ? seats.get(cur.seat) : null;
  const isRunning = !!cur && cur.timer.at != null;
  const now = useNow();
  // time yielded by the previous speaker runs after this speaker's own time
  const yielded = cur?.yielded ?? 0;
  const base = cur && yielded ? { ...cur.timer, dur: cur.timer.dur - yielded } : null;
  const inYield = !!base && remaining(base, now) <= 0;
  const shown = cur ? (base && !inYield ? base : cur.timer) : null;

  const title =
    f.k === "gsl" ? t("gsl") : f.k === "mod" || f.k === "tour" ? motionLabel(state, f.m) : "";
  const topic = f.k === "mod" || f.k === "tour" ? f.m.topic : "";
  const raisedBy = f.k === "mod" || f.k === "tour" ? f.m.by : null;

  const strip = [...(cur ? [cur.seat] : []), ...list.queue];
  const MAX_STRIP = 10;
  // strip index → queue index (the current speaker isn't in the queue)
  const off = cur ? 1 : 0;
  const drag = useRef<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const [held, setHeld] = useState<number | null>(null);
  const endDrag = () => {
    drag.current = null;
    setOver(null);
    setHeld(null);
  };

  const room = f.k === "mod" ? modRoom(state, now) : null;

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      {/* header */}
      <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 px-4 pt-3 text-[12px]">
        <span className="inline-flex items-center gap-1.5 font-extrabold"><Users size={13} className="text-[var(--d-gold-2)]" /> {title}</span>
        {topic && <span className="text-[var(--d-muted)]">· {topic}</span>}
        {raisedBy && (
          <span className="inline-flex items-center gap-1 text-[var(--d-muted)]">
            · {t("raisedBy")} <Flag iso={seats.get(raisedBy)?.iso} name={seatName(state, raisedBy)} size={14} /> <b className="text-[var(--d-ink)]">{seatName(state, raisedBy)}</b>
          </span>
        )}
      </div>

      {/* queue strip */}
      <div className="flex min-h-[74px] items-start justify-center gap-2 px-4 pt-3" data-tour="queue">
        {strip.slice(0, MAX_STRIP).map((id, i) => {
          const x = seats.get(id);
          if (!x) return null;
          const q = i - off; // position in the queue; -1 for the current speaker
          const canDrag = mod && q >= 0 && list.queue.length > 1;
          return (
            <div
              key={id + i}
              draggable={canDrag}
              onDragStart={canDrag ? (e) => { drag.current = q; setHeld(q); e.dataTransfer.effectAllowed = "move"; } : undefined}
              onDragOver={mod ? (e) => {
                if (drag.current == null) return;
                e.preventDefault();
                setOver(i);
              } : undefined}
              onDragLeave={mod ? () => setOver((o) => (o === i ? null : o)) : undefined}
              onDrop={mod ? (e) => {
                e.preventDefault();
                const from = drag.current;
                // dropping on the current speaker puts the delegation next in line
                const to = Math.max(0, q);
                if (from != null && from !== to) dispatch({ type: "q.move", from, to });
                endDrag();
              } : undefined}
              onDragEnd={endDrag}
              title={canDrag ? "Drag to change the order" : undefined}
              className={cn(
                "group flex flex-col items-center rounded-xl text-center transition",
                i === 0 ? "w-[96px]" : "w-[76px]",
                "d-hand", held === q && "d-grabbing",
                over === i && drag.current !== q && "bg-[var(--d-gold-soft)] ring-2 ring-[var(--d-gold)]",
              )}
            >
              <span className="d-hand-flag relative transition-transform duration-150 group-hover:scale-125">
                <Flag iso={x.iso} name={x.name} size={i === 0 ? 52 : 46} className={i === 0 ? "ring-2 ring-[var(--d-gold)]" : "opacity-90"} />
                {mod && i > 0 && (
                  <button aria-label={`Remove ${x.name}`} onClick={() => dispatch({ type: "q.remove", seat: id })} className="absolute -right-1 -top-1 hidden h-4 w-4 cursor-pointer items-center justify-center rounded-full bg-[var(--d-ink)] text-white group-hover:flex">
                    <X size={9} />
                  </button>
                )}
              </span>
              <span className="mt-1.5 line-clamp-2 text-[10.5px] font-semibold leading-tight">{x.name}</span>
              {i === 0 && <span className="mt-0.5 whitespace-nowrap rounded-full bg-[var(--d-gold-soft)] px-1.5 py-px text-[7.5px] font-bold uppercase tracking-wide text-[var(--d-gold-2)]">{isRunning ? t("speaking") : t("readyToSpeak")}</span>}
            </div>
          );
        })}
        {strip.length > MAX_STRIP && <MoreInQueue ids={strip.slice(MAX_STRIP)} start={MAX_STRIP - off + 1} />}
      </div>

      {/* speaker */}
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-4" data-tour="stage">
        {curSeat && cur ? (
          <>
            <Flag iso={curSeat.iso} name={curSeat.name} size={168} className={cn("shadow-[0_20px_50px_-15px_rgba(22,8,9,0.45)]", isRunning && "d-live-ring")} />
            <div className="mt-4 text-center text-3xl font-extrabold tracking-tight sm:text-4xl">{curSeat.name}</div>
            {f.k === "mod" && <RoleTag m={f.m} seat={cur.seat} />}
            {cur.from && <div className="text-xs font-semibold text-[var(--d-gold-2)]" data-testid="yielded-by">{inYield ? "Now on the time yielded" : "Yielded"} by {seatName(state, cur.from)}</div>}
            {cur.yieldTo && <YieldChip id={cur.yieldTo.id} />}
            <div className="relative mt-1 flex items-baseline gap-2">
              <TimeText
                t={shown}
                onClick={mod ? () => dispatch({ type: "sp.toggle" }) : undefined}
                title={mod ? (isRunning ? "Pause the timer" : "Start the timer") : undefined}
                className="text-7xl sm:text-8xl"
              />
              {yielded > 0 && !inYield && <span className="text-sm font-bold text-[var(--d-gold-2)]" data-testid="yield-plus">+{fmt(yielded)}</span>}
              {cur.extra - yielded > 0 && <span className="text-xs font-bold text-[var(--d-gold-2)]">+time</span>}
              {!isRunning && mod && <Play size={18} className="absolute -right-7 top-1/2 -translate-y-1/2 text-[var(--d-muted)]" />}
            </div>
          </>
        ) : (
          <p className="text-sm text-[var(--d-muted)]">{t("emptyList")}</p>
        )}
      </div>

      {/* control deck: timer bar, transport and floor tools in one container */}
      <div className="px-4 pb-3">
        <div className={cn("mx-auto max-w-[700px]", mod && "d-deck")} data-tour="controls">
          <div className="flex items-center gap-3 px-1">
            <TimeBar t={cur?.timer} className="flex-1" />
            {cur && <span className="tnum min-w-[3.2rem] text-right text-[11px] font-bold text-[var(--d-muted)]">{fmt(Math.max(0, remaining(cur.timer, now)))}</span>}
          </div>
          {mod && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button aria-label="Reset timer" title="Reset timer" onClick={() => dispatch({ type: "sp.reset" })} disabled={!cur} className="d-btn d-btn-ghost h-12 !px-3"><RotateCcw size={16} /></button>
              <button onClick={() => dispatch({ type: isRunning ? "sp.pause" : "sp.start" })} disabled={!cur && !list.queue.length} className={cn("d-btn d-btn-lg h-12 min-w-[130px] flex-1", isRunning ? "d-btn-gold" : "d-btn-maroon")}>
                {isRunning ? <Pause size={16} /> : <Play size={16} />} {isRunning ? t("pause") : t("start")}
              </button>
              <button onClick={() => dispatch({ type: "sp.next" })} disabled={!cur && !list.queue.length} className="d-btn d-btn-ink d-btn-lg h-12 min-w-[130px] flex-1">
                <SkipForward size={16} /> {t("next")}
              </button>
              <div className="d-tray" role="group" aria-label="Floor tools">
                <AddTimeButton disabled={!cur} />
                {(f.k === "gsl" || (f.k === "mod" && f.m.type === "pres")) && <YieldButton disabled={!cur || !!cur.yieldTo} pres={f.k === "mod"} />}
                <RtrButton />
                <RemarkButton current={cur ? { seat: cur.seat, sp: cur.sp } : null} />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* bottom bar */}
      <div className="border-t border-[var(--d-line)] bg-[var(--d-bg)]/80 px-4 py-2.5 backdrop-blur">
        {f.k === "mod" && room && (
          <div className="mb-2 flex items-center gap-3">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--d-muted)]">Total</span>
            <TimeText t={f.total} className="text-sm" />
            <TimeBar t={f.total} className="flex-1" />
            {mod && <CaucusButtons noExtend={f.m.type === "challenge"} />}
          </div>
        )}
        {f.k === "tour" && (
          <div className="mb-2 flex items-center gap-3 text-xs text-[var(--d-muted)]">
            <span><b className="text-[var(--d-ink)]">{f.done.length}</b> spoken · <b className="text-[var(--d-ink)]">{list.queue.length + (cur ? 1 : 0)}</b> to go · {fmtSec(list.sec)} each</span>
            <span className="flex-1" />
            {mod && <CaucusButtons noExtend />}
          </div>
        )}
        {mod && (
          <div className="flex flex-wrap items-center gap-2">
            {f.k === "mod" && room && !room.fits && cur ? (
              <div className="flex flex-1 items-center gap-2 rounded-xl border border-[var(--d-gold)]/50 bg-[var(--d-gold-soft)] px-3 py-2 text-xs font-medium">
                The caucus has no time left for another speaker.
                <span className="ml-auto rounded-full bg-[var(--d-maroon)] px-2 py-0.5 text-[9px] font-bold uppercase text-white">Queue full</span>
              </div>
            ) : (
              <div className="d-tray d-tray-paper min-w-[220px] flex-1 !p-0.5">
                <SeatSearch
                  className="flex-1"
                  inputClassName="!border-0 !bg-transparent !shadow-none"
                  placeholder={t("addToList")}
                  options={presentSeats(state).map((x) => ({ id: x.id, name: x.name, iso: x.iso }))}
                  onPick={(id) => dispatch({ type: "q.add", seat: id })}
                />
              </div>
            )}
            {f.k === "gsl" && <TimePresets />}
          </div>
        )}
      </div>
    </div>
  );
}

function TimePresets() {
  const { state, dispatch } = useR();
  const [custom, setCustom] = useState("");
  const sec = state.gsl.sec;
  return (
    <div className="d-tray" data-tour="time" role="group" aria-label="Speaking time">
      <span className="px-1.5 text-[9px] font-bold uppercase tracking-wider text-[var(--d-muted)]">Time</span>
      {[45, 60, 75, 90].map((v) => (
        <button key={v} onClick={() => dispatch({ type: "gsl.time", sec: v })} className={cn("rounded-lg px-2 py-1.5 text-[11px] font-bold", sec === v ? "bg-[var(--d-ink)] text-white" : "text-[var(--d-muted)] hover:bg-[var(--d-paper)]")}>
          {v}s
        </button>
      ))}
      <input
        value={custom || ([45, 60, 75, 90].includes(sec) ? "" : String(sec))}
        onChange={(e) => setCustom(e.target.value.replace(/\D/g, "").slice(0, 4))}
        onKeyDown={(e) => {
          if (e.key === "Enter" && Number(custom) >= 5) {
            dispatch({ type: "gsl.time", sec: Number(custom) });
            setCustom("");
          }
        }}
        onBlur={() => {
          if (Number(custom) >= 5) dispatch({ type: "gsl.time", sec: Number(custom) });
          setCustom("");
        }}
        placeholder="sec"
        aria-label="Custom speaking time in seconds"
        className={cn("w-12 rounded-lg border px-1.5 py-1.5 text-center text-[11px] font-bold", ![45, 60, 75, 90].includes(sec) ? "border-[var(--d-ink)] bg-[var(--d-ink)] text-white" : "border-[var(--d-line)] bg-[var(--d-paper)]")}
      />
    </div>
  );
}

export function CaucusButtons({ noExtend }: { noExtend?: boolean }) {
  const { dispatch } = useR();
  const t = useT();
  const ref = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <div className="d-tray" role="group" aria-label="Caucus">
      {!noExtend && (
        <>
          <button ref={ref} onClick={() => setOpen(true)} className="d-tool d-tool-sm !px-3" data-on={open}>{t("extend")}</button>
          <ExtendPopover open={open} onClose={() => setOpen(false)} anchor={ref} />
        </>
      )}
      <EditMotionButton small />
      <button onClick={() => dispatch({ type: "caucus.end" })} className="d-tool d-tool-sm !bg-[var(--d-maroon)] !px-3 !text-white">{t("endCaucus")}</button>
    </div>
  );
}

function AddTimeButton({ disabled }: { disabled: boolean }) {
  const { dispatch } = useR();
  const ref = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [v, setV] = useState("");
  const add = (sec: number) => {
    dispatch({ type: "sp.addtime", sec });
    setOpen(false);
  };
  return (
    <>
      <button ref={ref} aria-label="Add time" title="Add time" disabled={disabled} onClick={() => setOpen(true)} className="d-tool" data-on={open}><Clock3 size={15} /><span>Add time</span></button>
      <Popover open={open} onClose={() => setOpen(false)} anchor={ref} className="w-[240px]">
        <div className="mb-2 flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider"><Clock3 size={12} /> Add time</div>
        <div className="grid grid-cols-3 gap-1.5">
          {[15, 30, 60].map((s) => (
            <button key={s} onClick={() => add(s)} className="rounded-lg bg-[var(--d-bg-2)] py-1.5 text-xs font-bold hover:bg-[var(--d-gold-soft)]">+{s}s</button>
          ))}
        </div>
        <div className="mt-2 flex gap-1.5">
          <input value={v} onChange={(e) => setV(e.target.value.replace(/\D/g, ""))} placeholder="Custom sec…" className="d-input !py-1.5 text-xs" />
          <button disabled={!Number(v)} onClick={() => add(Number(v))} className="d-btn d-btn-ink d-btn-sm">Add</button>
        </div>
      </Popover>
    </>
  );
}

function RtrButton() {
  const { state, dispatch } = useR();
  const ref = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [seat, setSeat] = useState<string | null>(null);
  const [sec, setSec] = useState(30);
  return (
    <>
      <button ref={ref} onClick={() => setOpen(true)} title="Right of reply" aria-label="Right of reply" className="d-tool !text-[var(--d-maroon)]" data-on={open} data-tour="rtr">
        <MessageSquareReply size={15} />
        <span>Reply</span>
      </button>
      <Popover open={open} onClose={() => setOpen(false)} anchor={ref} className="w-[260px] !bg-[#fbf3ea]">
        <div className="mb-2 flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-[var(--d-maroon)]"><MessageSquareReply size={12} /> Right to reply</div>
        {seat ? (
          <div className="mb-2 flex items-center gap-2 rounded-lg bg-[var(--d-paper)] px-2 py-1.5 text-sm font-semibold">
            <Flag iso={state.seats.find((x) => x.id === seat)?.iso} name={seatName(state, seat)} size={20} /> {seatName(state, seat)}
            <button onClick={() => setSeat(null)} className="ml-auto text-[10px] font-bold text-[var(--d-muted)]">CHANGE</button>
          </div>
        ) : (
          <SeatSearch autoFocus className="mb-2" placeholder="Type country…" options={presentSeats(state).map((x) => ({ id: x.id, name: x.name, iso: x.iso }))} onPick={setSeat} inputClassName="!py-1.5 text-sm" />
        )}
        <div className="grid grid-cols-3 gap-1.5">
          {[15, 30, 60].map((s) => (
            <button key={s} onClick={() => setSec(s)} className={cn("rounded-lg py-1.5 text-xs font-bold", sec === s ? "bg-[var(--d-maroon)] text-white" : "bg-[var(--d-paper)]")}>{s}s</button>
          ))}
        </div>
        <button
          disabled={!seat}
          onClick={() => {
            if (dispatch({ type: "rtr.grant", seat, sec })) {
              setOpen(false);
              setSeat(null);
            }
          }}
          className="d-btn d-btn-maroon d-btn-sm mt-2 w-full"
        >
          Grant
        </button>
      </Popover>
    </>
  );
}

const YIELD_OPTIONS: { k: YieldKind; label: string }[] = [
  { k: "next", label: "Next speaker" },
  { k: "chair", label: "Executive Board" },
  { k: "questions", label: "Questions" },
  { k: "comments", label: "Comments" },
];

/** GSL yields (SMJMUN): next speaker, Executive Board, questions, comments. */
function YieldButton({ disabled, pres }: { disabled: boolean; pres?: boolean }) {
  const { state, dispatch } = useR();
  const ref = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<"questions" | "comments" | null>(null);
  const [who, setWho] = useState<string[]>([]);
  const now = useNow();
  // after a Presidential Statement the head of state yields to questions (two are required)
  const cur = pres ? (state.floor.k === "mod" ? state.floor.list.cur : null) : state.gsl.cur;
  const left = cur ? Math.max(0, remaining(cur.timer, now)) : 0;
  const next = pres ? undefined : state.gsl.queue[0];
  const close = () => {
    setOpen(false);
    setKind(null);
    setWho([]);
  };
  const go = (to: YieldKind) => {
    if (dispatch({ type: "sp.yield", list: pres ? "floor" : "gsl", to, ...(to === "questions" || to === "comments" ? { seats: who } : {}) })) close();
  };
  return (
    <>
      <button ref={ref} aria-label="Yield" title="Yield" disabled={disabled} onClick={() => setOpen(true)} className="d-tool" data-on={open} data-tour="yield">
        <CornerUpRight size={15} />
        <span>Yield</span>
      </button>
      <Popover open={open} onClose={close} anchor={ref} className="w-[290px]">
        <div className="mb-2 flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider"><CornerUpRight size={12} /> Yield</div>
        {cur && (
          <div className="mb-2 flex items-center gap-2 rounded-xl bg-[var(--d-bg-2)] p-2">
            <Flag iso={state.seats.find((x) => x.id === cur.seat)?.iso} name={seatName(state, cur.seat)} size={24} />
            <div className="text-xs"><b>{seatName(state, cur.seat)} yields</b><div className="text-[var(--d-muted)]">{fmt(left)} left</div></div>
          </div>
        )}
        {kind ? (
          <div data-testid="yield-who">
            <div className="text-[11px] font-semibold">Who {kind === "questions" ? "asks a question" : "comments"}? <span className="text-[var(--d-muted)]">(no limit; you can add more later)</span></div>
            <div className="mt-1.5 flex flex-wrap gap-1">
              {who.map((x) => (
                <span key={x} className="flex items-center gap-1 rounded-full bg-[var(--d-bg-2)] py-0.5 pl-0.5 pr-1.5 text-[11px] font-semibold">
                  <Flag iso={state.seats.find((y) => y.id === x)?.iso} name={seatName(state, x)} size={16} /> {seatName(state, x)}
                  <button aria-label={`Remove ${seatName(state, x)}`} onClick={() => setWho(who.filter((y) => y !== x))}><X size={11} /></button>
                </span>
              ))}
            </div>
            <SeatSearch
              className="mt-1.5"
              placeholder="Type country…"
              options={presentSeats(state).filter((x) => x.id !== cur?.seat && !who.includes(x.id)).map((x) => ({ id: x.id, name: x.name, iso: x.iso }))}
              onPick={(x) => setWho([...who, x])}
              inputClassName="!py-1.5 text-sm"
            />
            <button onClick={() => go(kind)} className="d-btn d-btn-maroon d-btn-sm mt-2 w-full" data-testid="yield-confirm">
              Yield to {kind}{who.length ? ` (${who.length})` : ""}
            </button>
            <button onClick={() => { setKind(null); setWho([]); }} className="mt-1.5 w-full text-center text-[11px] font-semibold text-[var(--d-muted)] hover:text-[var(--d-ink)]">Back</button>
          </div>
        ) : (
          <div className="grid gap-1.5">
            {pres && <p className="text-[11px] font-semibold text-[var(--d-maroon)]">Two yields to questions are required after a Presidential Statement.</p>}
            {YIELD_OPTIONS.filter(({ k }) => !pres || k === "questions").map(({ k, label }) => (
              <button
                key={k}
                disabled={k === "next" && !next}
                onClick={() => (k === "questions" || k === "comments" ? setKind(k) : go(k))}
                className="flex w-full items-center gap-2 rounded-xl border border-[var(--d-line)] bg-[var(--d-paper)] p-2 text-left hover:border-[var(--d-gold)] disabled:opacity-40"
                data-testid={`yield-${k}`}
              >
                {k === "next" && next && <Flag iso={state.seats.find((x) => x.id === next)?.iso} name={seatName(state, next)} size={22} />}
                <div className="text-xs">
                  <b>Yield to {k === "next" ? "the next speaker" : k === "chair" ? "the Executive Board" : label.toLowerCase()}</b>
                  <div className="text-[var(--d-muted)]">
                    {k === "next" ? (next ? `${seatName(state, next)} gets their time plus ${fmt(left)}` : "Nobody is next") :
                     k === "chair" ? "Speech ends; write a remark for it" :
                     k === "questions" ? "Delegates ask; the speaker answers in the time left" : "Delegates comment on the speech"}
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}
      </Popover>
    </>
  );
}

/** On the stage while a speaker takes questions / comments after yielding. */
function YieldChip({ id }: { id: string }) {
  const { state, dispatch } = useR();
  const mod = useIsModerator();
  const ref = useRef<HTMLButtonElement>(null);
  const [edit, setEdit] = useState(false);
  const e = state.log.find((x): x is YieldLog => x.t === "yield" && x.id === id);
  if (!e) return null;
  const kind = e.kind === "questions" ? "questions" : "comments";
  const roles = Object.fromEntries([[e.seat, e.kind === "questions" ? "answered" : "spoke"], ...e.to.map((x) => [x, e.kind === "questions" ? "asked" : "commented"])]);
  return (
    <div className="mt-1 flex flex-wrap items-center justify-center gap-1.5 text-xs" data-testid="yield-chip">
      <span className="rounded-full bg-[var(--d-gold-soft)] px-2 py-0.5 font-bold text-[var(--d-gold-2)]">Yielded to {kind}</span>
      {e.to.length > 0 && <span className="font-semibold">{e.to.map((x) => seatName(state, x)).join(", ")}</span>}
      {mod && (
        <>
          <button ref={ref} onClick={() => setEdit(true)} className="font-bold text-[var(--d-muted)] underline hover:text-[var(--d-ink)]" data-testid="yield-edit">{e.to.length ? "Edit" : `Add who ${e.kind === "questions" ? "asked" : "commented"}`}</button>
          <button onClick={() => openRemark({ seats: [e.seat, ...e.to], roles, ctx: `${YIELD_NAMES[e.kind]} (${seatName(state, e.seat)})`, ref: e.id })} className="font-bold text-[var(--d-maroon)] underline" data-testid="yield-remarks">Remarks</button>
          <Popover open={edit} onClose={() => setEdit(false)} anchor={ref} side="bottom" align="center" className="w-[270px]">
            <div className="mb-1 text-[11px] font-semibold">Who {e.kind === "questions" ? "asked" : "commented"}?</div>
            <div className="flex flex-wrap gap-1">
              {e.to.map((x) => (
                <span key={x} className="flex items-center gap-1 rounded-full bg-[var(--d-bg-2)] py-0.5 pl-0.5 pr-1.5 text-[11px] font-semibold">
                  <Flag iso={state.seats.find((y) => y.id === x)?.iso} name={seatName(state, x)} size={16} /> {seatName(state, x)}
                  <button aria-label={`Remove ${seatName(state, x)}`} onClick={() => dispatch({ type: "yield.who", id: e.id, seats: e.to.filter((y) => y !== x) })}><X size={11} /></button>
                </span>
              ))}
            </div>
            <SeatSearch
              className="mt-1.5"
              placeholder="Add a delegation…"
              options={presentSeats(state).filter((x) => x.id !== e.seat && !e.to.includes(x.id)).map((x) => ({ id: x.id, name: x.name, iso: x.iso }))}
              onPick={(x) => dispatch({ type: "yield.who", id: e.id, seats: [...e.to, x] })}
              inputClassName="!py-1.5 text-sm"
            />
          </Popover>
        </>
      )}
    </div>
  );
}

/** Floating card for right of reply / yielded time. */
export function AsideCard() {
  const { state, dispatch } = useR();
  const mod = useIsModerator();
  const a = state.aside;
  if (!a) return null;
  const seat = state.seats.find((x) => x.id === a.seat);
  const run = a.timer.at != null;
  return (
    <div className="d-pop absolute right-4 top-20 z-20 w-[230px] rounded-2xl border border-[var(--d-gold)]/50 bg-[var(--d-paper)] p-3 shadow-xl">
      <div className="mb-2 flex items-center justify-between text-[10px] font-extrabold uppercase tracking-wider text-[var(--d-maroon)]">
        <span className="flex items-center gap-1">{a.kind === "rtr" ? <MessageSquareReply size={12} /> : <CornerUpRight size={12} />} {a.kind === "rtr" ? "Right of reply" : "Yield"}</span>
        {mod && <button aria-label="Close" onClick={() => dispatch({ type: "aside.done" })}><X size={13} /></button>}
      </div>
      <div className="flex items-center gap-2">
        <Flag iso={seat?.iso} name={seat?.name ?? ""} size={30} />
        <div className="min-w-0 text-xs">
          <div className="truncate font-bold">{seat?.name}</div>
          {a.from && <div className="text-[var(--d-muted)]">Yielded by {seatName(state, a.from)}</div>}
        </div>
      </div>
      <div className="my-1 text-center"><TimeText t={a.timer} className="text-4xl" /></div>
      <TimeBar t={a.timer} />
      {mod && (
        <div className="mt-2 grid grid-cols-2 gap-1.5">
          <button onClick={() => dispatch({ type: run ? "aside.pause" : "aside.start" })} className="d-btn d-btn-gold d-btn-sm">{run ? <Pause size={12} /> : <Play size={12} />}{run ? "Pause" : "Start"}</button>
          <button onClick={() => dispatch({ type: "aside.done" })} className="d-btn d-btn-ghost d-btn-sm">Done</button>
        </div>
      )}
    </div>
  );
}

/** "+N more in queue": a button that opens the rest of the queue, with flags. */
function MoreInQueue({ ids, start }: { ids: string[]; start: number }) {
  const { state, dispatch } = useR();
  const mod = useIsModerator();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const seats = useMemo(() => new Map(state.seats.map((x) => [x.id, x])), [state.seats]);
  return (
    <>
      <button
        ref={ref}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className={cn(
          "d-hand inline-flex items-center gap-1.5 self-center whitespace-nowrap rounded-full border border-[var(--d-line)] bg-[var(--d-bg)] px-3 py-1.5 text-[11px] font-bold text-[var(--d-ink)] shadow-sm transition hover:border-[var(--d-gold)] hover:bg-[var(--d-gold-soft)]",
          open && "border-[var(--d-gold)] bg-[var(--d-gold-soft)]",
        )}
      >
        <span className="flex -space-x-1.5">
          {ids.slice(0, 3).map((id) => <Flag key={id} iso={seats.get(id)?.iso} name={seatName(state, id)} size={16} className="ring-2 ring-[var(--d-bg)]" />)}
        </span>
        +{ids.length} more in queue
      </button>
      <Popover open={open} onClose={() => setOpen(false)} anchor={ref} side="top" align="center" className="!w-[260px] !p-1.5">
        <div className="px-2 pb-1 pt-0.5 text-[10px] font-bold uppercase tracking-wide text-[var(--d-muted)]">Also in the queue</div>
        <ul className="d-scroll max-h-72 overflow-y-auto">
          {ids.map((id, i) => (
            <li key={id} className="group flex items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-[var(--d-bg-2)]">
              <span className="w-5 shrink-0 text-right font-mono text-[10px] font-bold text-[var(--d-muted)]">{start + i}</span>
              <Flag iso={seats.get(id)?.iso} name={seatName(state, id)} size={26} />
              <span className="min-w-0 flex-1 truncate text-sm font-semibold">{seatName(state, id)}</span>
              {mod && (
                <button type="button" aria-label={`Remove ${seatName(state, id)}`} title="Remove from the queue" onClick={() => dispatch({ type: "q.remove", seat: id })} className="hidden h-5 w-5 cursor-pointer items-center justify-center rounded-full text-[var(--d-muted)] hover:bg-[var(--d-ink)] hover:text-white group-hover:flex">
                  <X size={11} />
                </button>
              )}
            </li>
          ))}
        </ul>
      </Popover>
    </>
  );
}

/** Who this speaker is in a challenge / one for one against / presidential statement. */
function RoleTag({ m, seat }: { m: Motion; seat: string }) {
  let tag = "";
  if (m.type === "ofoa") tag = m.with?.[0] === seat ? "Speaking for" : m.with?.[1] === seat ? "Speaking against" : "";
  else if (m.type === "challenge") tag = m.by === seat ? "Challenger" : m.with?.includes(seat) ? "Challenged" : "";
  else if (m.type === "pres" && m.by === seat) tag = `${GOV_NAMES[m.gov ?? "other"]} ${m.leader ?? ""}`.trim();
  if (!tag) return null;
  return <div className="mt-0.5 rounded-full bg-[var(--d-gold-soft)] px-2.5 py-0.5 text-xs font-bold text-[var(--d-gold-2)]" data-testid="role-tag">{tag}</div>;
}
