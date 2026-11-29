import Image from "next/image";
import type { CSSProperties } from "react";
import { BookOpenText, Gem, HandHeart, Sprout } from "lucide-react";
import Footer from "@/app/components/Footer";
import { PageHero } from "@/components/site/PageHero";
import { WorldMap } from "@/components/site/WorldMap";
import { ButtonLink, Container, Kicker, Section, SectionHeading, d } from "@/components/site/primitives";

const LADDER = ["Public Speaking", "Critical Thinking", "Character", "Responsibility", "Stewardship"];

const PILLARS = [
  { icon: Sprout, title: "Roots Before Reach", body: "Know where you came from before you decide where you're going. Great leadership begins with understanding your values, culture, and integrity." },
  { icon: BookOpenText, title: "Knowledge Before Action", body: "Learn deeply before speaking boldly. Every opinion deserves understanding: we ask delegates to think critically before they act." },
  { icon: Gem, title: "Character Before Credentials", body: "Who you become matters more than what you win. Awards recognise excellence, but character is what defines lasting influence." },
  { icon: HandHeart, title: "Service Before Recognition", body: "Leadership begins where ego ends. Success is measured by the lives improved through your actions, not by applause." },
];

const PHILOSOPHY = [
  { word: "Dare.", color: "text-white", body: "Step beyond comfort, question assumptions, and find the courage to participate." },
  { word: "Rise.", color: "text-[#BB8B57]", body: "Commit to continuous growth, deeper understanding, and responsible leadership." },
  { word: "Impact.", color: "text-[#c8262d]", body: "Use your knowledge, character, and passion to create meaningful change." },
];

export default function AboutView() {
  return (
    <main className="bg-[#0A0A0A] text-white">
      <PageHero
        kicker="About SMJMUN"
        crumbs={[{ label: "About" }]}
        image="/images/community-3.png"
        imageAlt="SMJMUN delegates"
        title={
          <>
            MUN teaches you how to speak. <em>We give you something worth saying.</em>
          </>
        }
        lede="Since 2023, SMJMUN has trained thousands of delegates through conferences, institutional programmes and leadership training."
      />

      {/* Who we are: sticky heading, long-form copy */}
      <Section tone="base">
        <Container className="grid gap-12 lg:grid-cols-[0.8fr_1.2fr] lg:gap-24">
          <div className="lg:sticky lg:top-32 lg:self-start">
            <SectionHeading kicker="Who we are" index="01" title={<>An institution built around <em>purpose.</em></>} />
          </div>
          <div className="space-y-8 text-[17px] leading-[1.85] text-[#B8B8B8]">
            <p data-reveal="" className="font-[family-name:var(--font-playfair)] text-[clamp(1.5rem,2.6vw,2.1rem)] leading-snug text-white">
              Shri Seth Mangilalji Sahu International Model United Nations exists because the world does not simply need confident speakers.
            </p>
            <p data-reveal="" style={d(1)}>
              It needs thoughtful people: delegates who can listen before they argue, research before they claim, and carry responsibility long after the gavel falls. SMJMUN was built to shape that kind of person, one committee session at a time.
            </p>
            <p data-reveal="" style={d(2)}>
              We are not a weekend event. We are an ongoing practice in judgement, character and service, one delegates carry with them long after their final round of debate.
            </p>
          </div>
        </Container>
      </Section>

      {/* Manifesto band */}
      <section className="relative overflow-hidden py-28 md:py-40">
        <Image src="/images/ceremony-4.webp" alt="" fill sizes="100vw" quality={60} className="object-cover opacity-30" />
        <div className="absolute inset-0 bg-gradient-to-b from-[#0A0A0A] via-[#0A0A0A]/60 to-[#0A0A0A]" />
        <Container className="relative text-center">
          <div data-reveal=""><Kicker>The world is still being written</Kicker></div>
          <blockquote data-reveal="" style={d(1)} className="display mx-auto mt-8 max-w-4xl text-[clamp(2rem,5vw,4.2rem)] italic">
            &ldquo;The world is not handed to you complete. It is handed to you <em>in progress.</em>&rdquo;
          </blockquote>
        </Container>
      </section>

      {/* Why we exist: the ladder */}
      <Section tone="raised">
        <Container>
          <SectionHeading
            kicker="Why we exist"
            index="02"
            title={<>Most conferences prepare delegates for committee rooms. <em>We prepare them for the world.</em></>}
          />
          <ol className="relative mt-16 grid gap-4 md:grid-cols-5" data-reveal="">
            <span aria-hidden className="ladder-line absolute left-0 right-0 top-[27px] hidden h-px origin-left bg-gradient-to-r from-[#BB8B57] to-[#BB8B57]/10 md:block" />
            {LADDER.map((step, i) => (
              <li key={step} data-reveal="" style={d(i)} className="relative">
                <span className="relative z-10 grid size-14 place-items-center rounded-full border border-[#BB8B57]/50 bg-[#111] font-[family-name:var(--font-sora)] text-sm text-[#BB8B57]">
                  0{i + 1}
                </span>
                <p className="mt-5 font-[family-name:var(--font-playfair)] text-xl text-white">{step}</p>
                <p className="mt-1 text-[12px] uppercase tracking-[0.16em] text-[#7A7A7A]">{i === 0 ? "Where it starts" : i === LADDER.length - 1 ? "Where it leads" : "Builds on the last"}</p>
              </li>
            ))}
          </ol>
        </Container>
      </Section>

      {/* Four pillars */}
      <Section tone="base">
        <Container>
          <SectionHeading kicker="Our foundation" index="03" title={<>Four pillars. <em>No shortcuts.</em></>} align="center" />
          <div className="mt-16 grid gap-4 md:grid-cols-2">
            {PILLARS.map(({ icon: Icon, title, body }, i) => (
              <article key={title} data-reveal="" style={d(i % 2)} className="group panel panel-hover relative overflow-hidden p-8 md:p-10">
                <span className="absolute right-6 top-4 font-[family-name:var(--font-playfair)] text-[6rem] leading-none text-white/[0.03]">{i + 1}</span>
                <span className="ico-tile"><Icon size={22} strokeWidth={1.5} className="ico ico-draw" /></span>
                <h3 className="mt-6 font-[family-name:var(--font-playfair)] text-2xl text-white md:text-3xl">{title}</h3>
                <p className="mt-4 max-w-md leading-relaxed text-[#9A9A9A]">{body}</p>
              </article>
            ))}
          </div>
        </Container>
      </Section>

      {/* Philosophy */}
      <Section tone="raised" grain>
        <Container>
          <div data-reveal="" className="text-center"><Kicker>Our philosophy</Kicker></div>
          <div className="mt-14 grid divide-y divide-white/[0.08] md:grid-cols-3 md:divide-x md:divide-y-0">
            {PHILOSOPHY.map((p, i) => (
              <div key={p.word} data-reveal="" style={d(i)} className="px-6 py-10 text-center md:py-4">
                <p className={`font-[family-name:var(--font-playfair)] text-[clamp(3rem,6vw,5rem)] font-bold tracking-[-0.04em] ${p.color}`}>{p.word}</p>
                <p className="mx-auto mt-4 max-w-xs leading-relaxed text-[#9A9A9A]">{p.body}</p>
              </div>
            ))}
          </div>
        </Container>
      </Section>

      {/* Reach + close */}
      <Section tone="base" className="overflow-hidden">
        <Container>
          <div className="grid items-center gap-12 lg:grid-cols-[0.8fr_1.2fr]">
            <div>
              <SectionHeading kicker="Where we work" index="04" title={<>From India, <em>outward.</em></>} lede="Every conference, school association and training cohort adds to a network that now reaches well beyond a single city." />
              <div data-reveal="" style={d(3) as CSSProperties} className="mt-10 flex flex-wrap gap-3">
                <ButtonLink href="/conferences">See conferences</ButtonLink>
                <ButtonLink href="/founder" variant="secondary">Meet the founder</ButtonLink>
              </div>
            </div>
            <WorldMap variant="dots" />
          </div>
        </Container>
      </Section>
      <Footer />
    </main>
  );
}
