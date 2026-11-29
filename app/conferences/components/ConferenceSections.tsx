import { Globe2, Handshake, Landmark, Mic2, NotebookPen, Ticket, Trophy } from "lucide-react";
import { CountUp } from "@/components/site/CountUp";
import { ButtonLink, Container, Section, SectionHeading, Stat, d } from "@/components/site/primitives";

const WHY = [
  { icon: Globe2, title: "Global exposure", body: "Debate the world's real agendas with delegates from across the country, and widen how you see it." },
  { icon: Landmark, title: "Leadership development", body: "Communication, critical thinking and crisis management in high-stakes committee simulations." },
  { icon: Mic2, title: "Diplomatic skills", body: "Negotiation, public speaking and collaborative resolution writing under expert chairs." },
  { icon: Handshake, title: "A lifelong network", body: "Friendships and connections with future leaders that outlast the closing ceremony." },
];

const JOURNEY = [
  { icon: Ticket, title: "Registration", body: "Register as an individual or school delegation. Choose your preferred committees and countries." },
  { icon: NotebookPen, title: "Preparation", body: "Receive your country matrix and study guide. Research deeply and draft your position paper." },
  { icon: Mic2, title: "Conference", body: "Step into committee: debate, form blocs, and author resolutions that hold up to scrutiny." },
  { icon: Trophy, title: "Recognition", body: "Celebrate at the closing ceremony, where top delegates and delegations are honoured." },
];

/* Why attend, numbers, the delegate journey and the closing CTA. */
export default function ConferenceSections() {
  return (
    <>
      <Section tone="raised">
        <Container>
          <SectionHeading kicker="Why attend" index="03" title={<>More than a weekend. <em>A turning point.</em></>} />
          <div className="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {WHY.map(({ icon: Icon, title, body }, i) => (
              <article key={title} data-reveal="" style={d(i)} className="group panel panel-hover p-7">
                <span className="ico-tile"><Icon size={20} strokeWidth={1.6} className="ico ico-draw" /></span>
                <h3 className="mt-6 font-[family-name:var(--font-playfair)] text-xl text-white">{title}</h3>
                <p className="mt-3 text-sm leading-relaxed text-[#9A9A9A]">{body}</p>
              </article>
            ))}
          </div>

          <div className="mt-20 grid grid-cols-2 gap-y-10 border-t border-white/[0.08] pt-14 md:grid-cols-4">
            {[
              { to: 11000, s: "+", l: "Delegates" },
              { to: 70, s: "+", l: "Conferences" },
              { to: 10, s: "+", l: "Partner institutions" },
              { to: 3, s: "", l: "Years running" },
            ].map((x, i) => (
              <div key={x.l} data-reveal="" style={d(i)}>
                <Stat value={<CountUp to={x.to} suffix={x.s} />} label={x.l} />
              </div>
            ))}
          </div>
        </Container>
      </Section>

      <Section tone="base">
        <Container>
          <SectionHeading kicker="The experience" index="04" title={<>Your journey, <em>step by step.</em></>} align="center" />
          <ol className="relative mx-auto mt-16 max-w-3xl">
            <span aria-hidden className="absolute bottom-6 left-[27px] top-6 w-px bg-gradient-to-b from-[#BB8B57] via-[#BB8B57]/30 to-transparent" />
            {JOURNEY.map(({ icon: Icon, title, body }, i) => (
              <li key={title} data-reveal="" style={d(i)} className="group relative flex gap-6 pb-12 last:pb-0">
                <span className="relative z-10 grid size-14 shrink-0 place-items-center rounded-full border border-[#BB8B57]/50 bg-[#0A0A0A] text-[#BB8B57] transition-colors duration-300 group-hover:bg-[#BB8B57] group-hover:text-black">
                  <Icon size={20} strokeWidth={1.6} className="ico ico-lift" />
                </span>
                <div className="pt-2">
                  <p className="text-[11px] uppercase tracking-[0.2em] text-[#7A7A7A]">Step 0{i + 1}</p>
                  <h3 className="mt-1 font-[family-name:var(--font-playfair)] text-2xl text-white">{title}</h3>
                  <p className="mt-2 max-w-lg leading-relaxed text-[#9A9A9A]">{body}</p>
                </div>
              </li>
            ))}
          </ol>
        </Container>
      </Section>

      <section className="grain relative overflow-hidden bg-[linear-gradient(180deg,#5b0207,#83090e)] py-20 md:py-24">
        <Container className="relative flex flex-col items-start justify-between gap-10 md:flex-row md:items-center">
          <div>
            <p className="kicker !text-[#e8c79c]" data-reveal="">
              
              Your seat is waiting
            </p>
            <h2 data-reveal="" style={d(1)} className="display mt-4 max-w-2xl text-[clamp(2rem,4.4vw,3.4rem)]">
              Register for the next SMJMUN conference.
            </h2>
          </div>
          <div data-reveal="" style={d(2)} className="flex flex-wrap gap-3">
            <ButtonLink href="/register" className="!bg-white !text-[#83090E]">Register now</ButtonLink>
            <ButtonLink href="/contact" variant="secondary">Ask a question</ButtonLink>
          </div>
        </Container>
      </section>
    </>
  );
}
