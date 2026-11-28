import Link from "next/link";
import { cn } from "@/lib/utils";

export function Brand({ dark, className }: { dark?: boolean; className?: string }) {
  return (
    <Link href="/chamber" className={cn("inline-flex items-center gap-2.5", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/SMJMUNLOGOFILE.png" alt="SMJMUN" width={34} height={34} className="h-[34px] w-[34px] rounded-full bg-white object-contain p-0.5" />
      <span className="leading-none">
        <span className={cn("block text-[15px] font-extrabold tracking-tight", dark ? "text-white" : "text-[var(--d-ink)]")}>
          SMJ <span className="font-display italic text-[var(--d-gold)]">Chamber</span>
        </span>
        <span className={cn("block text-[9px] font-semibold uppercase tracking-[0.18em]", dark ? "text-white/50" : "text-[var(--d-muted)]")}>SMJMUN committee console</span>
      </span>
    </Link>
  );
}

/** Gavel mark used in empty states and the tutorial. */
export function GavelMark({ size = 72 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 72 72" aria-hidden>
      <circle cx="36" cy="36" r="35" fill="#F3E6D3" stroke="#BB8B57" strokeWidth="1.5" />
      <g transform="rotate(-38 36 36)">
        <rect x="22" y="20" width="28" height="13" rx="3" fill="#83090E" />
        <rect x="19" y="21.5" width="4" height="10" rx="1.5" fill="#5A0609" />
        <rect x="49" y="21.5" width="4" height="10" rx="1.5" fill="#5A0609" />
        <rect x="34" y="32" width="4.5" height="24" rx="2" fill="#BB8B57" />
      </g>
      <rect x="18" y="52" width="36" height="6" rx="3" fill="#18171C" />
    </svg>
  );
}
