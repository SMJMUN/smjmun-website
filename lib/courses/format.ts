/**
 * Client-safe formatting helpers (no server imports).
 */

const IST = "Asia/Kolkata";

export function formatPrice(paise: number, currency = "INR"): string {
  const rupees = paise / 100;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency,
    maximumFractionDigits: rupees % 1 === 0 ? 0 : 2,
  }).format(rupees);
}

export function formatDuration(totalSec: number | null | undefined): string {
  if (!totalSec || totalSec <= 0) return "—";
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = Math.floor(totalSec % 60);
  if (h) return `${h}h ${m}m`;
  if (m) return `${m}m${s && m < 10 ? ` ${s}s` : ""}`;
  return `${s}s`;
}

export function formatClock(totalSec: number): string {
  const t = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  return `${h ? `${h}:${String(m).padStart(2, "0")}` : m}:${String(s).padStart(2, "0")}`;
}

/** "25 Dec 2026", always in IST (expiry is end of day IST). */
export function formatDateIST(d: Date | string | null | undefined): string {
  if (!d) return "—";
  return new Date(d).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: IST,
  });
}

export function formatDateTimeIST(d: Date | string | null | undefined): string {
  if (!d) return "—";
  return new Date(d).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: IST,
  });
}

export function planDurationLabel(days: number | null | undefined): string {
  if (days === null || days === undefined) return "Lifetime access";
  if (days % 365 === 0) return `${days / 365} year${days === 365 ? "" : "s"} access`;
  if (days % 30 === 0) return `${days / 30} month${days === 30 ? "" : "s"} access`;
  if (days % 7 === 0) return `${days / 7} week${days === 7 ? "" : "s"} access`;
  return `${days} day${days === 1 ? "" : "s"} access`;
}

/** aa***@gmail.com */
export function maskEmail(email: string): string {
  const [user, domain] = email.split("@");
  if (!domain) return email;
  return `${user.slice(0, 2)}***@${domain}`;
}

/** Short code identifying a learner on the watermark. */
export function learnerCode(learnerId: string): string {
  return learnerId.slice(-6).toUpperCase();
}

export function daysLeft(expiresAt: Date | string | null, now = Date.now()): number | null {
  if (!expiresAt) return null;
  return Math.max(0, Math.ceil((new Date(expiresAt).getTime() - now) / 86_400_000));
}

export function slugify(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}
