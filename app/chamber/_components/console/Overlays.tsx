"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronDown, Copy, Gavel, MessageSquareText, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Flag, Popover } from "../ui";
import { Qr, joinUrl } from "../Qr";
import { GavelMark } from "../Brand";
import { useR } from "../ctx";
import { toast } from "../../_lib/store";

export function CodeFullscreen({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { code } = useR();
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open, onClose]);
  if (!open) return null;
  const url = joinUrl(code);
  const host = url.replace(/^https?:\/\//, "").replace(/\?.*$/, "");
  return (
    <div onClick={onClose} className="d-fade fixed inset-0 z-[110] flex cursor-pointer flex-col items-center justify-center overflow-hidden bg-[radial-gradient(ellipse_at_center,#3a1015_0%,#1a0709_55%,#0c0304_100%)] p-6 text-white">
      {/* ambient glow */}
      <div className="d-orb left-[-10%] top-[-10%] h-[45vw] w-[45vw] bg-[#7a1420]/50" />
      <div className="d-orb bottom-[-15%] right-[-10%] h-[40vw] w-[40vw] bg-[var(--d-gold)]/25 [animation-delay:-6s]" />
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle,rgba(255,255,255,0.06)_1px,transparent_1px)] [background-size:28px_28px] [mask-image:radial-gradient(ellipse_at_center,black_30%,transparent_75%)]" />

      <button
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
        aria-label="Close"
        className="absolute right-5 top-5 z-10 grid h-11 w-11 place-items-center rounded-full border border-white/15 bg-white/10 text-white/80 backdrop-blur transition hover:rotate-90 hover:bg-white/20 hover:text-white sm:right-8 sm:top-8"
      >
        <X size={20} />
      </button>

      <div className="relative flex flex-col items-center">
        <div className="d-code-rise flex items-center gap-3 text-xs font-bold uppercase tracking-[0.4em] text-[var(--d-gold)]">
          <span className="h-px w-8 bg-[var(--d-gold)]/60" />
          Session code
          <span className="h-px w-8 bg-[var(--d-gold)]/60" />
        </div>
        <div className="mt-2 font-mono text-[20vw] font-black leading-none tracking-[0.06em] sm:text-[180px]">
          {code.split("").map((ch, i) => (
            <span key={i} className="d-code-char" style={{ animationDelay: `${120 + i * 70}ms` }}>
              {ch}
            </span>
          ))}
        </div>

        <div
          onClick={(e) => e.stopPropagation()}
          className="d-code-rise mt-10 flex cursor-default flex-col items-center gap-6 rounded-3xl border border-white/10 bg-white/[0.06] p-5 shadow-[0_30px_80px_-20px_rgba(0,0,0,0.7)] backdrop-blur-md sm:flex-row sm:gap-8 sm:p-6"
          style={{ animationDelay: "600ms" }}
        >
          <div className="text-center sm:text-left">
            <div className="text-xs font-semibold uppercase tracking-widest text-white/50">Join at</div>
            <div className="mt-1 text-2xl font-bold sm:text-4xl">{host}</div>
            <button
              onClick={() => {
                void navigator.clipboard?.writeText(url);
                toast("Join link copied");
              }}
              className="d-btn d-btn-gold d-btn-sm mt-4 shadow-[0_8px_24px_-6px_rgba(187,139,87,0.7)]"
            >
              <Copy size={12} /> Copy link
            </button>
          </div>
          <div className="rounded-2xl ring-4 ring-[var(--d-gold)]/40 shadow-[0_0_50px_rgba(187,139,87,0.35)]">
            <Qr text={url} size={190} />
          </div>
        </div>

        <div className="d-code-rise mt-8 text-[11px] text-white/40" style={{ animationDelay: "800ms" }}>
          Press Escape or click outside to close.
        </div>
      </div>
    </div>
  );
}

export function ModeratorMenu() {
  const { state, actor, dispatch } = useR();
  const ref = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  if (actor.kind !== "chair") return null;
  const mine = state.moderator === actor.chair || (!state.moderator && actor.organizer);
  const modName = state.chairs.find((c) => c.id === state.moderator)?.name ?? (state.moderator === "org" ? "Organizer" : undefined);
  return (
    <>
      <button ref={ref} onClick={() => setOpen(true)} className={cn("flex h-8 items-center gap-1.5 rounded-[0.7rem] px-3 text-[11px] font-bold", mine ? "bg-[var(--d-maroon)] text-white" : "bg-[var(--d-paper)] text-[var(--d-ink)]")} data-tour="moderator">
        {mine ? <Gavel size={12} /> : <MessageSquareText size={12} />}
        <span className="hidden sm:inline">{mine ? "You're the Moderator" : `Moderator: ${modName ?? "nobody"}`}</span>
        <ChevronDown size={12} />
      </button>
      <Popover open={open} onClose={() => setOpen(false)} anchor={ref} side="bottom" className="w-[260px]">
        <div className="mb-2 text-[10px] font-extrabold uppercase tracking-wider text-[var(--d-muted)]">Who&apos;s moderating</div>
        <ul className="space-y-1">
          {state.chairs.map((c) => (
            <li key={c.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm">
              <Flag iso={null} name={c.name} size={22} />
              <span className="flex-1 font-semibold">{c.name}{actor.kind === "chair" && actor.chair === c.id ? " (you)" : ""}</span>
              {state.moderator === c.id ? <span className="text-[9px] font-bold uppercase text-[var(--d-maroon)]">Moderator</span> : <span className="text-[9px] text-[var(--d-muted)]">Commenter</span>}
            </li>
          ))}
        </ul>
        {!mine && actor.chair !== "org" && (
          <button onClick={() => { dispatch({ type: "gavel.take" }); setOpen(false); }} className="d-btn d-btn-maroon d-btn-sm mt-2 w-full"><Gavel size={12} /> Take the gavel</button>
        )}
        <p className="mt-2 text-[10px] text-[var(--d-muted)]">Switching is instant and doesn&apos;t interrupt the session. Anyone can switch back.</p>
      </Popover>
    </>
  );
}

// ─── Tutorial ─────────────────────────────────────────────────────

const STEPS = [
  { sel: '[data-tour="sidebar"]', title: "Your delegations", text: "Everyone present. Click a delegation to add it to the speakers' list. Drag the queue to reorder. Drag the edge to resize, or collapse it." },
  { sel: '[data-tour="quorum"]', title: "Quorum at a glance", text: "How many are present, and the votes needed for a two-thirds and a simple majority." },
  { sel: '[data-tour="stage"]', title: "The floor", text: "The current speaker. Click the clock itself to start or pause it." },
  { sel: '[data-tour="controls"]', title: "Timer controls", text: "Reset, Start, Next speaker, Add time, and Yield — to the next speaker, another delegation, or the chair." },
  { sel: '[data-tour="rtr"]', title: "Right of reply", text: "Grant a right of reply on a separate timer, without touching the main list." },
  { sel: '[data-tour="time"]', title: "Speaking time", text: "45–90 seconds in one click, or type any custom time." },
  { sel: '[data-tour="tabs"]', title: "Roll call, motions, documents", text: "Return to roll call, raise and vote on motions (ranked for you), and manage working papers and draft resolutions." },
  { sel: '[data-tour="code"]', title: "Session code", text: "Show delegates the code and QR so they can join on their phones." },
  { sel: '[data-tour="tools"]', title: "Chat, scoreboard, settings", text: "Message the room, see scores for awards, and tune rules, points and access." },
];

export function Tutorial({ open, onClose }: { open: boolean; onClose: () => void }) {
  return open ? <TutorialBody onClose={onClose} /> : null;
}

function TutorialBody({ onClose }: { onClose: () => void }) {
  const [step, setStep] = useState(-1);
  const [rect, setRect] = useState<DOMRect | null>(null);
  useLayoutEffect(() => {
    if (step < 0) return;
    const find = () => {
      const el = document.querySelector(STEPS[step].sel);
      setRect(el ? el.getBoundingClientRect() : null);
    };
    find();
    window.addEventListener("resize", find);
    return () => window.removeEventListener("resize", find);
  }, [step]);
  const done = () => {
    try {
      localStorage.setItem("smj-dais:tutorial", "1");
    } catch {
      /* ignore */
    }
    onClose();
  };
  if (step < 0)
    return (
      <div className="d-fade fixed inset-0 z-[100] flex items-center justify-center bg-[#160809]/70 p-4">
        <div className="d-pop w-full max-w-sm rounded-[1.6rem] bg-[var(--d-bg)] p-7 text-center shadow-2xl">
          <div className="flex justify-center"><GavelMark size={88} /></div>
          <h2 className="mt-4 text-2xl font-black uppercase tracking-tight">Have you used SMJ Chamber before?</h2>
          <p className="mt-2 text-sm text-[var(--d-muted)]">A one-minute tour of the console is ready for you.</p>
          <div className="mt-6 flex justify-center gap-2">
            <button onClick={() => setStep(0)} className="d-btn d-btn-maroon">Show me around</button>
            <button onClick={done} className="d-btn d-btn-ghost">Skip tutorial</button>
          </div>
        </div>
      </div>
    );
  const s = STEPS[step];
  const pad = 8;
  const r = rect;
  const tipStyle: React.CSSProperties = r
    ? (() => {
        const w = 300;
        let left = r.right + 16;
        let top = r.top;
        if (left + w > window.innerWidth - 8) left = Math.max(8, r.left - w - 16);
        if (left < 8) {
          left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left));
          top = r.bottom + 12;
        }
        top = Math.max(8, Math.min(window.innerHeight - 190, top));
        return { left, top, width: w };
      })()
    : { left: "50%", top: "50%", transform: "translate(-50%,-50%)", width: 300 };
  return (
    <div className="fixed inset-0 z-[100]">
      <div className="absolute inset-0" onClick={done} />
      {r && (
        <div
          className="pointer-events-none absolute rounded-2xl ring-2 ring-[var(--d-gold)] transition-all duration-300"
          style={{ left: r.left - pad, top: r.top - pad, width: r.width + pad * 2, height: r.height + pad * 2, boxShadow: "0 0 0 9999px rgba(22,8,9,0.62)" }}
        />
      )}
      {!r && <div className="absolute inset-0 bg-[#160809]/60" />}
      <div className="d-pop absolute rounded-2xl bg-[var(--d-paper)] p-4 shadow-2xl" style={tipStyle}>
        <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--d-gold-2)]">{step + 1} / {STEPS.length}</div>
        <div className="mt-1 text-base font-extrabold">{s.title}</div>
        <p className="mt-1 text-sm text-[var(--d-muted)]">{s.text}</p>
        <div className="mt-3 flex items-center gap-2">
          <button onClick={done} className="text-xs font-semibold text-[var(--d-muted)]">Skip</button>
          <span className="flex-1" />
          {step > 0 && <button onClick={() => setStep(step - 1)} className="d-btn d-btn-ghost d-btn-sm">Back</button>}
          <button onClick={() => (step + 1 >= STEPS.length ? done() : setStep(step + 1))} className="d-btn d-btn-maroon d-btn-sm">{step + 1 >= STEPS.length ? "Done" : "Next"}</button>
        </div>
      </div>
    </div>
  );
}
