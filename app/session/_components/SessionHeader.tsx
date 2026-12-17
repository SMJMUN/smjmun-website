"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { api } from "./ui";

export function SessionHeader({ email }: { email: string | null }) {
  const [busy, setBusy] = useState(false);
  async function signOut() {
    setBusy(true);
    try {
      await api("/api/session/auth/logout", {});
    } finally {
      window.location.href = "/session";
    }
  }
  return (
    <header className="sticky top-0 z-50 border-b border-white/[0.08] bg-[#0A0A0A]/90 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-[1400px] items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        <Link href="/session" className="flex min-w-0 items-center gap-3">
          <span className="relative size-10 shrink-0 overflow-hidden rounded-full bg-white p-0.5">
            <Image src="/images/SMJMUNLOGOFILE.png" alt="SMJMUN" fill sizes="40px" className="object-contain" />
          </span>
          <span className="min-w-0 leading-tight">
            <span className="block font-[family-name:var(--font-playfair)] text-[17px] font-bold text-white">SMJMUN Live Command</span>
            <span className="block text-[10px] uppercase tracking-[0.28em] text-[#BB8B57]">Conference operations</span>
          </span>
        </Link>
        {email && (
          <div className="flex items-center gap-3">
            <span className="hidden max-w-[220px] truncate text-xs text-white/55 sm:block">{email}</span>
            <button
              onClick={signOut}
              disabled={busy}
              className="rounded-[12px] border border-white/15 px-3 py-1.5 text-xs text-white/80 transition hover:border-[#BB8B57] hover:text-white disabled:opacity-50"
            >
              Sign out
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
