"use client";

import { useState } from "react";
import { ArrowLeft, ArrowRight, Pencil, Smartphone } from "lucide-react";
import { cn } from "@/lib/utils";
import { openingMotion, presentSeats, seatName } from "@/lib/dais/derive";
import { OPENING_MOTION } from "@/lib/dais/engine";
import { CommitteeIcon, Flag, SeatSearch } from "../ui";
import { Qr, joinUrl } from "../Qr";
import { useR } from "../ctx";
import { AddSeat, BulkAttendance, Counters, RollCallList } from "./RollCallList";

export function TopicEditor({ dark = true, className }: { dark?: boolean; className?: string }) {
  const { state, dispatch } = useR();
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState(state.committee.topic);
  if (edit)
    return (
      <textarea
        autoFocus
        rows={3}
        value={v}
        onChange={(e) => setV(e.target.value)}
        onFocus={(e) => e.currentTarget.setSelectionRange(e.currentTarget.value.length, e.currentTarget.value.length)}
        onBlur={() => {
          dispatch({ type: "committee.set", topic: v.replace(/\s*\n\s*/g, " ").trim() });
          setEdit(false);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); }
          if (e.key === "Escape") { setV(state.committee.topic); setEdit(false); }
        }}
        className={cn("mt-1 block w-full resize-none rounded-md px-1.5 py-1 text-[11px] leading-snug focus:outline-none", dark ? "bg-white/10 text-white" : "bg-[var(--d-paper)]", className)}
      />
    );
  const topic = state.committee.topic;
  return (
    <button
      onClick={() => { setV(topic); setEdit(true); }}
      className={cn("group mt-1 block w-full min-w-0 text-left text-[11px] leading-snug", className)}
      title={topic ? `${topic}\n\nClick to change the agenda` : "Add the agenda"}
    >
      <span className="line-clamp-3 break-words">
        <span className={cn("font-semibold", dark ? "text-[var(--d-gold)]" : "text-[var(--d-gold-2)]")}>Agenda: </span>
        <span className={dark ? "text-[var(--d-side-muted)]" : "text-[var(--d-muted)]"}>{topic || "Add the agenda"}</span>
        <Pencil size={10} className="ml-1 inline-block align-[-1px] opacity-0 transition group-hover:opacity-60" />
      </span>
    </button>
  );
}

/** Before the roll call: who raised the motion to begin the formal session. */
function OpeningMotion() {
  const { state, dispatch } = useR();
  const m = openingMotion(state);
  const [change, setChange] = useState(false);
  return (
    <div className="mb-3 rounded-xl bg-white/5 p-3" data-testid="opening-motion">
      <div className="text-[10px] font-bold uppercase tracking-[0.16em] text-[var(--d-gold)]">Day {state.day} · {OPENING_MOTION}</div>
      {m?.by && !change ? (
        <div className="mt-2 flex items-center gap-2 text-sm">
          <Flag iso={state.seats.find((x) => x.id === m.by)?.iso} name={seatName(state, m.by)} size={22} />
          <span className="flex-1">Raised by <b>{seatName(state, m.by)}</b></span>
          <button onClick={() => setChange(true)} className="text-[10px] font-bold uppercase text-[var(--d-side-muted)] hover:text-white">Change</button>
        </div>
      ) : (
        <div className="mt-2">
          <SeatSearch
            placeholder="Raised by… (type a country)"
            dark
            options={state.seats.map((x) => ({ id: x.id, name: x.name, iso: x.iso }))}
            onPick={(id) => {
              if (dispatch({ type: "session.motion", by: id })) setChange(false);
            }}
          />
        </div>
      )}
    </div>
  );
}

export function RollCallScreen() {
  const { state, dispatch, code } = useR();
  const present = presentSeats(state).length;
  const opened = !!openingMotion(state);
  return (
    <div className="d-stage relative min-h-[100dvh] px-3 py-6 sm:px-6">
      <div className="d-laurel" />
      <div className="relative mx-auto flex max-w-[1100px] flex-col items-start gap-5 lg:flex-row lg:justify-center">
        <aside className="order-2 w-full lg:order-1 lg:mt-24 lg:w-[250px]">
          <div className="d-card p-4">
            <div className="mb-2 flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--d-ink)] text-white"><Smartphone size={15} /></div>
            <p className="text-sm font-extrabold leading-tight">Will delegates join on their phones?</p>
            <p className="mt-1 text-[11px] text-[var(--d-muted)]">They can mark themselves present, chat, submit papers and vote from their own device.</p>
            <div className="mt-3 flex gap-2">
              <button onClick={() => dispatch({ type: "devices.set", on: true })} className={cn("d-btn d-btn-sm flex-1", state.devices === true ? "d-btn-maroon" : "d-btn-ghost")}>Yes</button>
              <button onClick={() => dispatch({ type: "devices.set", on: false })} className={cn("d-btn d-btn-sm flex-1", state.devices === false ? "d-btn-ink" : "d-btn-ghost")}>No</button>
            </div>
            {state.devices && (
              <div className="mt-4 flex flex-col items-center rounded-xl bg-[var(--d-bg)] p-3 text-center d-fade">
                <Qr text={joinUrl(code)} size={150} />
                <div className="mt-2 text-[10px] font-bold uppercase tracking-widest text-[var(--d-muted)]">Session code</div>
                <div className="font-mono text-2xl font-black tracking-[0.25em]">{code}</div>
              </div>
            )}
          </div>
          <button onClick={() => dispatch({ type: "session.setup" })} className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-[var(--d-muted)] hover:text-[var(--d-ink)]">
            <ArrowLeft size={12} /> Back to setup
          </button>
        </aside>
        <section className="d-side order-1 w-full max-w-[560px] overflow-hidden rounded-[1.6rem] shadow-[0_40px_80px_-30px_rgba(22,8,9,0.7)] lg:order-2">
          <div className="border-b border-[var(--d-side-line)] p-5">
            <div className="flex items-start gap-3">
              <CommitteeIcon icon={state.committee.icon} size={52} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-2xl font-extrabold tracking-tight">{state.committee.short}</div>
                <div className="truncate text-[11px] text-[var(--d-side-muted)]">{state.committee.full}</div>
                <TopicEditor />
              </div>
            </div>
            <div className="mt-4 flex items-end justify-between gap-3">
              <Counters />
              <div className="w-[170px]"><AddSeat /></div>
            </div>
            <div className="mt-4"><BulkAttendance /></div>
          </div>
          <div className="d-scroll max-h-[52vh] overflow-y-auto p-3">
            <RollCallList />
          </div>
          <div className="border-t border-[var(--d-side-line)] p-4">
            <OpeningMotion />
            <button
              onClick={() => dispatch({ type: "session.begin" })}
              disabled={present === 0 || !opened}
              className={cn("w-full rounded-xl py-3 text-xs font-extrabold uppercase tracking-[0.14em] transition", present && opened ? "bg-[#f4ebe0] text-[var(--d-ink)] hover:bg-white" : "bg-white/10 text-white/40")}
              data-testid="begin-session"
            >
              {!opened ? "Record the motion to begin the session first" : present ? <span className="inline-flex items-center gap-2">Begin session <ArrowRight size={14} /></span> : "Mark at least 1 delegate present"}
            </button>
          </div>
        </section>
      </div>
      <p className="relative mt-6 text-center text-[11px] text-[var(--d-muted)]">
        <ArrowLeft size={11} className="mr-1 inline" />Need to change delegations? You can add seats here, or later from the Roll Call tab.
      </p>
    </div>
  );
}
