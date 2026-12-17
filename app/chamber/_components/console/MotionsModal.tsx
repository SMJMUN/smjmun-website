"use client";

import { useRef, useState } from "react";
import { ArrowRight, Check, GripVertical, Pencil, Plus, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { CORE_MOTIONS, SMJ_MOTIONS, type Motion, type MotionType } from "@/lib/dais/types";
import { fmtSec, motionLabel, motionNeeds, presentSeats, repeatMessage, repeatOf, seatName, speakersFit } from "@/lib/dais/derive";
import { MAX_MOTIONS, uid } from "@/lib/dais/engine";
import { Flag, MinSec, Modal, Presets, SeatSearch } from "../ui";
import { useR } from "../ctx";
import { toast } from "../../_lib/store";

type Draft = { id: string; type: MotionType; topic: string; name: string; by: string | null; total: number; per: number; order: Motion["order"] };

const blank = (type: MotionType = "mod"): Draft => ({ id: uid("m"), type, topic: "", name: "", by: null, total: 600, per: 60, order: "az" });

export function MotionsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} wide className="max-w-4xl">
      {open && <MotionsBody onClose={onClose} />}
    </Modal>
  );
}

/** Mounted fresh each time the modal opens: starts on the vote list when motions are pending. */
function MotionsBody({ onClose }: { onClose: () => void }) {
  const { state } = useR();
  const [view, setView] = useState<"raise" | "vote">(state.motions.length ? "vote" : "raise");
  const [editing, setEditing] = useState<Draft | null>(null);
  return (
    <>
      {view === "raise" || editing ? (
        <RaiseMotion
          initial={editing}
          onClose={onClose}
          onDone={() => {
            setEditing(null);
            setView("vote");
          }}
        />
      ) : (
        <VoteMotions
          onClose={onClose}
          onRaise={() => setView("raise")}
          onEdit={(m) => setEditing({ ...m })}
        />
      )}
    </>
  );
}

function RaiseMotion({ initial, onClose, onDone }: { initial: Draft | null; onClose: () => void; onDone: () => void }) {
  const { state, dispatch } = useR();
  const st = state.settings.motions;
  const [d, setD] = useState<Draft>(initial ?? blank(st.order.filter((x) => st.enabled[x]).includes("mod") ? "mod" : st.order.find((x) => st.enabled[x]) ?? "custom"));
  const set = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }));
  const present = presentSeats(state);
  const fit = speakersFit(d.total, d.per);
  const tabs: MotionType[] = ["mod", "unmod", "custom"].filter((x) => x === "custom" || st.enabled[x as "mod"]) as MotionType[];
  const prior = repeatOf(state, { ...d, total: d.type === "tour" ? d.per * present.length : d.total });

  const submit = () => {
    const motion = { ...d, total: d.type === "tour" ? d.per * present.length : d.total };
    const ok = dispatch({ type: initial ? "motion.edit" : "motion.raise", motion });
    if (ok) onDone();
  };
  const needsTopic = d.type === "mod";
  const valid =
    (d.type === "mod" && d.topic.trim() && d.total >= 10 && d.per >= 5 && d.per <= d.total) ||
    ((d.type === "unmod" || d.type === "cotw") && d.total >= 10) ||
    (d.type === "tour" && d.per >= 5) ||
    d.type === "custom" || d.type === "suspend" || d.type === "close";

  return (
    <div className="p-5 sm:p-6">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-xl font-black uppercase tracking-tight">{initial ? "Edit motion" : "Raise a motion"}</h2>
        <button onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 hover:bg-[var(--d-bg-2)]"><X size={18} /></button>
      </div>
      <div className="mb-5 flex flex-wrap items-stretch gap-1.5">
        {tabs.map((t) => (
          <button key={t} onClick={() => set({ type: t })} className={cn("min-w-[110px] flex-1 rounded-xl border px-3 py-2.5 text-[12px] font-bold leading-tight transition", d.type === t ? "border-[var(--d-ink)] bg-[var(--d-ink)] text-white" : "border-[var(--d-line)] bg-[var(--d-paper)] hover:border-[var(--d-gold)]")}>
            {st.names[t]}
          </button>
        ))}
        <div className="flex flex-col gap-1">
          {(["suspend", "close"] as const).map((t) => (
            <button key={t} onClick={() => set({ type: t })} className={cn("rounded-lg border px-2 py-1 text-[10px] font-bold", d.type === t ? "border-[var(--d-maroon)] bg-[var(--d-maroon)] text-white" : "border-[var(--d-maroon)]/30 bg-[var(--d-maroon-soft)] text-[var(--d-maroon)]")}>
              {t === "suspend" ? "Suspend" : "End Debate"}
            </button>
          ))}
        </div>
      </div>

      {d.type === "custom" && (
        <div className="mb-4">
          <label className="d-label">Motion name <span className="normal-case tracking-normal">(optional)</span></label>
          <input className="d-input" value={d.name} maxLength={120} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. Point of order on the voting order, Introduce an amendment" />
          <p className="mt-1 text-[10px] text-[var(--d-muted)]">Left blank, it shows as “Custom motion”.</p>
        </div>
      )}
      {(d.type === "mod" || d.type === "unmod" || d.type === "tour" || d.type === "cotw") && (
        <div className="mb-4">
          <label className="d-label">Agenda {needsTopic ? "*" : <span className="normal-case tracking-normal">(optional)</span>}</label>
          <input className="d-input" value={d.topic} maxLength={160} onChange={(e) => set({ topic: e.target.value })} placeholder="e.g. Humanitarian response in conflict zones" />
        </div>
      )}
      <div className="mb-4">
        <label className="d-label">Proposed by {d.type !== "mod" && <span className="normal-case tracking-normal">(optional)</span>}</label>
        {d.by ? (
          <div className="flex items-center gap-2 rounded-xl border border-[var(--d-line)] bg-[var(--d-bg-2)] px-3 py-2">
            <Flag iso={state.seats.find((x) => x.id === d.by)?.iso} name={seatName(state, d.by)} size={22} />
            <span className="flex-1 text-sm font-semibold">{seatName(state, d.by)}</span>
            <button onClick={() => set({ by: null })} className="text-[10px] font-bold text-[var(--d-muted)] hover:text-[var(--d-ink)]">CHANGE</button>
          </div>
        ) : (
          <SeatSearch placeholder="Type country name…" options={present.map((x) => ({ id: x.id, name: x.name, iso: x.iso }))} onPick={(id) => set({ by: id })} below />
        )}
      </div>

      {(d.type === "mod" || d.type === "unmod" || d.type === "cotw" || d.type === "suspend" || d.type === "custom") && (
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="d-label">{d.type === "suspend" ? "Suspension length (optional)" : d.type === "custom" ? "Time (optional, 0 = no clock)" : "Total time"}</label>
            <MinSec value={d.total} onChange={(v) => set({ total: v })} />
            <div className="mt-2"><Presets values={[120, 300, 600, 900, 1200]} value={d.total} onPick={(v) => set({ total: v })} fmt={(v) => `${v / 60}m`} /></div>
          </div>
          {d.type === "mod" && (
            <div>
              <label className="d-label">Per delegate</label>
              <div className="flex items-center gap-2">
                <input className="w-16 rounded-lg border border-[var(--d-line)] bg-[var(--d-paper)] px-2 py-1.5 text-center text-lg font-bold tnum" value={d.per} onChange={(e) => set({ per: Number(e.target.value.replace(/\D/g, "") || 0) })} aria-label="Seconds per delegate" />
                <span className="text-xs text-[var(--d-muted)]">sec</span>
              </div>
              <div className="mt-2"><Presets values={[30, 45, 60, 90, 120]} value={d.per} onPick={(v) => set({ per: v })} fmt={(v) => `${v}s`} /></div>
              {fit.n > 0 && (
                <div className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-[var(--d-gold)]/50 bg-[var(--d-gold-soft)] px-2.5 py-1 text-xs">
                  <b className="text-base tnum">{fit.n}</b> delegates can speak
                  {fit.last !== d.per && <span className="text-[var(--d-muted)]">(last speaker {fit.last}s)</span>}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {d.type === "tour" && (
        <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
          <div>
            <p className="mb-2 text-xs font-semibold">All {present.length} present delegates will speak once each{d.by ? `, starting with ${seatName(state, d.by)}` : ""}.</p>
            <label className="d-label">Speaking time per delegate</label>
            <div className="flex items-center gap-2">
              <input className="w-16 rounded-lg border border-[var(--d-line)] bg-[var(--d-paper)] px-2 py-1.5 text-center text-lg font-bold tnum" value={d.per} onChange={(e) => set({ per: Number(e.target.value.replace(/\D/g, "") || 0) })} aria-label="Seconds per delegate" />
              <span className="text-xs text-[var(--d-muted)]">sec · Total ≈ {fmtSec(d.per * present.length)}</span>
            </div>
            <div className="mt-2"><Presets values={[30, 45, 60, 90, 120]} value={d.per} onPick={(v) => set({ per: v })} fmt={(v) => `${v}s`} /></div>
          </div>
          <div>
            <label className="d-label">Speaking order</label>
            <div className="flex flex-col gap-1">
              {([["az", "A → Z"], ["za", "Z → A"], ["room", "Room order"]] as const).map(([k, l]) => (
                <button key={k} onClick={() => set({ order: k })} className={cn("rounded-lg px-4 py-1.5 text-xs font-bold", d.order === k ? "bg-[var(--d-ink)] text-white" : "border border-[var(--d-line)] bg-[var(--d-paper)]")}>{l}</button>
              ))}
            </div>
          </div>
        </div>
      )}
      {d.type === "close" && <p className="rounded-xl bg-[var(--d-bg-2)] p-3 text-xs text-[var(--d-muted)]">If it passes, debate closes and the committee moves straight into voting on the next introduced {state.settings.docs.dr.one.toLowerCase()}.</p>}

      {prior && (
        <div className="mt-5 rounded-xl border border-[var(--d-maroon)]/40 bg-[var(--d-maroon-soft)] px-3 py-2.5 text-sm font-semibold text-[var(--d-maroon)]" role="alert" data-testid="repeat-motion">
          {repeatMessage(state, prior)}
        </div>
      )}
      <button onClick={submit} disabled={!valid || !!prior || (!initial && state.motions.length >= MAX_MOTIONS)} className="d-btn d-btn-ink d-btn-lg mt-6 w-full">
        {initial ? "Edit motion" : "Raise motion"} <ArrowRight size={15} />
      </button>
      {!initial && state.motions.length >= MAX_MOTIONS && <p className="mt-2 text-center text-xs text-[var(--d-maroon)]">Only {MAX_MOTIONS} motions can be on the floor at once. Vote on these first.</p>}
    </div>
  );
}

function VoteMotions({ onClose, onRaise, onEdit }: { onClose: () => void; onRaise: () => void; onEdit: (m: Draft) => void }) {
  const { state, dispatch } = useR();
  const [sel, setSel] = useState<string | null>(null);
  const motions = state.motions;
  const m = motions.find((x) => x.id === sel) ?? motions[0];
  const drag = useRef<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const [askPin, setAskPin] = useState<string | null>(null);
  if (!m)
    return (
      <div className="p-8 text-center">
        <p className="font-bold">No motions on the floor.</p>
        <button onClick={onRaise} className="d-btn d-btn-ink mt-4"><Plus size={14} /> Raise a motion</button>
      </div>
    );
  const needs = motionNeeds(state, m);
  const idx = motions.indexOf(m);
  const accept = (pin?: "first" | "last") => {
    const others = motions.length - 1;
    if (dispatch({ type: "motion.accept", id: m.id, ...(pin ? { pin } : {}) })) {
      if (others > 0) toast(`${motionLabel(state, m)} passed. ${others === 1 ? "The other motion on the floor" : `The other ${others} motions on the floor`} failed automatically.`);
      setAskPin(null);
      onClose();
    }
  };
  return (
    <div className="p-5 sm:p-6">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-xl font-black uppercase tracking-tight">Vote on motions</h2>
        <div className="flex items-center gap-3">
          <span className="rounded-lg bg-[var(--d-gold-soft)] px-2 py-0.5 text-xs font-bold text-[var(--d-gold-2)]" title={`Up to ${MAX_MOTIONS} motions at once`}>{motions.length}/{MAX_MOTIONS}</span>
          <button onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 hover:bg-[var(--d-bg-2)]"><X size={18} /></button>
        </div>
      </div>
      <p className="mb-4 text-xs text-[var(--d-muted)]">Ranked automatically from most to least disruptive. Drag to vote on another motion first.</p>
      <div className="grid gap-4 md:grid-cols-[1.25fr_1fr]">
        <div className="relative flex min-h-[300px] flex-col rounded-2xl border border-[var(--d-line)] bg-[var(--d-paper)] p-5">
          <span className="absolute right-3 top-3 flex h-6 w-6 items-center justify-center rounded-full bg-[var(--d-ink)] text-[11px] font-bold text-white">{idx + 1}</span>
          <h3 className="pr-8 text-2xl font-extrabold tracking-tight">{motionLabel(state, m)}</h3>
          {m.topic && <p className="mt-1 text-sm"><span className="font-semibold text-[var(--d-gold-2)]">Agenda </span>{m.topic}</p>}
          {m.by && (
            <div className="mt-3 flex items-center gap-2 text-sm">
              <Flag iso={state.seats.find((x) => x.id === m.by)?.iso} name={seatName(state, m.by)} size={26} />
              <div><div className="text-[10px] text-[var(--d-muted)]">Raised by</div><b>{seatName(state, m.by)}</b></div>
            </div>
          )}
          <div className="mt-4 flex gap-6">
            {m.total > 0 && <Stat label="Total" value={fmtSec(m.total).replace("m ", ":").replace("m", ":00").replace(/s$/, "")} raw={`${Math.floor(m.total / 60)}:${String(m.total % 60).padStart(2, "0")}`} />}
            {(m.type === "mod" || m.type === "tour") && <Stat label="Per speaker" raw={`${Math.floor(m.per / 60)}:${String(m.per % 60).padStart(2, "0")}`} />}
            {m.type === "mod" && <Stat label="Speakers" raw={String(speakersFit(m.total, m.per).n)} />}
            {m.type === "tour" && <Stat label="Order" raw={m.order === "az" ? "A → Z" : m.order === "za" ? "Z → A" : "Room"} />}
          </div>
          <div className="mt-4 flex items-center justify-between rounded-xl bg-[var(--d-bg-2)] px-3 py-2 text-xs">
            <span>{needs.th === "two3" ? "2/3 majority" : "Simple majority"}</span>
            <b>Needs {needs.needed} of {needs.of}</b>
          </div>
          {motions.length > 1 && <p className="mt-2 text-[11px] text-[var(--d-muted)]">If this passes, the other {motions.length - 1} motion{motions.length === 2 ? "" : "s"} on the floor fail automatically.</p>}
          {askPin === m.id && m.by ? (
            <div className="mt-auto pt-5" data-testid="proposer-pin">
              <p className="mb-2 text-sm font-semibold">Would {seatName(state, m.by)} like to speak first or last?</p>
              <div className="flex gap-2">
                <button onClick={() => accept("first")} className="d-btn d-btn-gold d-btn-lg flex-1">First</button>
                <button onClick={() => accept("last")} className="d-btn d-btn-gold d-btn-lg flex-1">Last</button>
                <button onClick={() => setAskPin(null)} className="d-btn d-btn-ghost d-btn-lg">Back</button>
              </div>
            </div>
          ) : (
            <div className="mt-auto flex gap-2 pt-5">
              <button
                onClick={() => {
                  // SMJMUN: in a moderated caucus the proposer chooses to speak first or last
                  if (m.type === "mod" && m.by && presentSeats(state).some((x) => x.id === m.by)) setAskPin(m.id);
                  else accept();
                }}
                className="d-btn d-btn-gold d-btn-lg flex-1"
              >
                <Check size={15} /> Accept
              </button>
              <button onClick={() => dispatch({ type: "motion.reject", id: m.id })} className="d-btn d-btn-lg flex-1 bg-[var(--d-maroon-soft)] text-[var(--d-maroon)] hover:bg-[#f0d2cf]"><X size={15} /> Reject</button>
              <button onClick={() => onEdit({ id: m.id, type: m.type, topic: m.topic, name: m.name, by: m.by, total: m.total, per: m.per, order: m.order })} className="d-btn d-btn-ghost d-btn-lg">Edit</button>
            </div>
          )}
        </div>
        <div className="flex flex-col rounded-2xl border border-[var(--d-line)] bg-[var(--d-paper)] p-2">
          <ul className="d-scroll max-h-[360px] flex-1 space-y-1.5 overflow-y-auto p-1">
            {motions.map((x, i) => (
              <li
                key={x.id}
                draggable
                onDragStart={() => (drag.current = i)}
                onDragOver={(e) => { e.preventDefault(); setOver(i); }}
                onDragLeave={() => setOver(null)}
                onDrop={() => {
                  if (drag.current != null && drag.current !== i) dispatch({ type: "motion.move", from: drag.current, to: i });
                  drag.current = null;
                  setOver(null);
                }}
                onClick={() => setSel(x.id)}
                className={cn("relative cursor-pointer rounded-xl border p-2.5 pr-8 transition", x.id === m.id ? "border-[var(--d-gold)] bg-[var(--d-gold-soft)]" : "border-[var(--d-line)] hover:border-[var(--d-gold)]", over === i && "ring-2 ring-[var(--d-gold)]")}
              >
                <span className="absolute right-2 top-2 flex h-5 w-5 items-center justify-center rounded-full bg-[var(--d-ink)] text-[10px] font-bold text-white">{i + 1}</span>
                <div className="flex items-center gap-1.5 text-[13px] font-bold"><GripVertical size={12} className="cursor-grab text-[var(--d-muted)]" />{motionLabel(state, x)}</div>
                {x.topic && <div className="truncate pl-4 text-[11px] text-[var(--d-muted)]">{x.topic}</div>}
                <div className="mt-1 flex items-center gap-3 pl-4 text-[10px] text-[var(--d-muted)]">
                  {x.by && <span className="flex items-center gap-1"><Flag iso={state.seats.find((s) => s.id === x.by)?.iso} name={seatName(state, x.by)} size={13} />{seatName(state, x.by)}</span>}
                  {x.total > 0 && <span>Total <b className="text-[var(--d-ink)]">{Math.floor(x.total / 60)}:{String(x.total % 60).padStart(2, "0")}</b></span>}
                  {(x.type === "mod" || x.type === "tour") && <span>Per <b className="text-[var(--d-ink)]">{x.per}s</b></span>}
                  <button aria-label="Edit motion" onClick={(e) => { e.stopPropagation(); onEdit({ ...x }); }} className="ml-auto text-[var(--d-muted)] hover:text-[var(--d-ink)]"><Pencil size={11} /></button>
                </div>
              </li>
            ))}
          </ul>
          <div className="flex gap-1.5 p-1">
            <button onClick={onRaise} disabled={motions.length >= MAX_MOTIONS} className="d-btn d-btn-ink flex-1"><Plus size={14} /> Raise a motion</button>
            <button onClick={() => dispatch({ type: "motion.clear" })} className="d-btn d-btn-ghost" title="Withdraw all motions">Clear</button>
          </div>
        </div>
      </div>
      <p className="mt-3 text-[10px] text-[var(--d-muted)]">Most disruptive first: {state.settings.motions.order.filter((k) => (SMJ_MOTIONS as readonly string[]).includes(k)).map((k) => state.settings.motions.names[k]).join(" → ")}. Change the order in Settings → Motions.</p>
    </div>
  );
}

function Stat({ label, raw }: { label: string; value?: string; raw: string }) {
  return (
    <div>
      <div className="text-[10px] text-[var(--d-muted)]">{label}</div>
      <div className="text-xl font-black tnum">{raw}</div>
    </div>
  );
}

export const MOTION_TYPES_FOR_SETTINGS = CORE_MOTIONS;
