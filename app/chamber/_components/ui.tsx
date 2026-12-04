"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { COMMITTEE_LOGOS, flagUrl, initials } from "@/lib/dais/countries";
import { setNotifier } from "../_lib/store";

// ─── Flag / avatar ────────────────────────────────────────────────

export function Flag({ iso, name, size = 28, className, ring }: { iso: string | null | undefined; name: string; size?: number; className?: string; ring?: boolean }) {
  const url = flagUrl(iso);
  const style = { width: size, height: size, minWidth: size };
  if (url) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={url}
        alt=""
        title={name}
        width={size}
        height={size}
        loading="lazy"
        decoding="async"
        draggable={false}
        style={style}
        className={cn("rounded-full object-cover shadow-[0_1px_3px_rgba(0,0,0,0.25)]", ring && "ring-2 ring-white", className)}
      />
    );
  }
  return (
    <span
      title={name}
      style={{ ...style, fontSize: Math.max(9, size * 0.36) }}
      className={cn("inline-flex select-none items-center justify-center rounded-full bg-[var(--d-gold-soft)] font-bold text-[var(--d-gold-2)] ring-1 ring-[var(--d-gold)]/40", ring && "ring-2 ring-white", className)}
    >
      {initials(name)}
    </span>
  );
}

export function CommitteeIcon({ icon, size = 44, className }: { icon: string | null; size?: number; className?: string }) {
  if (icon && COMMITTEE_LOGOS.has(icon)) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={`/chamber/committees/${icon}.png`}
        alt=""
        width={size}
        height={size}
        loading="lazy"
        decoding="async"
        draggable={false}
        style={{ width: size, height: size, minWidth: size, padding: Math.max(2, Math.round(size * 0.1)) }}
        className={cn("rounded-full bg-white object-contain shadow-md ring-1 ring-black/5", className)}
      />
    );
  }
  if (icon) return <Flag iso={icon} name="Committee" size={size} className={cn("shadow-md", className)} />;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src="/images/SMJMUNLOGOFILE.png" alt="" width={size} height={size} style={{ width: size, height: size }} className={cn("rounded-full bg-white object-contain p-1", className)} />
  );
}

// ─── Modal ────────────────────────────────────────────────────────

export function Modal({
  open, onClose, children, className, title, wide, dark,
}: { open: boolean; onClose: () => void; children: ReactNode; className?: string; title?: ReactNode; wide?: boolean; dark?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  // Portal out of the tree: a modal opened from inside the sticky header (backdrop-blur
  // makes it a containing block for `fixed`) would otherwise be centred on the header.
  const node = (
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-3 sm:p-6 d-fade" role="dialog" aria-modal="true">
      <button aria-label="Close" className={cn("absolute inset-0 cursor-default", dark ? "bg-[#0a0405]/80" : "bg-[#160809]/55 backdrop-blur-[2px]")} onClick={onClose} />
      <div
        className={cn(
          "d-pop relative flex max-h-[92vh] w-full flex-col overflow-hidden rounded-[1.4rem] border border-[var(--d-line)] bg-[var(--d-bg)] shadow-2xl",
          wide ? "max-w-5xl" : "max-w-xl",
          className
        )}
      >
        {title !== undefined && (
          <div className="flex items-center justify-between gap-3 border-b border-[var(--d-line)] px-5 py-4">
            <div className="min-w-0 text-lg font-extrabold tracking-tight">{title}</div>
            <IconBtn label="Close" onClick={onClose}>
              <X size={18} />
            </IconBtn>
          </div>
        )}
        <div className="d-scroll min-h-0 flex-1 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
  if (typeof document === "undefined") return node;
  // Into the .dais root (not <body>) so the --d-* theme variables still apply.
  return createPortal(node, document.querySelector(".dais") ?? document.body);
}

// ─── Popover (anchored to a trigger) ──────────────────────────────

export function Popover({
  open, onClose, anchor, children, className, side = "top", align = "end",
}: { open: boolean; onClose: () => void; anchor: React.RefObject<HTMLElement | null>; children: ReactNode; className?: string; side?: "top" | "bottom"; align?: "start" | "end" | "center" }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    if (!open || !anchor.current) return;
    const place = () => {
      const a = anchor.current!.getBoundingClientRect();
      const el = ref.current;
      const w = el?.offsetWidth ?? 280;
      const h = el?.offsetHeight ?? 200;
      let left = align === "end" ? a.right - w : align === "start" ? a.left : a.left + a.width / 2 - w / 2;
      left = Math.max(8, Math.min(window.innerWidth - w - 8, left));
      let top = side === "top" ? a.top - h - 10 : a.bottom + 10;
      if (top < 8) top = a.bottom + 10;
      if (top + h > window.innerHeight - 8) top = Math.max(8, a.top - h - 10);
      setPos({ left, top });
    };
    place();
    const id = requestAnimationFrame(place);
    window.addEventListener("resize", place);
    return () => {
      cancelAnimationFrame(id);
      window.removeEventListener("resize", place);
    };
  }, [open, anchor, side, align]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current?.contains(e.target as Node) || anchor.current?.contains(e.target as Node)) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose, anchor]);
  if (!open) return null;
  return (
    <div
      ref={ref}
      style={{ left: pos?.left ?? -9999, top: pos?.top ?? -9999 }}
      className={cn("d-pop fixed z-[90] w-[290px] rounded-2xl border border-[var(--d-line)] bg-[var(--d-paper)] p-3 text-[var(--d-ink)] shadow-[0_24px_60px_-20px_rgba(22,8,9,0.55)]", className)}
    >
      {children}
    </div>
  );
}

// ─── Small controls ───────────────────────────────────────────────

export function IconBtn({ label, onClick, children, className, active, disabled, dark }: { label: string; onClick?: () => void; children: ReactNode; className?: string; active?: boolean; disabled?: boolean; dark?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition disabled:opacity-40",
        dark ? "text-[var(--d-side-muted)] hover:bg-white/10 hover:text-white" : "text-[var(--d-ink)] hover:bg-[var(--d-bg-2)]",
        active && (dark ? "bg-white/10 text-white" : "bg-[var(--d-gold-soft)] text-[var(--d-gold-2)]"),
        className
      )}
    >
      {children}
    </button>
  );
}

export function Toggle({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label?: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={cn("relative h-6 w-11 shrink-0 rounded-full transition disabled:opacity-40", on ? "bg-[var(--d-maroon)]" : "bg-[var(--d-line-2)]")}
    >
      <span className={cn("absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all", on ? "left-[22px]" : "left-0.5")} />
    </button>
  );
}

export function Seg<T extends string | number>({ value, options, onChange, className, size = "md" }: { value: T; options: { v: T; label: ReactNode; title?: string }[]; onChange: (v: T) => void; className?: string; size?: "sm" | "md" }) {
  return (
    <div className={cn("inline-flex flex-wrap gap-1 rounded-xl bg-[var(--d-bg-2)] p-1", className)}>
      {options.map((o) => (
        <button
          key={String(o.v)}
          type="button"
          title={o.title}
          onClick={() => onChange(o.v)}
          className={cn(
            "rounded-lg font-semibold transition",
            size === "sm" ? "px-2 py-1 text-[11px]" : "px-3 py-1.5 text-xs",
            value === o.v ? "bg-[var(--d-ink)] text-white shadow" : "text-[var(--d-muted)] hover:text-[var(--d-ink)]"
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Presets({ values, value, onPick, fmt }: { values: number[]; value?: number; onPick: (v: number) => void; fmt: (v: number) => string }) {
  return (
    <div className="flex flex-wrap gap-1">
      {values.map((v) => (
        <button
          key={v}
          type="button"
          onClick={() => onPick(v)}
          className={cn(
            "rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition",
            v === value ? "border-[var(--d-ink)] bg-[var(--d-ink)] text-white" : "border-[var(--d-line)] bg-[var(--d-paper)] text-[var(--d-muted)] hover:border-[var(--d-gold)]"
          )}
        >
          {fmt(v)}
        </button>
      ))}
    </div>
  );
}

export function MinSec({ value, onChange, label }: { value: number; onChange: (sec: number) => void; label?: string }) {
  const m = Math.floor(value / 60);
  const s = value % 60;
  const box = "w-14 rounded-lg border border-[var(--d-line)] bg-[var(--d-paper)] px-2 py-1.5 text-center text-lg font-bold tnum focus:border-[var(--d-gold)] focus:outline-none";
  return (
    <div className="flex items-center gap-2" aria-label={label}>
      <input className={box} inputMode="numeric" value={m} onChange={(e) => onChange(Math.max(0, Number(e.target.value.replace(/\D/g, "") || 0)) * 60 + s)} aria-label="minutes" />
      <span className="text-xs text-[var(--d-muted)]">min</span>
      <input className={box} inputMode="numeric" value={s} onChange={(e) => onChange(m * 60 + Math.min(59, Number(e.target.value.replace(/\D/g, "") || 0)))} aria-label="seconds" />
      <span className="text-xs text-[var(--d-muted)]">sec</span>
    </div>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <span className={cn("inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-r-transparent", className)} />;
}

/** Full-area loader: delegates' placards rising in a wave, like a roll call. */
export function PageLoader({ label = "Taking the roll call", full, className }: { label?: string; full?: boolean; className?: string }) {
  return (
    <div role="status" aria-live="polite" className={cn("flex flex-col items-center justify-center gap-5", full ? "min-h-[100dvh]" : "py-16", className)}>
      <div className="d-placards" aria-hidden>
        {"SMJMUN".split("").map((ch, i) => (
          <div key={i} className="d-placard">
            <span className="d-placard-sign"><b>{ch}</b><i /></span>
            <em />
          </div>
        ))}
      </div>
      <span className="d-placards-label">{label}</span>
    </div>
  );
}

export function Info({ text }: { text: string }) {
  return (
    <span title={text} className="ml-1 inline-flex h-3.5 w-3.5 cursor-help items-center justify-center rounded-full border border-[var(--d-line-2)] text-[8px] font-bold text-[var(--d-muted)]">
      i
    </span>
  );
}

// ─── Toaster ──────────────────────────────────────────────────────

export function Toaster() {
  const [items, setItems] = useState<{ id: number; msg: string; kind: "error" | "ok" }[]>([]);
  useEffect(() => {
    setNotifier((msg, kind = "ok") => {
      const id = Date.now() + Math.random();
      setItems((x) => [...x.filter((i) => i.msg !== msg).slice(-2), { id, msg, kind }]);
      setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), kind === "error" ? 4500 : 2600);
    });
  }, []);
  return (
    <div className="pointer-events-none fixed bottom-4 left-1/2 z-[120] flex w-[min(92vw,420px)] -translate-x-1/2 flex-col gap-2" aria-live="polite">
      {items.map((t) => (
        <div
          key={t.id}
          role={t.kind === "error" ? "alert" : "status"}
          className={cn(
            "d-pop rounded-2xl px-4 py-3 text-sm font-medium shadow-2xl",
            t.kind === "error" ? "bg-[var(--d-maroon)] text-white" : "bg-[var(--d-ink)] text-white"
          )}
        >
          {t.msg}
        </div>
      ))}
    </div>
  );
}

/** Country/seat autocomplete input. */
export function SeatSearch({
  options, onPick, placeholder, className, autoFocus, inputClassName, onEnterRaw, dark, below,
}: {
  options: { id: string; name: string; iso: string | null; hint?: string }[];
  onPick: (id: string) => void;
  placeholder: string;
  className?: string;
  autoFocus?: boolean;
  inputClassName?: string;
  onEnterRaw?: (text: string) => void;
  dark?: boolean;
  below?: boolean;
}) {
  const [q, setQ] = useState("");
  const [hi, setHi] = useState(0);
  const [open, setOpen] = useState(false);
  const norm = (x: string) => x.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const n = norm(q.trim());
  const list = n
    ? options
        .map((o) => {
          const k = norm(o.name);
          const s = k.startsWith(n) ? 3 : k.split(/\s+/).some((w) => w.startsWith(n)) ? 2 : k.includes(n) ? 1 : 0;
          return { o, s };
        })
        .filter((x) => x.s)
        .sort((a, b) => b.s - a.s || a.o.name.localeCompare(b.o.name))
        .slice(0, 7)
        .map((x) => x.o)
    : [];
  const pick = (id: string) => {
    onPick(id);
    setQ("");
    setHi(0);
  };
  return (
    <div className={cn("relative", className)}>
      <input
        autoFocus={autoFocus}
        value={q}
        placeholder={placeholder}
        onChange={(e) => {
          setQ(e.target.value);
          setHi(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setHi((h) => Math.min(list.length - 1, h + 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setHi((h) => Math.max(0, h - 1));
          } else if (e.key === "Enter") {
            e.preventDefault();
            if (list[hi]) pick(list[hi].id);
            else if (q.trim() && onEnterRaw) {
              onEnterRaw(q.trim());
              setQ("");
            }
          } else if (e.key === "Escape") setQ("");
        }}
        className={cn("d-input", inputClassName)}
      />
      {open && list.length > 0 && (
        <div className={cn("d-pop absolute left-0 right-0 z-50 overflow-hidden rounded-xl border shadow-xl", below ? "top-full mt-1" : "bottom-full mb-1", dark ? "border-white/10 bg-[var(--d-side-2)] text-white" : "border-[var(--d-line)] bg-[var(--d-paper)]")}>
          {list.map((o, i) => (
            <button
              key={o.id}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(o.id)}
              onMouseEnter={() => setHi(i)}
              className={cn("flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm", i === hi && (dark ? "bg-white/10" : "bg-[var(--d-bg-2)]"))}
            >
              <Flag iso={o.iso} name={o.name} size={20} />
              <span className="flex-1 truncate font-medium">{o.name}</span>
              {o.hint && <span className="text-[10px] uppercase tracking-wider opacity-60">{o.hint}</span>}
              {i === hi && <span className="text-[10px] opacity-50">Enter ↵</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
