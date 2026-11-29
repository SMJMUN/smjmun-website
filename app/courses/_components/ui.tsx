"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

// ─── API helper ────────────────────────────────────────────────────

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function api<T = unknown>(path: string, body?: unknown, method?: string): Promise<T> {
  const init: RequestInit = { method: method ?? (body === undefined ? "GET" : "POST"), cache: "no-store" };
  if (body instanceof FormData) init.body = body;
  else if (body !== undefined) {
    init.body = JSON.stringify(body);
    init.headers = { "content-type": "application/json" };
  }
  let res: Response;
  try {
    res = await fetch(path, init);
  } catch {
    throw new ApiError(0, "Network error — check your connection and try again.");
  }
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    /* empty */
  }
  if (!res.ok) {
    if (res.status === 401 && typeof window !== "undefined") {
      window.location.href = `/courses/login?next=${encodeURIComponent(window.location.pathname)}`;
    }
    throw new ApiError(res.status, (json as { error?: string })?.error ?? `Request failed (${res.status})`);
  }
  return json as T;
}

// ─── Toasts ────────────────────────────────────────────────────────

type Toast = { id: number; kind: "ok" | "error"; text: string };
let pushToast: ((t: Omit<Toast, "id">) => void) | null = null;

export const toast = {
  ok: (text: string) => pushToast?.({ kind: "ok", text }),
  error: (text: string) => pushToast?.({ kind: "error", text }),
};

export function Toaster() {
  const [items, setItems] = useState<Toast[]>([]);
  useEffect(() => {
    pushToast = (t) => {
      const id = Date.now() + Math.random();
      setItems((x) => [...x.slice(-3), { ...t, id }]);
      setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), t.kind === "error" ? 6000 : 3000);
    };
    return () => {
      pushToast = null;
    };
  }, []);
  return (
    <div className="fixed bottom-4 right-4 left-4 sm:left-auto z-[100] flex flex-col gap-2 sm:w-[380px]" aria-live="polite">
      {items.map((t) => (
        <div
          key={t.id}
          role={t.kind === "error" ? "alert" : "status"}
          className={cn(
            "rounded-2xl border px-4 py-3 text-sm shadow-2xl backdrop-blur",
            t.kind === "error"
              ? "border-[#83090E]/60 bg-[#fbeceb]/95 text-red-800"
              : "border-[#BB8B57]/50 bg-paper/95 text-ink"
          )}
        >
          {t.text}
        </div>
      ))}
    </div>
  );
}

/** Run an async action with busy state + toast feedback. */
export function useAction() {
  const [busy, setBusy] = useState<string | null>(null);
  const run = useCallback(
    async <T,>(key: string, fn: () => Promise<T>, success?: string | ((r: T) => string | undefined)) => {
      setBusy(key);
      try {
        const r = await fn();
        const msg =
          typeof success === "function" ? success(r) : success ?? (r as { message?: string })?.message;
        if (msg) toast.ok(msg);
        return r;
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Something went wrong.");
        return undefined;
      } finally {
        setBusy(null);
      }
    },
    []
  );
  return { busy, run };
}

// ─── Primitives ────────────────────────────────────────────────────

type BtnVariant = "primary" | "secondary" | "ghost" | "danger" | "gold";
export function Button({
  variant = "secondary",
  size = "md",
  busy,
  className,
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; size?: "sm" | "md" | "lg"; busy?: boolean }) {
  return (
    <button
      {...props}
      disabled={props.disabled || busy}
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-[14px] font-medium tracking-[0.02em] transition-all duration-300 ease-[cubic-bezier(0.25,0.1,0.25,1)] disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#BB8B57]/60 whitespace-nowrap",
        size === "sm" && "h-8 px-3 text-xs",
        size === "md" && "h-10 px-4 text-sm",
        size === "lg" && "h-12 px-6 text-[15px]",
        variant === "primary" && "bg-[#83090E] text-white hover:opacity-90 enabled:hover:-translate-y-px",
        variant === "gold" && "bg-[#BB8B57] text-[#0A0A0A] hover:bg-[#c99a66]",
        variant === "secondary" && "border border-[#BB8B57]/70 text-ink hover:bg-[#BB8B57]/12",
        variant === "ghost" && "text-ink/76 hover:text-ink hover:bg-ink/[0.035]",
        variant === "danger" && "border border-[#83090E]/80 text-red-700 hover:bg-[#83090E]/25",
        className
      )}
    >
      {busy ? <Spinner /> : null}
      {children}
    </button>
  );
}

export function Spinner({ className }: { className?: string }) {
  return (
    <span
      className={cn("inline-block size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent", className)}
      aria-hidden
    />
  );
}

export function Card({ className, children, ...p }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div {...p} className={cn("min-w-0 rounded-[20px] border border-line bg-paper p-5", className)}>
      {children}
    </div>
  );
}

export function Label({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn("section-label block !text-[10px] !tracking-[0.28em]", className)}>{children}</span>;
}

export function SectionTitle({ label, title, action, className }: { label?: string; title: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn("mb-4 flex flex-wrap items-end justify-between gap-3", className)}>
      <div className="min-w-0">
        {label && <Label className="mb-1.5">{label}</Label>}
        <h2 className="text-xl text-ink sm:text-2xl">{title}</h2>
      </div>
      {action}
    </div>
  );
}

const BADGE: Record<string, string> = {
  gold: "border-[#BB8B57]/50 text-[#8a6238] bg-[#BB8B57]/10",
  red: "border-[#83090E]/70 text-red-700 bg-[#83090E]/20",
  green: "border-emerald-500/40 text-emerald-700 bg-emerald-500/10",
  amber: "border-amber-500/40 text-amber-800 bg-amber-500/10",
  blue: "border-sky-500/40 text-sky-700 bg-sky-500/10",
  muted: "border-line text-ink/70 bg-ink/[0.021]",
};
export function Badge({ tone = "muted", children, className }: { tone?: keyof typeof BADGE; children: ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] whitespace-nowrap", BADGE[tone], className)}>
      {children}
    </span>
  );
}

const fieldCls =
  "w-full rounded-[12px] border border-line bg-cream px-3 py-2 text-sm text-ink placeholder:text-ink/45 outline-none transition focus:border-[#BB8B57]/70 focus:ring-2 focus:ring-[#BB8B57]/20 disabled:opacity-50";

export function Field({ label, hint, children, className }: { label: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={cn("block", className)}>
      <span className="mb-1.5 block text-xs font-medium text-ink/76">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-ink/55">{hint}</span>}
    </label>
  );
}

export function Input(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cn(fieldCls, "h-10", props.className)} />;
}
export function Textarea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={cn(fieldCls, "min-h-[90px] resize-y", props.className)} />;
}
export function Select(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={cn(fieldCls, "h-10 [&>option]:bg-paper", props.className)} />;
}
export function Checkbox({ label, ...props }: React.InputHTMLAttributes<HTMLInputElement> & { label: ReactNode }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-ink/84">
      <input type="checkbox" {...props} className="size-4 accent-[#BB8B57]" />
      {label}
    </label>
  );
}

export function Stat({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: "gold" | "red" | "default" }) {
  return (
    <div className="rounded-[18px] border border-line bg-paper p-4">
      <div className="text-[11px] uppercase tracking-[0.16em] text-ink/62">{label}</div>
      <div
        className={cn(
          "mt-1 font-[family-name:var(--font-playfair)] text-3xl font-bold leading-none",
          tone === "gold" ? "text-[#a57541]" : tone === "red" ? "text-red-700" : "text-ink"
        )}
      >
        {value}
      </div>
      {sub && <div className="mt-1.5 text-xs text-ink/60">{sub}</div>}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-[18px] border border-dashed border-line px-5 py-8 text-center">
      <div className="text-sm font-medium text-ink/84">{title}</div>
      {children && <div className="mt-1 text-xs text-ink/60">{children}</div>}
    </div>
  );
}

export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
}: {
  tabs: { id: T; label: string; count?: number; alert?: boolean }[];
  value: T;
  onChange: (t: T) => void;
}) {
  return (
    <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0" role="tablist">
      <div className="flex min-w-max gap-1 border-b border-line">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={value === t.id}
            onClick={() => onChange(t.id)}
            className={cn(
              "relative -mb-px flex items-center gap-2 border-b-2 px-3.5 py-2.5 text-sm transition",
              value === t.id ? "border-[#BB8B57] text-ink" : "border-transparent text-ink/65 hover:text-ink"
            )}
          >
            {t.label}
            {t.count !== undefined && (
              <span className={cn("rounded-full px-1.5 text-[10px] font-semibold", t.alert ? "bg-[#83090E] text-white" : "bg-ink/[0.07] text-ink/76")}>
                {t.count}
              </span>
            )}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Keep the latest onClose without re-running the effect: parents pass inline
  // callbacks and re-render on every live poll, which must not steal focus.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onCloseRef.current();
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    ref.current?.querySelector<HTMLElement>("input,select,textarea")?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/70 p-0 backdrop-blur-sm sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cn(
          "max-h-[92vh] w-full overflow-y-auto rounded-t-[24px] border border-line bg-paper p-5 shadow-2xl sm:rounded-[24px] sm:p-6",
          wide ? "sm:max-w-3xl" : "sm:max-w-lg"
        )}
      >
        <div className="mb-4 flex items-start justify-between gap-4">
          <h3 className="text-xl text-ink">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            className="flex size-8 shrink-0 items-center justify-center rounded-[8px] text-ink/62 transition hover:bg-ink/[0.07] hover:text-ink"
            aria-label="Close"
          >
            <X className="size-4" strokeWidth={2.25} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** Confirm dialog driven by a promise. */
export function useConfirm() {
  const [state, setState] = useState<{ text: string; resolve: (v: boolean) => void; danger?: boolean } | null>(null);
  const confirm = useCallback(
    (text: string, danger?: boolean) => new Promise<boolean>((resolve) => setState({ text, resolve, danger })),
    []
  );
  const node = (
    <Modal open={!!state} onClose={() => { state?.resolve(false); setState(null); }} title="Please confirm">
      <p className="mb-6 text-sm text-ink/80">{state?.text}</p>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={() => { state?.resolve(false); setState(null); }}>Cancel</Button>
        <Button variant={state?.danger ? "primary" : "gold"} onClick={() => { state?.resolve(true); setState(null); }}>Confirm</Button>
      </div>
    </Modal>
  );
  return { confirm, confirmNode: node };
}

// ─── Formatting ────────────────────────────────────────────────────

export function fmtClock(ms: number) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = h ? String(m).padStart(2, "0") : String(m);
  return `${h ? `${h}:` : ""}${mm}:${String(s).padStart(2, "0")}`;
}

export function fmtDate(iso: string | null | undefined, withTime = true) {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : { year: "numeric" }),
  });
}

export const humanize = (s: string) =>
  s.toLowerCase().replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

export function downloadHref(path: string) {
  return path;
}
