"use client";

// Founder review 2, step 6: Q&A session stage, Emergency Debate (stage and
// banner), Presidential Statements typed by delegates (EB approval).

import { useState } from "react";
import { AlertTriangle, MessageSquareReply, NotebookPen, Siren, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { emergencyOn, EMERGENCY_RULES, GOV_NAMES, MAX_PRES, motionLabel, presentSeats, presUsed, remaining, seatName } from "@/lib/dais/derive";
import type { Gov, PresDraft } from "@/lib/dais/types";
import { Flag, Modal, SeatSearch } from "../ui";
import { useIsModerator, useR } from "../ctx";
import { toast, useNow } from "../../_lib/store";
import { TimeBar, TimeText } from "./timers";
import { openRemark } from "./FloorRemarks";



// ─── Q&A session ───────────────────────────────────────────────────

export function QaStage() {
  const { state, dispatch } = useR();
  const mod = useIsModerator();
  const f = state.floor;
  if (f.k !== "qa") return null;
  const target = state.seats.find((x) => x.id === f.target);
  const asked = f.asks.filter((x) => !x.follow).length;
  const askedBy = new Set(f.asks.map((x) => x.seat));
  const opts = presentSeats(state)
    .filter((x) => x.id !== f.target && !askedBy.has(x.id))
    .map((x) => ({ id: x.id, name: x.name, iso: x.iso }));
  const full = asked >= f.max;
  return (
    <div className="flex h-full flex-col items-center overflow-y-auto px-4 py-6" data-testid="qa-stage">
      <div className="text-[11px] font-bold uppercase tracking-[0.2em] text-[var(--d-gold-2)]">{motionLabel(state, f.m)}</div>
      {target && <Flag iso={target.iso} name={target.name} size={120} className="mt-3 shadow-[0_20px_50px_-15px_rgba(22,8,9,0.45)]" />}
      <h2 className="mt-3 text-3xl font-extrabold tracking-tight">{target?.name ?? "?"} answers</h2>
      {f.m.by && <p className="text-sm text-[var(--d-muted)]">Raised by <b className="text-[var(--d-ink)]">{seatName(state, f.m.by)}</b></p>}
      <div className="mt-3 rounded-full bg-[var(--d-gold-soft)] px-4 py-1 text-sm font-bold text-[var(--d-gold-2)]" data-testid="qa-count">
        {asked} of {f.max} questions asked
      </div>

      <ul className="mt-5 w-full max-w-lg space-y-1.5">
        {f.asks.map((q, i) => (
          <li key={q.id} className="flex items-center gap-2 rounded-xl border border-[var(--d-line)] bg-[var(--d-paper)] px-3 py-2" data-testid={`qa-ask-${seatName(state, q.seat)}`}>
            <span className="w-5 text-xs font-bold text-[var(--d-muted)]">{q.follow ? "↳" : f.asks.slice(0, i + 1).filter((x) => !x.follow).length}</span>
            <Flag iso={state.seats.find((x) => x.id === q.seat)?.iso} name={seatName(state, q.seat)} size={22} />
            <span className="flex-1 text-sm font-semibold">{seatName(state, q.seat)}{q.follow && <span className="ml-1 text-xs font-normal text-[var(--d-muted)]">follow-up</span>}</span>
            {mod && (
              <>
                {!q.follow && !f.asks.some((x) => x.seat === q.seat && x.follow) && (
                  <button onClick={() => dispatch({ type: "qa.ask", seat: q.seat, follow: true })} className="d-btn d-btn-ghost d-btn-sm" title="Allow one follow-up" data-testid="qa-follow">
                    <MessageSquareReply size={12} /> Follow-up
                  </button>
                )}
                <button
                  onClick={() => openRemark({ seats: [q.seat, f.target], ctx: `${motionLabel(state, f.m)}: ${seatName(state, q.seat)} asked ${seatName(state, f.target)}`, ref: q.id, roles: { [q.seat]: "asked", [f.target]: "answered" } })}
                  className="d-btn d-btn-ghost d-btn-sm"
                  data-testid="qa-remark"
                >
                  <NotebookPen size={12} /> Remark
                </button>
                <button onClick={() => dispatch({ type: "qa.undo", id: q.id })} aria-label="Remove" className="p-1 text-[var(--d-muted)] hover:text-[var(--d-ink)]"><X size={13} /></button>
              </>
            )}
          </li>
        ))}
      </ul>

      {mod && (
        <div className="mt-4 w-full max-w-lg">
          {full ? (
            <p className="text-center text-sm font-semibold">All {f.max} questions have been asked.</p>
          ) : (
            <div data-testid="qa-add">
              <SeatSearch placeholder="Who asks the next question? Type country…" options={opts} onPick={(id) => dispatch({ type: "qa.ask", seat: id })} below />
              <p className="mt-1 text-[11px] text-[var(--d-muted)]">Each delegation asks one question. Use Follow-up if you allow one more.</p>
            </div>
          )}
          <button onClick={() => dispatch({ type: "caucus.end" })} className="d-btn d-btn-ink d-btn-lg mt-5 w-full" data-testid="qa-end">End the Q&amp;A session</button>
        </div>
      )}
    </div>
  );
}

// ─── Emergency Debate ──────────────────────────────────────────────

export function EmergencyStage() {
  const { state, dispatch } = useR();
  const mod = useIsModerator();
  const em = emergencyOn(state);
  if (!em) return null;
  return (
    <div className="flex h-full flex-col items-center justify-center overflow-y-auto px-6 py-6 text-center" data-testid="emergency-stage">
      <Siren size={40} className="text-[var(--d-maroon)]" />
      <div className="mt-2 text-[11px] font-bold uppercase tracking-[0.2em] text-[var(--d-maroon)]">Emergency Debate</div>
      <h2 className="mt-1 max-w-2xl text-4xl font-extrabold tracking-tight">{em.topic}</h2>
      <TimeText t={em.timer} className="mt-3 text-7xl" />
      <TimeBar t={em.timer} className="mt-2 w-[min(380px,80%)]" />
      <ul className="mt-5 max-w-xl space-y-0.5 text-left text-xs text-[var(--d-muted)]">
        {EMERGENCY_RULES.map((r) => <li key={r}>• {r}</li>)}
      </ul>
      <p className="mt-3 text-sm">Raise a moderated or unmoderated caucus from Motions.</p>
      {mod && (
        <button onClick={() => confirm("End the Emergency Debate and go back to the speakers' list?") && dispatch({ type: "emergency.end" })} className="d-btn d-btn-maroon d-btn-lg mt-5" data-testid="emergency-end">
          End the Emergency Debate
        </button>
      )}
    </div>
  );
}

/** A thin bar while an Emergency Debate is on and a caucus is on the floor. */
export function EmergencyBar() {
  const { state } = useR();
  const now = useNow();
  const em = emergencyOn(state);
  if (!em || (state.floor.k === "custom" && state.floor.m.type === "emergency")) return null;
  const left = remaining(em.timer, now);
  const mods = state.segs.filter((g) => g.kind === "mod" && g.at >= em.at).length;
  return (
    <div className="relative z-10 flex items-center justify-center gap-2 bg-[var(--d-maroon)] px-4 py-1 text-xs font-semibold text-white" data-testid="emergency-bar">
      <Siren size={13} /> Emergency Debate · {em.topic} · {left > 0 ? `${Math.floor(left / 60000)} min left` : "time is up"} · {mods}/5 moderated caucuses · only Point of Personal Privilege
    </div>
  );
}

// ─── Presidential Statement typed by a delegate ────────────────────

/** EB pop-up: read the statement, approve it or ask for changes. */
export function PresDraftPopup() {
  const { state, actor, dispatch } = useR();
  const [later, setLater] = useState<string[]>([]);
  const [remark, setRemark] = useState("");
  const [asking, setAsking] = useState(false);
  if (actor.kind !== "chair" || state.phase === "ended") return null;
  const d = state.presDrafts.find((x) => x.status === "pending" && !later.includes(x.id));
  if (!d) return null;
  const done = () => {
    setRemark("");
    setAsking(false);
  };
  return (
    <Modal open onClose={() => setLater([...later, d.id])} title={<span className="flex items-center gap-2"><AlertTriangle size={17} /> Presidential Statement from {seatName(state, d.seat)}</span>}>
      <div className="p-5" data-testid="pres-popup">
        <p className="text-xs text-[var(--d-muted)]">{GOV_NAMES[d.gov]} <b className="text-[var(--d-ink)]">{d.leader}</b> · {presUsed(state, d.seat)} of {MAX_PRES} given</p>
        <p className="mt-2 max-h-60 overflow-y-auto whitespace-pre-wrap rounded-xl bg-[var(--d-bg-2)] p-3 text-sm">{d.text}</p>
        {asking ? (
          <div className="mt-3">
            <textarea value={remark} onChange={(e) => setRemark(e.target.value)} rows={2} maxLength={500} placeholder="What should they change?" className="d-input text-sm" aria-label="Changes" />
            <button disabled={!remark.trim()} onClick={() => dispatch({ type: "pres.review", id: d.id, ok: false, remark: remark.trim() }) && (toast("Sent back with your remark"), done())} className="d-btn d-btn-maroon mt-2 w-full" data-testid="pres-send-back">Send back</button>
          </div>
        ) : (
          <div className="mt-3 flex gap-2">
            <button onClick={() => dispatch({ type: "pres.review", id: d.id, ok: true }) && (toast("Statement approved"), done())} className="d-btn d-btn-gold flex-1" data-testid="pres-approve">Approve</button>
            <button onClick={() => setAsking(true)} className="d-btn d-btn-ghost flex-1" data-testid="pres-changes">Ask for changes</button>
          </div>
        )}
        <button onClick={() => setLater([...later, d.id])} className="mt-3 w-full text-center text-xs font-semibold text-[var(--d-muted)] hover:text-[var(--d-ink)]">Later</button>
      </div>
    </Modal>
  );
}

const STATUS: Record<PresDraft["status"], string> = {
  pending: "Waiting for the Executive Board",
  approved: "Approved. The EB will call the motion.",
  changes: "The EB asked for changes",
  used: "Given",
};

/** Delegate: type a Presidential Statement for the EB to approve. */
export function DelegatePres() {
  const { state, actor, dispatch } = useR();
  const mine = actor.kind === "delegate" ? state.presDrafts.filter((x) => x.seat === actor.seat) : [];
  const open = mine.find((x) => x.status !== "used") ?? null;
  const [editing, setEditing] = useState(false);
  const [gov, setGov] = useState<Gov | null>(open?.gov ?? null);
  const [leader, setLeader] = useState(open?.leader ?? "");
  const [text, setText] = useState(open?.text ?? "");
  if (actor.kind !== "delegate") return null;
  const used = presUsed(state, actor.seat);
  const em = !!emergencyOn(state);
  const send = () => {
    if (dispatch({ type: "pres.draft", gov, leader: leader.trim(), text: text.trim() })) {
      toast("Sent to the Executive Board to read");
      setEditing(false);
    }
  };
  return (
    <div className="mt-6" data-testid="delegate-pres">
      <div className="d-label">Presidential Statement</div>
      <p className="mb-2 text-[11px] text-[var(--d-muted)]">{used} of {MAX_PRES} given. Your head of state addresses the committee (90 seconds), then takes two questions.{em ? " Not allowed during an Emergency Debate." : ""}</p>
      {open && !editing && (
        <div className="rounded-2xl border border-[var(--d-line)] bg-[var(--d-paper)] p-3 text-xs">
          <div className="font-bold">{GOV_NAMES[open.gov]} {open.leader}</div>
          <p className="mt-1 line-clamp-3 whitespace-pre-wrap">{open.text}</p>
          <div className={cn("mt-1.5 font-semibold", open.status === "changes" ? "text-[var(--d-maroon)]" : "text-[var(--d-muted)]")} data-testid="pres-status">{STATUS[open.status]}{open.status === "changes" && open.remark ? `: ${open.remark}` : ""}</div>
          {open.status !== "approved" && <button onClick={() => setEditing(true)} className="d-btn d-btn-ghost d-btn-sm mt-2">Edit and send again</button>}
        </div>
      )}
      {(!open || editing) && used < MAX_PRES && !em && (
        <div className="rounded-2xl border border-[var(--d-line)] bg-[var(--d-paper)] p-3">
          <div className="flex flex-wrap gap-1.5">
            {(Object.keys(GOV_NAMES) as Gov[]).map((g) => (
              <button key={g} onClick={() => setGov(g)} className={cn("rounded-lg border px-2 py-1 text-[11px] font-bold", gov === g ? "border-[var(--d-ink)] bg-[var(--d-ink)] text-white" : "border-[var(--d-line)]")}>{GOV_NAMES[g]}</button>
            ))}
          </div>
          <input value={leader} onChange={(e) => setLeader(e.target.value)} maxLength={80} placeholder="Name of the leader" className="d-input mt-2 text-sm" aria-label="Leader" />
          <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={4000} rows={4} placeholder="Type the statement" className="d-input mt-2 text-sm" aria-label="Statement" />
          <button onClick={send} disabled={!gov || leader.trim().length < 2 || text.trim().length < 10} className="d-btn d-btn-maroon mt-2 w-full" data-testid="pres-send">Send to the EB</button>
        </div>
      )}
    </div>
  );
}


