'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { AnimatePresence, motion, type Variants } from 'framer-motion';
import { cn } from '@/lib/utils';
import { MAIN_NAVIGATION, CALL_TO_ACTION } from '../constants/navigation';
import { NavigationData } from '@/lib/sanity/navigation/types';
import { DesktopMenuOverlay } from './DesktopMenuOverlay';

const EASE = [0.22, 1, 0.36, 1] as const;

/** Below this width the inline links would collide with the logo, so the intro is skipped. */
const INTRO_MIN_WIDTH = '(min-width: 1400px)';
/** How long the links stay visible before folding into the Menu button. */
const INTRO_HOLD_MS = 2600;

type Phase = 'pending' | 'intro' | 'done';

const N = MAIN_NAVIGATION.length;

const listVariants: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.06, delayChildren: 0.35 } },
  exit: {
    width: 0,
    marginRight: 0,
    transition: { width: { duration: 0.6, delay: 0.3, ease: EASE }, marginRight: { duration: 0.6, delay: 0.3 } },
  },
};

const linkVariants: Variants = {
  hidden: { opacity: 0, x: -24, filter: 'blur(6px)' },
  show: { opacity: 1, x: 0, filter: 'blur(0px)', transition: { duration: 0.6, ease: EASE } },
  // Fold left-to-right into the Menu button: links nearest the button go first.
  exit: (i: number) => ({
    opacity: 0,
    x: 90 + (N - i) * 14,
    filter: 'blur(6px)',
    transition: { duration: 0.55, delay: (N - 1 - i) * 0.05, ease: [0.55, 0, 0.75, 0.2] },
  }),
};

interface DesktopMenuBarProps {
  isScrolled: boolean;
  navigationData: NavigationData;
  onRegisterClick: () => void;
}

export function DesktopMenuBar({ isScrolled, navigationData, onRegisterClick }: DesktopMenuBarProps) {
  const pathname = usePathname();
  const [phase, setPhase] = useState<Phase>('pending');
  const [holdDone, setHoldDone] = useState(false);
  const [hovering, setHovering] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [absorbed, setAbsorbed] = useState(false);
  const [linksGone, setLinksGone] = useState(false);
  const menuBtnRef = useRef<HTMLButtonElement>(null);

  // Decide on mount whether to play the intro (runs once per full page load,
  // since the header lives in the root layout).
  useEffect(() => {
    const wide = window.matchMedia(INTRO_MIN_WIDTH).matches;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const playIntro = wide && !reduced && window.scrollY < 60;
    const raf = window.requestAnimationFrame(() => setPhase(playIntro ? 'intro' : 'done'));
    const t = playIntro ? window.setTimeout(() => setHoldDone(true), INTRO_HOLD_MS) : undefined;
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(t);
    };
  }, []);

  // Fold the links once the hold time passes (but not while the pointer is on them),
  // or immediately if the visitor scrolls or opens the menu. (Render-time update.)
  if (phase === 'intro' && ((holdDone && !hovering) || isScrolled || menuOpen)) {
    setPhase('done');
    setAbsorbed(true);
  }

  const closeMenu = useCallback(() => {
    setMenuOpen(false);
    menuBtnRef.current?.focus();
  }, []);

  // Close the overlay after client-side navigation.
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setMenuOpen(false);
  }

  return (
    <div className="hidden lg:flex items-center justify-end">
      {/* Intro: inline links that fold into the Menu button */}
      <AnimatePresence onExitComplete={() => setLinksGone(true)}>
        {phase === 'intro' && (
          <motion.ul
            key="intro-links"
            variants={listVariants}
            initial="hidden"
            animate="show"
            exit="exit"
            onMouseEnter={() => setHovering(true)}
            onMouseLeave={() => setHovering(false)}
            className="flex items-center gap-7 2xl:gap-9 mr-8 overflow-hidden whitespace-nowrap py-2"
          >
            {MAIN_NAVIGATION.map((item, i) => {
              const active = item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);
              return (
                <motion.li key={item.label} custom={i} variants={linkVariants}>
                  <Link
                    href={item.href}
                    className={cn(
                      'group relative font-body text-[15px] font-medium transition-colors duration-300',
                      active ? 'text-white' : 'text-white/80 hover:text-white'
                    )}
                  >
                    {item.label}
                    <span
                      className={cn(
                        'absolute left-0 -bottom-1 h-[1.5px] bg-[#bb8b57] transition-all duration-300',
                        active ? 'w-full' : 'w-0 group-hover:w-full'
                      )}
                    />
                  </Link>
                </motion.li>
              );
            })}
          </motion.ul>
        )}
      </AnimatePresence>

      {/* Register Now: slides in beside the Menu button once the links have folded */}
      <AnimatePresence>
        {/* Only after every link has fully folded into Menu, so nothing passes through it */}
        {phase === 'done' && (!absorbed || linksGone) && (
          <motion.button
            key="register"
            onClick={onRegisterClick}
            initial={{ opacity: 0, x: 12 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.6, ease: EASE, delay: absorbed ? 0.15 : 0.1 }}
            className={cn(
              'mr-5 rounded-md inline-flex items-center justify-center py-3 px-6 font-body text-[13px] font-medium tracking-widest uppercase transition-[background-color,color,transform,box-shadow] duration-300 hover:-translate-y-0.5',
              isScrolled
                ? 'bg-primary text-white hover:text-black hover:bg-white shadow-sm'
                : 'bg-white text-primary shadow-[0_4px_14px_0_rgba(0,0,0,0.05)]'
            )}
          >
            {CALL_TO_ACTION.label}
          </motion.button>
        )}
      </AnimatePresence>

      {/* Menu button */}
      <motion.button
        ref={menuBtnRef}
        onClick={() => setMenuOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={menuOpen}
        animate={absorbed ? { scale: [1, 1.1, 1] } : undefined}
        transition={{ duration: 0.5, delay: 0.55, ease: EASE }}
        className={cn(
          'group relative flex items-center gap-3 h-12 px-5 rounded-md text-white font-body text-[16px] font-medium transition-colors duration-300',
          isScrolled ? 'hover:bg-white/10' : 'bg-white/[0.06] hover:bg-white/[0.12] backdrop-blur-sm'
        )}
      >
        <span aria-hidden className="flex flex-col gap-[6px] w-6">
          <span className="block h-[2px] w-6 bg-white rounded-full" />
          <span className="block h-[2px] w-4 bg-white rounded-full transition-all duration-300 group-hover:w-6" />
        </span>
        Menu
        <span
          aria-hidden
          className="absolute left-5 right-5 bottom-1.5 h-[2px] rounded-full bg-[#bb8b57] origin-left scale-x-0 transition-transform duration-300 group-hover:scale-x-100"
        />
      </motion.button>

      <DesktopMenuOverlay
        open={menuOpen}
        onClose={closeMenu}
        onRegisterClick={onRegisterClick}
        navigationData={navigationData}
      />
    </div>
  );
}
