import Image from "next/image";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { Container, d } from "./primitives";

/* Shared inner-page hero: breadcrumb, kicker, Playfair title, lede, and an
   optional photo that sits behind a left-weighted gradient. */
export function PageHero({
  kicker,
  title,
  lede,
  image,
  imageAlt = "",
  crumbs = [],
  children,
  compact,
}: {
  kicker: string;
  title: React.ReactNode;
  lede?: React.ReactNode;
  image?: string;
  imageAlt?: string;
  crumbs?: { label: string; href?: string }[];
  children?: React.ReactNode;
  compact?: boolean;
}) {
  return (
    <section className={`grain relative overflow-hidden bg-[#0A0A0A] ${compact ? "pb-14 pt-36 md:pt-40" : "flex min-h-[78svh] items-end pb-16 pt-36 md:pb-24"}`}>
      {image && (
        <>
          <Image src={image} alt={imageAlt} fill priority sizes="100vw" quality={70} className="hero-kenburns object-cover" />
          <div className="absolute inset-0 bg-[linear-gradient(90deg,rgba(10,10,10,.95)_0%,rgba(10,10,10,.75)_50%,rgba(10,10,10,.35)_100%)]" />
          <div className="absolute inset-x-0 bottom-0 h-48 bg-gradient-to-t from-[#0A0A0A] to-transparent" />
        </>
      )}
      {!image && <div className="glow-gold pointer-events-none absolute -right-40 -top-40 size-[640px]" aria-hidden />}
      <Container className="relative">
        {crumbs.length > 0 && (
          <nav aria-label="Breadcrumb" className="site-rise mb-8 flex items-center gap-2 text-[11px] uppercase tracking-[0.18em] text-white/45">
            <Link href="/" className="hover:text-[#BB8B57]">Home</Link>
            {crumbs.map((c) => (
              <span key={c.label} className="flex items-center gap-2">
                <ChevronRight size={12} />
                {c.href ? <Link href={c.href} className="hover:text-[#BB8B57]">{c.label}</Link> : <span className="text-white/70">{c.label}</span>}
              </span>
            ))}
          </nav>
        )}
        <p className="kicker site-rise" style={d(0)}>{kicker}</p>
        <h1 className="display site-rise mt-6 max-w-4xl text-[clamp(2.6rem,7vw,6rem)] !leading-[0.98]" style={d(1)}>
          {title}
        </h1>
        {lede && (
          <p className="site-rise mt-8 max-w-2xl border-t border-white/15 pt-6 text-base leading-relaxed text-white/75 md:text-lg" style={d(2)}>
            {lede}
          </p>
        )}
        {children && <div className="site-rise mt-8" style={d(3)}>{children}</div>}
      </Container>
    </section>
  );
}
