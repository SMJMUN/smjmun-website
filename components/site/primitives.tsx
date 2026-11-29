import Image from "next/image";
import Link from "next/link";
import type { CSSProperties } from "react";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { cn } from "@/lib/utils";

/* Shared building blocks for every marketing page. Server components:
   they render HTML only; motion comes from site.css + RevealObserver. */

export const d = (n: number) => ({ "--d": n }) as CSSProperties;

export function Container({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("mx-auto w-full max-w-[1280px] px-5 sm:px-8 lg:px-12", className)}>{children}</div>;
}

export function Section({
  children,
  className,
  id,
  tone = "base",
  grain,
}: {
  children: React.ReactNode;
  className?: string;
  id?: string;
  /** base = #0A0A0A, raised = #111, crimson = brand red band */
  tone?: "base" | "raised" | "crimson" | "none";
  grain?: boolean;
}) {
  const bg = {
    base: "bg-[#0A0A0A]",
    raised: "bg-[#111111]",
    crimson: "bg-[linear-gradient(180deg,#5b0207,#73060b_45%,#83090e)]",
    none: "",
  }[tone];
  return (
    <section id={id} className={cn("relative py-20 md:py-28 lg:py-32", bg, grain && "grain", className)}>
      {children}
    </section>
  );
}

export function Kicker({ children, index, className }: { children: React.ReactNode; index?: string; className?: string }) {
  return (
    <p className={cn("kicker", className)} data-index={index}>
      {children}
    </p>
  );
}

/* Kicker + Playfair heading + optional lede, with staggered reveal. */
export function SectionHeading({
  kicker,
  index,
  title,
  lede,
  align = "left",
  className,
  as: H = "h2",
}: {
  kicker?: string;
  index?: string;
  title: React.ReactNode;
  lede?: React.ReactNode;
  align?: "left" | "center";
  className?: string;
  as?: "h1" | "h2" | "h3";
}) {
  return (
    <div className={cn("max-w-3xl", align === "center" && "mx-auto text-center", className)}>
      {kicker && (
        <div data-reveal="" style={d(0)}>
          <Kicker index={index}>{kicker}</Kicker>
        </div>
      )}
      <H data-reveal="" style={d(1)} className="display mt-5 text-[clamp(2rem,4.6vw,3.6rem)]">
        {title}
      </H>
      {lede && (
        <p data-reveal="" style={d(2)} className={cn("mt-6 max-w-2xl text-[15px] leading-relaxed text-[#B8B8B8] md:text-base", align === "center" && "mx-auto")}>
          {lede}
        </p>
      )}
    </div>
  );
}

export function ArrowLink({
  href,
  children,
  external,
  className,
}: {
  href: string;
  children: React.ReactNode;
  external?: boolean;
  className?: string;
}) {
  const Icon = external ? ArrowUpRight : ArrowRight;
  const inner = (
    <>
      <span>{children}</span>
      <span className="arrow-box" aria-hidden>
        <Icon size={14} strokeWidth={2} />
      </span>
    </>
  );
  return external ? (
    <a href={href} target="_blank" rel="noreferrer" className={cn("arrow-link", className)}>
      {inner}
    </a>
  ) : (
    <Link href={href} className={cn("arrow-link", className)}>
      {inner}
    </Link>
  );
}

export function ButtonLink({
  href,
  children,
  variant = "primary",
  className,
}: {
  href: string;
  children: React.ReactNode;
  variant?: "primary" | "secondary";
  className?: string;
}) {
  return (
    <Link href={href} className={cn("group", variant === "primary" ? "btn-ds-primary" : "btn-ds-secondary", className)}>
      {children}
      <ArrowRight size={16} className="ico ico-nudge" />
    </Link>
  );
}

/* Photo with keyline, optional corner ticks and unmask reveal. */
export function Frame({
  src,
  alt,
  sizes,
  className,
  imgClassName,
  priority,
  ticks,
  reveal = true,
  delay = 0,
}: {
  src: string;
  alt: string;
  sizes: string;
  className?: string;
  imgClassName?: string;
  priority?: boolean;
  ticks?: boolean;
  reveal?: boolean;
  delay?: number;
}) {
  return (
    <div
      className={cn("frame", ticks && "frame-ticks", className)}
      {...(reveal ? { "data-reveal": "mask", style: d(delay) } : {})}
    >
      <Image src={src} alt={alt} fill sizes={sizes} priority={priority} quality={75} className={cn("object-cover", imgClassName)} />
    </div>
  );
}

export function Stat({ value, label, className }: { value: React.ReactNode; label: string; className?: string }) {
  return (
    <div className={className}>
      <p className="font-[family-name:var(--font-sora)] text-[clamp(2rem,3.4vw,3rem)] font-semibold leading-none tracking-tight text-[#BB8B57]">
        {value}
      </p>
      <p className="mt-3 text-[13px] uppercase tracking-[0.16em] text-[#7A7A7A]">{label}</p>
    </div>
  );
}

/* Infinite CSS marquee. Children are rendered twice for a seamless loop. */
export function Marquee({ children, duration = 40, className }: { children: React.ReactNode; duration?: number; className?: string }) {
  return (
    <div className={cn("marquee", className)} data-loop="">
      <div className="marquee-track" style={{ "--marquee-dur": `${duration}s` } as CSSProperties}>
        <div className="flex shrink-0 items-center">{children}</div>
        <div className="flex shrink-0 items-center" aria-hidden>
          {children}
        </div>
      </div>
    </div>
  );
}
