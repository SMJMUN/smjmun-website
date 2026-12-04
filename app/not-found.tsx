import Image from "next/image";
import Link from "next/link";

const GOLD = "#bb8b57";

const quickLinks = [
  { href: "/about", label: "About" },
  { href: "/conferences", label: "Conferences" },
  { href: "/courses", label: "Courses" },
  { href: "/chamber", label: "Chamber" },
  { href: "/gallery", label: "Gallery" },
  { href: "/blogs", label: "Blogs" },
];

export default function NotFound() {
  return (
    <main className="nf relative flex h-[100dvh] items-center justify-center overflow-hidden bg-[#0a0a0a] px-6 pb-6 pt-28 text-white">
      <style>{`
        @keyframes nf-spin { to { transform: rotate(360deg); } }
        @keyframes nf-glow { 0%, 100% { opacity: .35; transform: scale(1); } 50% { opacity: .6; transform: scale(1.06); } }
        @keyframes nf-rise { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: none; } }
        .nf-ring { animation: nf-spin 40s linear infinite; }
        .nf-glow { animation: nf-glow 4s ease-in-out infinite; }
        .nf-rise { animation: nf-rise .7s cubic-bezier(.2,.7,.2,1) both; }
        @media (prefers-reduced-motion: reduce) { .nf-ring, .nf-glow, .nf-rise { animation: none; } }
      `}</style>

      {/* soft gold haze behind the content */}
      <div
        aria-hidden
        className="pointer-events-none absolute left-1/2 top-1/2 h-[720px] w-[720px] -translate-x-1/2 -translate-y-1/2 rounded-full"
        style={{ background: "radial-gradient(circle, rgba(187,139,87,.14) 0%, rgba(187,139,87,0) 62%)" }}
      />

      <div className="relative z-10 flex max-w-xl flex-col items-center text-center">
        {/* logo inside a slowly turning seal ring */}
        <div className="nf-rise relative mb-[2.5vh] h-[min(8rem,16vh)] w-[min(8rem,16vh)]">
          <div aria-hidden className="nf-glow absolute inset-0 rounded-full" style={{ boxShadow: `0 0 70px 6px ${GOLD}55` }} />
          <svg aria-hidden viewBox="0 0 160 160" preserveAspectRatio="xMidYMid meet" className="nf-ring absolute inset-0 h-full w-full">
            <circle cx="80" cy="80" r="77" fill="none" stroke={GOLD} strokeOpacity=".55" strokeWidth="1" strokeDasharray="2 6" />
            <circle cx="80" cy="80" r="72" fill="none" stroke={GOLD} strokeOpacity=".25" strokeWidth="1" />
          </svg>
          <Image
            src="/images/smg-mun-logo.webp"
            alt="SMJMUN"
            width={104}
            height={104}
            priority
            className="absolute left-1/2 top-1/2 h-[81%] w-[81%] -translate-x-1/2 -translate-y-1/2 rounded-full object-cover"
          />
        </div>

        <p className="nf-rise mb-1 text-[11px] font-semibold uppercase tracking-[0.32em]" style={{ color: GOLD, animationDelay: ".08s" }}>
          Point of Order
        </p>

        <p
          className="nf-rise leading-none"
          style={{
            fontFamily: "var(--font-montserrat), var(--font-inter), system-ui, sans-serif",
            fontSize: "clamp(56px, min(14vw, 13vh), 120px)",
            fontWeight: 800,
            letterSpacing: "-0.03em",
            background: `linear-gradient(180deg, #e6c48f 0%, ${GOLD} 55%, #8a6238 100%)`,
            WebkitBackgroundClip: "text",
            backgroundClip: "text",
            color: "transparent",
            animationDelay: ".14s",
          }}
        >
          404
        </p>

        <div className="nf-rise my-[2.2vh] flex items-center gap-3" style={{ animationDelay: ".2s" }} aria-hidden>
          <span className="h-px w-12" style={{ background: `linear-gradient(90deg, transparent, ${GOLD})` }} />
          <span className="h-1.5 w-1.5 rotate-45" style={{ background: GOLD }} />
          <span className="h-px w-12" style={{ background: `linear-gradient(270deg, transparent, ${GOLD})` }} />
        </div>

        <h1
          className="nf-rise text-2xl md:text-3xl"
          style={{ fontFamily: "var(--font-playfair), Georgia, serif", color: "#f6efe3", animationDelay: ".26s" }}
        >
          This page hasn&apos;t answered the roll call.
        </h1>

        <p className="nf-rise mt-3 max-w-md text-[15px] leading-relaxed" style={{ color: "rgba(246,239,227,.65)", animationDelay: ".32s" }}>
          It may have moved, been retired, or be under maintenance. Let&apos;s get you back to the floor.
        </p>

        <div className="nf-rise mt-[3.5vh] flex flex-wrap items-center justify-center gap-3" style={{ animationDelay: ".38s" }}>
          <Link
            href="/"
            className="rounded-md px-7 py-3 text-[15px] font-medium text-[#0a0a0a] transition hover:brightness-110"
            style={{ background: GOLD }}
          >
            Back Home
          </Link>
          <Link
            href="/conferences"
            className="rounded-md border px-7 py-3 text-[15px] font-medium transition hover:bg-white/5"
            style={{ borderColor: `${GOLD}80`, color: "#f6efe3" }}
          >
            Explore Conferences
          </Link>
        </div>

        <nav aria-label="Quick links" className="nf-rise mt-[3vh] flex flex-wrap justify-center gap-x-5 gap-y-2 text-[13px]" style={{ animationDelay: ".44s" }}>
          {quickLinks.map((l) => (
            <Link key={l.href} href={l.href} className="text-white/45 transition hover:text-[#bb8b57]">
              {l.label}
            </Link>
          ))}
        </nav>
      </div>
    </main>
  );
}
