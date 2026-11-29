import { Globe2, MapPin, Plane } from "lucide-react";
import { WorldMap } from "@/components/site/WorldMap";
import { Container, Section, SectionHeading, d } from "@/components/site/primitives";

const LEGEND = [
  { icon: MapPin, k: "Home base", v: "New Delhi · Indore · Mumbai" },
  { icon: Plane, k: "Delegations", v: "Dubai · Singapore" },
  { icon: Globe2, k: "Committees modelled on", v: "London · New York" },
];

/* A real projected map (no floating card in the middle): India in gold,
   flight-path arcs drawing out to the cities the network reaches. */
export default function GlobalReach() {
  return (
    <Section id="reach" tone="none" className="overflow-hidden !py-14 md:!py-20">
      <Container className="relative">
        <div className="flex flex-col gap-8">
          <SectionHeading
            kicker="A global movement"
            index="05"
            title={
              <>
                One platform. <em>A global movement.</em>
              </>
            }
            lede="SMJMUN starts in Indian classrooms and reaches outward: delegations abroad, and committees modelled on the institutions that shape the world."
          />
          <ul className="grid gap-4 sm:grid-cols-3 sm:gap-8">
            {LEGEND.map(({ icon: Icon, k, v }, i) => (
              <li key={k} data-reveal="" style={d(i + 2)} className="group flex items-start gap-4">
                <span className="ico-tile !size-10 !rounded-xl">
                  <Icon size={17} strokeWidth={1.6} className="ico ico-tilt" />
                </span>
                <span>
                  <span className="block text-[11px] uppercase tracking-[0.18em] text-[#7A7A7A]">{k}</span>
                  <span className="mt-1 block text-sm text-white/90">{v}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="relative mt-8 md:mt-10">
          <div className="glow-gold absolute left-[55%] top-[20%] h-[60%] w-[40%]" aria-hidden />
          <WorldMap className="relative" />
        </div>
      </Container>
    </Section>
  );
}
