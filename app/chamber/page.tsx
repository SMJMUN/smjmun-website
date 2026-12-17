"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Gavel, ListChecks, Vote, Trophy } from "lucide-react";
import { Brand } from "./_components/Brand";
import { Flag } from "./_components/ui";

export default function DaisHome() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const join = (e: React.FormEvent) => {
    e.preventDefault();
    const c = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (c) router.push(`/chamber/join?code=${c}`);
  };
  return (
    <div className="d-stage relative min-h-[100dvh] overflow-hidden">
      <div className="d-laurel" />
      <header className="relative z-10 mx-auto flex max-w-6xl items-center justify-between px-4 py-5 sm:px-6">
        <Brand />
        <Link href="/chamber/org" className="d-btn d-btn-ghost d-btn-sm">Secretariat General</Link>
      </header>
      <main className="relative z-10 mx-auto grid max-w-6xl items-center gap-12 px-4 pb-16 pt-6 sm:px-6 lg:min-h-[calc(100dvh-90px)] lg:grid-cols-[1fr_1.1fr] lg:pt-0">
        <section>
          <p className="mb-4 text-[11px] font-bold uppercase tracking-[0.22em] text-[var(--d-gold-2)]">SMJMUN · Live committee console</p>
          <h1 className="font-display text-[44px] font-bold leading-[1.02] tracking-tight sm:text-6xl">
            Every committee, <span className="font-display font-semibold italic text-[var(--d-gold)]">in session.</span>
          </h1>
          <p className="mt-5 max-w-md text-[17px] leading-relaxed text-[var(--d-muted)]">
            Roll call, speakers&apos; lists, motions, documents, voting and scoring. One session for the Executive Board, every delegate on their phone.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link href="/chamber/org" className="d-btn d-btn-maroon d-btn-lg">
              Start committee <ArrowRight size={16} />
            </Link>
          </div>
          <form onSubmit={join} className="mt-5 flex max-w-sm items-center gap-2 rounded-2xl border border-[var(--d-line)] bg-[var(--d-paper)] p-1.5 shadow-sm transition focus-within:border-[var(--d-gold)] focus-within:ring-2 focus-within:ring-[var(--d-gold)]/25">
            <input
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="Session code"
              aria-label="Session code"
              maxLength={12}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="characters"
              spellCheck={false}
              className="min-w-0 flex-1 bg-transparent px-3 py-2 text-base font-bold uppercase tracking-[0.25em] placeholder:font-medium placeholder:normal-case placeholder:tracking-normal placeholder:text-[#a89a8d] focus:outline-none focus-visible:!outline-none"
            />
            <button className="d-btn d-btn-ink d-btn-sm" disabled={!code.trim()}>Join</button>
          </form>
          <p className="mt-3 text-xs text-[var(--d-muted)]">Delegates, chairs and faculty advisors join with the session code. No account needed.</p>
          <div className="mt-10 grid max-w-md grid-cols-2 gap-3 text-[13px] text-[var(--d-ink)]">
            {[
              [ListChecks, "Roll call & quorum"],
              [Gavel, "Motions ranked for you"],
              [Vote, "Voting with vetoes & rights"],
              [Trophy, "Scoring for awards"],
            ].map(([Icon, t]) => {
              const I = Icon as typeof Gavel;
              return (
                <div key={t as string} className="flex items-center gap-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--d-gold-soft)] text-[var(--d-gold-2)]">
                    <I size={15} />
                  </span>
                  {t as string}
                </div>
              );
            })}
          </div>
        </section>
        <Preview />
      </main>
    </div>
  );
}

/** Decorative console preview built from real components (no screenshots). */
function Preview() {
  const flags = [["Brazil", "br"], ["Germany", "de"], ["India", "in"], ["Japan", "jp"], ["Nigeria", "ng"], ["South Africa", "za"], ["United States", "us"]] as const;
  return (
    <div className="relative mx-auto w-full max-w-[620px]" aria-hidden>
      <div className="overflow-hidden rounded-[22px] border-[6px] border-[#1a1416] bg-[#1a1416] shadow-[0_40px_80px_-30px_rgba(22,8,9,0.6)]">
        <div className="flex h-[330px] sm:h-[360px]">
          <div className="d-side w-[34%] p-3">
            <div className="mb-3 flex items-center gap-2">
              <Flag iso="un" name="UN" size={26} />
              <div>
                <div className="text-[12px] font-extrabold">WHO</div>
                <div className="text-[8px] text-[var(--d-side-muted)]">Pandemic Preparedness</div>
              </div>
            </div>
            {flags.map(([n, i], k) => (
              <div key={n} className={`mb-1 flex items-center gap-2 rounded-lg px-2 py-1.5 text-[10px] ${k === 0 ? "bg-white/10" : ""}`}>
                <Flag iso={i} name={n} size={16} />
                <span className="flex-1">{n}</span>
                {k === 0 && <span className="text-[7px] font-bold uppercase text-[var(--d-gold)]">Speaking</span>}
              </div>
            ))}
          </div>
          <div className="d-stage relative flex flex-1 flex-col items-center justify-center">
            <div className="absolute top-3 flex gap-1">
              {flags.slice(1, 6).map(([n, i]) => (
                <Flag key={n} iso={i} name={n} size={18} />
              ))}
            </div>
            <Flag iso="br" name="Brazil" size={86} className="d-live-ring" />
            <div className="mt-2 text-lg font-extrabold">Brazil</div>
            <div className="tnum text-5xl font-black tracking-tight">1:30</div>
            <div className="mt-3 h-1 w-40 rounded-full bg-[var(--d-gold)]" />
            <div className="mt-4 flex gap-2">
              <span className="d-btn d-btn-maroon d-btn-sm">Start</span>
              <span className="d-btn d-btn-ink d-btn-sm">Next</span>
            </div>
          </div>
        </div>
      </div>
      <div className="absolute -bottom-8 -left-4 hidden w-[150px] overflow-hidden rounded-[22px] border-[5px] border-[#1a1416] bg-[var(--d-bg)] shadow-2xl sm:block">
        <div className="d-side px-2 py-2 text-[9px] font-bold">WHO · Delegate</div>
        <div className="flex flex-col items-center p-3">
          <Flag iso="de" name="Germany" size={44} />
          <div className="mt-1 text-[10px] font-bold">Germany</div>
          <div className="tnum text-xl font-black">0:42</div>
          <div className="mt-2 grid w-full grid-cols-2 gap-1">
            <span className="rounded bg-[var(--d-gold)] py-1 text-center text-[7px] font-bold text-white">FOR</span>
            <span className="rounded bg-[var(--d-maroon)] py-1 text-center text-[7px] font-bold text-white">AGAINST</span>
          </div>
        </div>
      </div>
    </div>
  );
}
