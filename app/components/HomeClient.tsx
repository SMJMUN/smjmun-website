import dynamic from 'next/dynamic';
import HeroSection from "./HeroSection";
import TrustSection from "./TrustSection";
import AboutWordmark from "./AboutWordmark";
import ImpactSection from "./ImpactSection";
import Footer from "./Footer";
import IntroWrapper from "./IntroWrapper";
import GlobalReach from "./home/GlobalReach";

const OurProgramsSection = dynamic(() => import("./OurProgramsSection"));
const HighlightsSection = dynamic(() => import("./HighlightsSection"));
const AboutHero = dynamic(() => import("./AboutSection"));
const FounderSection = dynamic(() => import("./FounderSection"));
const CTASection = dynamic(() => import("./CTASection"));

export default function HomeClient() {
  return (
    <>
      <main className="bg-[#0A0A0A] relative">
        {/* One continuous canvas: soft, static gold light spread down the whole
            page (no dots, no per-section backgrounds) so sections flow together. */}
        <div aria-hidden className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
          <div className="glow-gold absolute left-[-20%] top-[12%] h-[1400px] w-[1100px] opacity-70" />
          <div className="glow-gold absolute right-[-25%] top-[38%] h-[1400px] w-[1100px] opacity-60" />
          <div className="glow-gold absolute left-[-15%] top-[68%] h-[1200px] w-[1000px] opacity-50" />
        </div>
        <div className="relative z-10 flex flex-col">
          <IntroWrapper />
          <HeroSection />
          <AboutWordmark />
          <AboutHero />
          <TrustSection />
          <ImpactSection />
          <HighlightsSection />
          <OurProgramsSection />
          <FounderSection />
          <GlobalReach />
          <CTASection />
        </div>
      </main>
      <Footer />
    </>
  );
}
