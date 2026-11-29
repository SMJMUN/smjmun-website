'use client';


// ─── SMJ: one photo per letter, framed so a face sits inside each glyph ─────
// Each frame gives S, M and J their own crop. Sizes/positions are computed
// from each letter box's aspect (S .555, M .832, J .515 of its line box,
// constant at every font size), the face's position in the photo, and the
// glyph's main stroke. Frames cross-fade on a CSS loop (no React re-renders).
type Crop = { src: string; size: string; pos: string };
const FRAMES: Record<'S' | 'M' | 'J', Crop>[] = [
  {
    S: { src: '/images/community.webp', size: '442% auto', pos: '1.6% 0%' },
    M: { src: '/images/community.webp', size: '295% auto', pos: '43.2% 0%' },
    J: { src: '/images/community.webp', size: '476% auto', pos: '99% 45%' },
  },
  {
    S: { src: '/images/community.webp', size: '442% auto', pos: '19.7% 100%' },
    M: { src: '/images/community.webp', size: '295% auto', pos: '87.1% 67.4%' },
    J: { src: '/images/community.webp', size: '476% auto', pos: '73.7% 0%' },
  },
  {
    S: { src: '/images/community-2.jpeg', size: '324% auto', pos: '56% 13.4%' },
    M: { src: '/images/community-2.jpeg', size: '216% auto', pos: '29.7% 90.6%' },
    J: { src: '/images/community-2.jpeg', size: '350% auto', pos: '78.4% 0%' },
  },
];
const FRAME_S = 3; // seconds each frame is shown

// ─── MUN: institutional, formal, legacy ─────────────────────────────────────
const MUN_IMAGE = '/images/tree-colour-5.webp';

const clipText: React.CSSProperties = {
  WebkitBackgroundClip: 'text',
  backgroundClip: 'text',
  WebkitTextFillColor: 'transparent',
  color: 'transparent',
  backgroundRepeat: 'no-repeat',
  userSelect: 'none',
};

function PhotoLetter({ letter }: { letter: 'S' | 'M' | 'J' }) {
  return (
    <span className="relative inline-block" aria-hidden>
      {/* invisible glyph keeps the layout */}
      <span style={{ visibility: 'hidden' }}>{letter}</span>
      {FRAMES.map((f, i) => (
        <span
          key={i}
          className="smj-frame absolute inset-0"
          style={{
            ...clipText,
            backgroundImage: `url(${f[letter].src})`,
            backgroundSize: f[letter].size,
            backgroundPosition: f[letter].pos,
            filter: 'saturate(1.15) contrast(1.05)',
            // first frame starts already visible; the rest follow on the loop
            animationDelay: `${i * FRAME_S - 0.5}s`,
            animationDuration: `${FRAMES.length * FRAME_S}s`,
          }}
        >
          {letter}
        </span>
      ))}
    </span>
  );
}

function SMJLetters() {
  return (
    <>
      <PhotoLetter letter="S" />
      <PhotoLetter letter="M" />
      <PhotoLetter letter="J" />
    </>
  );
}

export default function AboutWordmark() {


  return (
    <section
      style={{ backgroundColor: 'transparent' }}
      className="relative w-full overflow-x-hidden"
    >
      {/* Top rule */}

      {/* Section label */}
      {/* <div className="flex justify-center pt-16 md:pt-20">
        <span className="section-label">Who We Are</span>
      </div> */}

      {/* Wordmark */}
      <div className="flex flex-col items-center px-4 pt-8 pb-5 md:pt-10 md:pb-10">
        <div
          className="flex flex-row items-baseline"
          style={{
            fontFamily: 'Georgia, "Times New Roman", serif',
            fontWeight: 900,
            fontSize: 'clamp(34px, 14vw, 200px)',
            lineHeight: 1.35,
            letterSpacing: '0.1em',
            userSelect: 'none',
          }}
        >
          <SMJLetters />

          {/* MUN — static institutional imagery */}
          <span
            style={{
              WebkitBackgroundClip: 'text',
              backgroundClip: 'text',
              WebkitTextFillColor: 'transparent',
              color: 'transparent',
              backgroundImage: `url(${MUN_IMAGE})`,
              backgroundSize: 'cover',
              backgroundPosition: 'center 30%',
              backgroundRepeat: 'no-repeat',
              filter: 'saturate(0.65) brightness(0.88) contrast(1.15)',
              display: 'inline-block',
            }}
          >
            MUN
          </span>
        </div>

        {/* Editorial statement */}
        <p
          className="mt-8 text-center text-[#7A7A7A] text-sm tracking-[0.08em] max-w-xl"
          style={{ fontFamily: 'var(--font-body), system-ui, sans-serif' }}
        >
          Shaping India&apos;s next generation of global leaders since 2023.
        </p>
      </div>

      {/* Bottom rule */}
    </section>
  );
}
