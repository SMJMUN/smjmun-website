"use client";

import { toast } from "../_lib/store";

/** What each code is for, shown when it is copied. */
const CODE_HELP: Record<"session" | "chair", string> = {
  session: "Session code copied: delegates and chairs enter this first to find the committee.",
  chair: "Chair code copied: only for this committee's Executive Board. Keep it private.",
};

export function copyCode(text: string, kind: "session" | "chair") {
  void navigator.clipboard?.writeText(text);
  toast(CODE_HELP[kind]);
}

/** Message for one committee's Executive Board: their session code, chair code and link. */
export function ebMessage(r: { short: string; code: string; chairPassword: string; event?: string | null }) {
  const link = `${location.origin}/chamber/join?code=${r.code}&as=chair`;
  return [
    `SMJMUN Chamber · ${r.short}${r.event ? ` · ${r.event}` : ""}`,
    `Session code: ${r.code}`,
    `Chair code: ${r.chairPassword}`,
    `Open: ${link}`,
    "Keep the chair code to your Executive Board.",
  ].join("\n");
}

/** Share a committee's codes with its Executive Board (phone share sheet, else WhatsApp). */
export async function shareEbCodes(r: { short: string; code: string; chairPassword: string; event?: string | null }) {
  const text = ebMessage(r);
  if (typeof navigator !== "undefined" && "share" in navigator && /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent)) {
    try {
      await navigator.share({ text });
      return;
    } catch {
      // closed the share sheet: fall through to WhatsApp
    }
  }
  window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
}
