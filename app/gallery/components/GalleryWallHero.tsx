import Image from "next/image";
import type { CSSProperties } from "react";
import { Container, ButtonLink, d } from "@/components/site/primitives";

const COLS = [
  ["/images/award-updated-11.jpeg", "/images/community-2.jpeg", "/images/ceremony-1.webp", "/images/moment-1.jpeg"],
  ["/images/smj-hero-7.jpeg", "/images/school-mun-updated-2.webp", "/images/award-updated-13.jpeg", "/images/student-training.jpeg"],
  ["/images/ceremony-3.webp", "/images/moment-2.jpeg", "/images/training-updated-2.webp", "/images/community-updated-5.webp"],
];

/* Kinetic photo wall: three columns drift vertically at different speeds
   (pure CSS, paused off-screen) behind the page title. */
export default function GalleryWallHero({ total }: { total: number }) {
  return (
    <section className="relative flex min-h-[92svh] items-end overflow-hidden bg-[#0A0A0A] pb-16 pt-36 md:pb-24" data-loop="">
      <div aria-hidden className="absolute inset-0 grid grid-cols-2 gap-3 px-3 opacity-60 md:left-[38%] md:grid-cols-3">
        {COLS.map((col, c) => (
          <div key={c} className={`wall-col ${c === 2 ? "hidden md:block" : ""}`} style={{ "--wall-dur": `${48 + c * 14}s`, "--wall-dir": c % 2 ? "reverse" : "normal" } as CSSProperties}>
            {[...col, ...col].map((src, i) => (
              <div key={i} className="frame relative mb-3 aspect-[3/4] w-full">
                <Image src={src} alt="" fill sizes="(min-width:768px) 20vw, 50vw" quality={55} className="object-cover" />
              </div>
            ))}
          </div>
        ))}
      </div>
      <div className="absolute inset-0 bg-[linear-gradient(90deg,#0A0A0A_0%,rgba(10,10,10,.92)_38%,rgba(10,10,10,.35)_100%)]" />
      <div className="absolute inset-x-0 bottom-0 h-56 bg-gradient-to-t from-[#0A0A0A] to-transparent" />
      <div className="absolute inset-x-0 top-0 h-40 bg-gradient-to-b from-[#0A0A0A] to-transparent" />

      <Container className="relative">
        <p className="kicker site-rise">The archive</p>
        <h1 className="display site-rise mt-6 max-w-3xl text-[clamp(2.8rem,7.5vw,6.4rem)] !leading-[0.95]" style={d(1)}>
          Every room. <em>Every moment.</em>
        </h1>
        <p className="site-rise mt-8 max-w-lg border-t border-white/15 pt-6 text-base leading-relaxed text-white/75" style={d(2)}>
          Opening ceremonies, late-night caucuses and closing applause, collected from {total > 0 ? `${total} conference collections` : "every SMJMUN conference"}.
        </p>
        <div className="site-rise mt-8" style={d(3)}>
          <ButtonLink href="#collections">Browse collections</ButtonLink>
        </div>
      </Container>
    </section>
  );
}
