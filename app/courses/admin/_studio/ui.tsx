"use client";

import {
  Ellipsis,
  ImagePlus,
  Loader2,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";

/**
 * Course Studio UI kit. Same palette as the rest of SMJMUN (black, gold
 * #BB8B57, maroon #83090E, Playfair headings) with clearer affordances:
 * every action is an icon + label button, rarer ones live in a "More" menu.
 */

/**
 * Numbers (prices, counts, stats): clean sans with straight, equal-width
 * digits. Playfair's old-style figures dip below the line and read poorly.
 */
export const NUM =
  "font-[family-name:var(--font-montserrat)] font-semibold tabular-nums lining-nums tracking-tight";

/** Stat tile used across the studio. */
export function StatTile({
  icon: Icon,
  label,
  value,
  sub,
  tone,
}: {
  icon?: LucideIcon;
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  tone?: "gold" | "red";
}) {
  return (
    <div className="rounded-[18px] border border-line bg-paper p-4">
      <div className="flex items-center gap-2 text-[11px] uppercase tracking-[0.16em] text-ink/60">
        {Icon && <Icon className="size-3.5 text-[#a57541]" />} {label}
      </div>
      <div
        className={cn(
          "mt-2 text-[28px] leading-none",
          NUM,
          tone === "gold"
            ? "text-[#a57541]"
            : tone === "red"
              ? "text-red-700"
              : "text-ink",
        )}
      >
        {value}
      </div>
      {sub && <div className="mt-1.5 text-[11.5px] text-ink/55">{sub}</div>}
    </div>
  );
}

// ─── Buttons ───────────────────────────────────────────────────────

type BtnVariant =
  "primary" | "gold" | "outline" | "ghost" | "danger" | "subtle";
const BTN: Record<BtnVariant, string> = {
  primary:
    "bg-[#83090E] text-white shadow-[0_8px_24px_-12px_rgba(131,9,14,0.9)] enabled:hover:bg-[#9a0b11]",
  gold: "bg-[#BB8B57] text-[#0A0A0A] shadow-[0_8px_24px_-12px_rgba(187,139,87,0.8)] enabled:hover:bg-[#c99a66]",
  outline:
    "border border-line-2 bg-ink/[0.015] text-ink/90 enabled:hover:border-[#BB8B57]/70 enabled:hover:bg-[#BB8B57]/[0.08]",
  ghost: "text-ink/72 enabled:hover:bg-ink/[0.042] enabled:hover:text-ink",
  danger:
    "border border-[#83090E]/70 text-red-700 enabled:hover:bg-[#83090E]/25",
  subtle: "bg-ink/[0.042] text-ink/88 enabled:hover:bg-ink/[0.07]",
};

export function Btn({
  icon: Icon,
  children,
  variant = "outline",
  size = "md",
  busy,
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  icon?: LucideIcon;
  variant?: BtnVariant;
  size?: "sm" | "md" | "lg";
  busy?: boolean;
}) {
  return (
    <button
      type="button"
      {...props}
      disabled={props.disabled || busy}
      className={cn(
        "inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-[12px] font-medium transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#BB8B57]/60 disabled:cursor-not-allowed disabled:opacity-40",
        size === "sm" && "h-8 px-3 text-[12.5px]",
        size === "md" && "h-10 px-4 text-sm",
        size === "lg" && "h-12 px-5 text-[15px]",
        BTN[variant],
        className,
      )}
    >
      {busy ? (
        <Loader2 className="size-4 animate-spin" />
      ) : Icon ? (
        <Icon
          className={size === "sm" ? "size-3.5" : "size-4"}
          strokeWidth={2}
        />
      ) : null}
      {children}
    </button>
  );
}

/** A link that looks like <Btn>. */
export function BtnLink({
  icon: Icon,
  children,
  variant = "outline",
  className,
  ...props
}: React.AnchorHTMLAttributes<HTMLAnchorElement> & {
  icon?: LucideIcon;
  variant?: BtnVariant;
}) {
  return (
    <a
      {...props}
      className={cn(
        "inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-[12px] px-4 text-sm font-medium transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#BB8B57]/60",
        BTN[variant],
        className,
      )}
    >
      {Icon && <Icon className="size-4" />}
      {children}
    </a>
  );
}

// ─── "More" menu ───────────────────────────────────────────────────

export type MenuItem =
  | { divider: true }
  | {
      label: string;
      icon?: LucideIcon;
      hint?: string;
      onClick: () => void;
      danger?: boolean;
      disabled?: boolean;
      disabledReason?: string;
    };

const MENU_W = 256;
const GAP = 8;

/**
 * The menu is portalled and `position: fixed` so it never grows the page
 * (an absolute menu near the bottom used to push the document past the
 * dark background). It opens below the button, or above when there's no room.
 */
export function MoreMenu({
  items,
  label = "More",
  size = "sm",
}: {
  items: MenuItem[];
  label?: string;
  size?: "sm" | "md";
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{
    top: number;
    left: number;
    maxHeight: number;
  } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const id = useId();

  useLayoutEffect(() => {
    if (!open) return;
    // Runs before paint, so the menu never shows at a stale position.
    const place = () => {
      const b = ref.current?.getBoundingClientRect();
      const h = menuRef.current?.scrollHeight ?? 0;
      if (!b) return;
      const below = window.innerHeight - b.bottom - GAP * 2;
      const above = b.top - GAP * 2;
      const up = below < h && above > below;
      const maxHeight = Math.max(160, up ? above : below);
      const top = up
        ? Math.max(GAP, b.top - GAP - Math.min(h, maxHeight))
        : b.bottom + GAP;
      const left = Math.min(
        Math.max(GAP, b.right - MENU_W),
        window.innerWidth - MENU_W - GAP,
      );
      setPos({ top, left, maxHeight });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!ref.current?.contains(t) && !menuRef.current?.contains(t))
        setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <div className="relative" ref={ref}>
      <Btn
        icon={Ellipsis}
        size={size}
        variant="outline"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
      >
        {label}
      </Btn>
      {open &&
        createPortal(
          <div
            id={id}
            role="menu"
            ref={menuRef}
            style={{
              position: "fixed",
              width: MENU_W,
              top: pos?.top ?? 0,
              left: pos?.left ?? 0,
              maxHeight: pos?.maxHeight,
              visibility: pos ? "visible" : "hidden",
            }}
            className="z-[60] lining-nums overflow-y-auto rounded-[16px] border border-line bg-paper p-1.5 text-ink shadow-[0_24px_60px_-20px_rgba(24,23,28,0.3)]"
          >
            {items.map((it, i) =>
              "divider" in it ? (
                <div key={i} className="my-1.5 h-px bg-ink/[0.049]" />
              ) : (
                <button
                  key={i}
                  role="menuitem"
                  disabled={it.disabled}
                  title={it.disabled ? it.disabledReason : undefined}
                  onClick={() => {
                    setOpen(false);
                    it.onClick();
                  }}
                  className={cn(
                    "flex w-full items-start gap-3 rounded-[10px] px-3 py-2 text-left text-[13px] transition disabled:cursor-not-allowed disabled:opacity-35",
                    it.danger
                      ? "text-red-700 enabled:hover:bg-[#83090E]/25"
                      : "text-ink/88 enabled:hover:bg-ink/[0.049]",
                  )}
                >
                  {it.icon && (
                    <it.icon
                      className={cn(
                        "mt-0.5 size-4 shrink-0",
                        it.danger ? "text-red-700" : "text-[#a57541]",
                      )}
                    />
                  )}
                  <span className="min-w-0">
                    <span className="block font-medium">{it.label}</span>
                    {(it.hint || (it.disabled && it.disabledReason)) && (
                      <span className="block text-[11px] leading-snug text-ink/55">
                        {it.disabled ? it.disabledReason : it.hint}
                      </span>
                    )}
                  </span>
                </button>
              ),
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}

// ─── Status pill ───────────────────────────────────────────────────

const PILL = {
  green: "border-emerald-400/25 bg-emerald-400/10 text-emerald-700",
  gold: "border-[#BB8B57]/40 bg-[#BB8B57]/10 text-[#8a6238]",
  amber: "border-amber-400/30 bg-amber-400/10 text-amber-800",
  red: "border-[#83090E]/60 bg-[#83090E]/20 text-red-700",
  blue: "border-sky-400/30 bg-sky-400/10 text-sky-700",
  muted: "border-line bg-ink/[0.028] text-ink/65",
} as const;

export function Pill({
  tone = "muted",
  children,
  dot,
  icon: Icon,
  className,
}: {
  tone?: keyof typeof PILL;
  children: ReactNode;
  dot?: boolean;
  icon?: LucideIcon;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-wide",
        PILL[tone],
        className,
      )}
    >
      {dot && <span className="size-1.5 rounded-full bg-current" />}
      {Icon && <Icon className="size-3" strokeWidth={2.4} />}
      {children}
    </span>
  );
}

export const COURSE_STATUS_PILL = {
  DRAFT: { tone: "muted" as const, label: "Draft" },
  PUBLISHED: { tone: "green" as const, label: "Live" },
  ARCHIVED: { tone: "amber" as const, label: "Archived" },
};

// ─── Panels ────────────────────────────────────────────────────────

export function Panel({
  icon: Icon,
  title,
  description,
  actions,
  children,
  className,
}: {
  icon?: LucideIcon;
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "rounded-[22px] border border-line bg-gradient-to-b from-paper to-paper p-5 sm:p-6",
        className,
      )}
    >
      {(title || actions) && (
        <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            {Icon && (
              <span className="flex size-9 shrink-0 items-center justify-center rounded-[11px] border border-[#BB8B57]/25 bg-[#BB8B57]/10 text-[#a57541]">
                <Icon className="size-[18px]" />
              </span>
            )}
            <div className="min-w-0">
              {title && (
                <h2 className="font-[family-name:var(--font-playfair)] text-xl font-bold text-ink">
                  {title}
                </h2>
              )}
              {description && (
                <p className="mt-0.5 text-[13px] leading-relaxed text-ink/62">
                  {description}
                </p>
              )}
            </div>
          </div>
          {actions && (
            <div className="flex flex-wrap items-center gap-2">{actions}</div>
          )}
        </header>
      )}
      {children}
    </section>
  );
}

export function Hint({ children }: { children: ReactNode }) {
  return (
    <p className="mt-1.5 text-[11.5px] leading-relaxed text-ink/55">
      {children}
    </p>
  );
}

// ─── Image drop zone ───────────────────────────────────────────────

export function ImageDrop({
  value,
  onFile,
  onRemove,
  busy,
  aspect = "aspect-video",
  title = "Upload an image",
  hint,
}: {
  value: string | null;
  onFile: (f: File) => void;
  onRemove?: () => void;
  busy?: boolean;
  aspect?: string;
  title?: string;
  hint?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [brokenSrc, setBrokenSrc] = useState<string | null>(null);
  const broken = !!value && brokenSrc === value;
  const pick = () => input.current?.click();
  return (
    <div>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) onFile(f);
        }}
      />
      <div
        role="button"
        tabIndex={0}
        onClick={pick}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && pick()}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          const f = e.dataTransfer.files?.[0];
          if (f) onFile(f);
        }}
        className={cn(
          "group relative w-full cursor-pointer overflow-hidden rounded-[16px] border border-dashed transition",
          aspect,
          over
            ? "border-[#BB8B57] bg-[#BB8B57]/10"
            : "border-line-2 bg-ink/[0.015] hover:border-[#BB8B57]/60",
        )}
      >
        {value && !broken ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={value}
              alt=""
              onError={() => setBrokenSrc(value)}
              className="absolute inset-0 h-full w-full object-cover"
            />
            <div className="absolute inset-0 flex items-center justify-center bg-black/55 opacity-0 transition group-hover:opacity-100">
              <span className="inline-flex items-center gap-2 rounded-full bg-black/70 px-3.5 py-1.5 text-xs font-medium text-white">
                <ImagePlus className="size-4" /> Replace image
              </span>
            </div>
          </>
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center">
            <span className="flex size-11 items-center justify-center rounded-full border border-[#BB8B57]/30 bg-[#BB8B57]/10 text-[#a57541]">
              <ImagePlus className="size-5" />
            </span>
            <span className="text-sm font-medium text-ink/88">{title}</span>
            <span className="text-[11.5px] text-ink/55">
              {hint ?? "Drag & drop or click · JPG, PNG or WebP"}
            </span>
          </div>
        )}
        {busy && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/65">
            <Loader2 className="size-6 animate-spin text-[#a57541]" />
          </div>
        )}
      </div>
      {value && onRemove && (
        <button
          type="button"
          onClick={onRemove}
          className="mt-2 inline-flex items-center gap-1.5 text-[12px] text-ink/60 transition hover:text-red-700"
        >
          <Trash2 className="size-3.5" /> Remove image
        </button>
      )}
    </div>
  );
}

/** Upload a File as a raw body (images), returning parsed JSON or throwing. */
export async function uploadRaw<T>(url: string, file: File): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": file.type },
    body: file,
  });
  const json = (await res.json().catch(() => null)) as
    (T & { error?: string }) | null;
  if (!res.ok) throw new Error(json?.error ?? `Upload failed (${res.status})`);
  return json as T;
}
