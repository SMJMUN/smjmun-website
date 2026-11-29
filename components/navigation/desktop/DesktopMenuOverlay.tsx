'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, ChevronRight, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  ABOUT_LINKS,
  MAIN_NAVIGATION,
  MENU_DESCRIPTIONS,
  MENU_QUICK_LINKS,
  PROGRAMS_MENU,
} from '../constants/navigation';
import { NavigationData } from '@/lib/sanity/navigation/types';

const EASE = [0.22, 1, 0.36, 1] as const;
const SERIF = 'var(--font-playfair), Georgia, serif';

interface DesktopMenuOverlayProps {
  open: boolean;
  onClose: () => void;
  onRegisterClick: () => void;
  navigationData: NavigationData;
}

type SubLink = { title: string; href: string };
type LinkGroup = { title: string; links: SubLink[] };

const PROGRAM_GROUPS: LinkGroup[] = [
  { title: 'Associations', links: PROGRAMS_MENU.associations },
  { title: 'Training & Development', links: PROGRAMS_MENU.development },
  { title: 'Partnerships', links: PROGRAMS_MENU.partnerships },
];

function isActivePath(pathname: string, href: string) {
  return pathname === href || (href !== '/' && pathname.startsWith(href));
}

export function DesktopMenuOverlay({
  open,
  onClose,
  onRegisterClick,
  navigationData,
}: DesktopMenuOverlayProps) {
  const pathname = usePathname();
  const closeRef = useRef<HTMLButtonElement>(null);

  const currentLabel =
    MAIN_NAVIGATION.find((i) => isActivePath(pathname, i.href))?.label ??
    MAIN_NAVIGATION[0].label;
  const [activeLabel, setActiveLabel] = useState(currentLabel);

  // Reset the highlighted section to the current page each time the menu opens.
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) setActiveLabel(currentLabel);
  }

  // Scroll lock, Escape to close, focus the close button.
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    const t = window.setTimeout(() => closeRef.current?.focus(), 50);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
      window.clearTimeout(t);
    };
  }, [open, onClose]);

  // Portal target only exists in the browser; while closed the portal renders nothing,
  // so server and client output match.
  if (typeof document === 'undefined') return null;

  const activeItem = MAIN_NAVIGATION.find((i) => i.label === activeLabel) ?? MAIN_NAVIGATION[0];

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          key="desktop-menu"
          role="dialog"
          aria-modal="true"
          aria-label="Site menu"
          initial={{ clipPath: 'inset(0 0 100% 0)' }}
          animate={{ clipPath: 'inset(0 0 0% 0)' }}
          exit={{ clipPath: 'inset(0 0 100% 0)' }}
          transition={{ duration: 0.65, ease: EASE }}
          className="fixed inset-0 z-[2100] hidden lg:flex flex-col bg-[#0a0a0a] text-white"
        >
          {/* Soft brand glow, no imagery */}
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'radial-gradient(60% 50% at 85% 10%, rgba(187,139,87,0.10), transparent 70%), radial-gradient(45% 40% at 0% 100%, rgba(131,9,14,0.16), transparent 70%)',
            }}
          />

          {/* Top bar */}
          <div className="relative max-w-[1440px] w-full mx-auto px-10 h-[110px] flex items-center justify-between shrink-0">
            <Link href="/" onClick={onClose} className="flex items-center gap-4">
              <span className="relative w-14 h-14 rounded-full bg-white p-1 shrink-0">
                <span className="relative block w-full h-full">
                  <Image
                    src="/images/SMJMUNLOGOFILE.png"
                    alt=""
                    fill
                    sizes="56px"
                    className="object-contain rounded-full"
                  />
                </span>
              </span>
              <span className="flex flex-col">
                <span style={{ fontFamily: SERIF }} className="text-2xl font-bold leading-none tracking-tight">
                  SMJMUN
                </span>
                <span className="mt-1.5 text-[10px] uppercase tracking-[0.22em] text-white/60">
                  International Model United Nations
                </span>
              </span>
            </Link>

            <button
              ref={closeRef}
              onClick={onClose}
              className="group flex items-center gap-4 text-[17px] font-medium text-white/90 hover:text-white focus:outline-none"
            >
              Close
              <span className="w-11 h-11 rounded-full border border-white/40 flex items-center justify-center transition-all duration-300 group-hover:border-[#bb8b57] group-hover:rotate-90 group-focus-visible:ring-2 group-focus-visible:ring-[#bb8b57]">
                <X className="w-5 h-5" strokeWidth={2} />
              </span>
            </button>
          </div>

          {/* Body */}
          <div className="relative flex-1 min-h-0 max-w-[1440px] w-full mx-auto px-10 grid grid-cols-[minmax(300px,380px)_1fr]">
            {/* Left: primary sections */}
            <nav
              aria-label="Primary"
              className="relative min-h-0 overflow-y-auto pr-10 py-6 [scrollbar-width:none] [mask-image:linear-gradient(to_bottom,black_85%,transparent)]"
            >
              <ul className="flex flex-col gap-[1.6vh] pb-10">
                {MAIN_NAVIGATION.map((item, i) => {
                  const isActive = item.label === activeLabel;
                  const isCurrent = isActivePath(pathname, item.href);
                  return (
                    <li key={item.label} className="overflow-hidden">
                      <motion.div
                        initial={{ y: '105%' }}
                        animate={{ y: 0 }}
                        transition={{ duration: 0.7, delay: 0.25 + i * 0.05, ease: EASE }}
                      >
                        <Link
                          href={item.href}
                          onClick={onClose}
                          onMouseEnter={() => setActiveLabel(item.label)}
                          onFocus={() => setActiveLabel(item.label)}
                          aria-current={isCurrent ? 'page' : undefined}
                          style={{ fontFamily: SERIF, fontSize: 'clamp(2.25rem, 5.4vh, 4.4rem)' }}
                          className={cn(
                            'relative inline-flex items-center gap-4 pb-1.5 leading-[1.12] tracking-tight transition-colors duration-300 focus:outline-none',
                            isActive ? 'text-white' : 'text-white/35 hover:text-white/70'
                          )}
                        >
                          {item.label}
                          {isCurrent && (
                            <span className="w-2 h-2 rounded-full bg-[#bb8b57] translate-y-1" aria-hidden />
                          )}
                          {isActive && (
                            <motion.span
                              layoutId="menu-active-underline"
                              className="absolute left-0 right-0 bottom-0 h-[2px] bg-[#bb8b57]"
                              transition={{ duration: 0.45, ease: EASE }}
                            />
                          )}
                        </Link>
                      </motion.div>
                    </li>
                  );
                })}
              </ul>
            </nav>

            {/* Right: detail pane for the hovered section */}
            <div className="relative min-h-0 border-l border-white/10 pl-16 py-10 overflow-y-auto [scrollbar-width:thin]">
              <AnimatePresence mode="wait">
                <motion.div
                  key={activeItem.label}
                  initial={{ opacity: 0, x: 18 }}
                  animate={{ opacity: 1, x: 0, transition: { duration: 0.4, ease: EASE, delay: 0.05 } }}
                  exit={{ opacity: 0, x: -10, transition: { duration: 0.15 } }}
                  className="grid grid-cols-2 gap-16 max-w-[980px]"
                >
                  <SectionDetail
                    label={activeItem.label}
                    href={activeItem.href}
                    navigationData={navigationData}
                    onNavigate={onClose}
                  />
                </motion.div>
              </AnimatePresence>
            </div>
          </div>

          {/* Bottom quick links */}
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.55, ease: EASE }}
            className="relative shrink-0 border-t border-white/10"
          >
            <div className="max-w-[1440px] mx-auto px-10 h-[92px] flex items-center gap-10">
              <span className="flex items-center gap-4 text-[15px] text-white/45">
                Quick Links
                <ChevronRight className="w-4 h-4" />
              </span>
              <ul className="flex items-center gap-9">
                {MENU_QUICK_LINKS.map((l) => (
                  <li key={l.label}>
                    <Link
                      href={l.href}
                      onClick={onClose}
                      className="relative text-[15px] font-semibold text-white/90 hover:text-white transition-colors after:absolute after:left-0 after:-bottom-1 after:h-px after:w-0 after:bg-[#bb8b57] after:transition-all after:duration-300 hover:after:w-full"
                    >
                      {l.label}
                    </Link>
                  </li>
                ))}
              </ul>
              <button
                onClick={() => {
                  onClose();
                  onRegisterClick();
                }}
                className="ml-auto rounded-md py-3 px-7 bg-[#bb8b57] text-black font-body text-[12px] font-semibold tracking-[0.2em] uppercase transition-all duration-300 hover:bg-white hover:-translate-y-0.5"
              >
                Register Now
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}

/* ------------------------------------------------------------------ */
/* Right-pane content                                                  */
/* ------------------------------------------------------------------ */

function SectionDetail({
  label,
  href,
  navigationData,
  onNavigate,
}: {
  label: string;
  href: string;
  navigationData: NavigationData;
  onNavigate: () => void;
}) {
  const primaryLinks: SubLink[] =
    label === 'About'
      ? ABOUT_LINKS
      : label === 'Conferences'
        ? [
            { title: 'All Conferences', href: '/conferences' },
            { title: 'Past Conferences', href: '/conferences#past-conferences' },
            { title: 'Partner With Us', href: '/partnerships' },
          ]
        : [];

  return (
    <>
      {/* Column A: heading, blurb, sub-links */}
      <div>
        <Link
          href={href}
          onClick={onNavigate}
          className="group inline-flex items-center gap-4 text-[24px] font-bold text-white"
        >
          {label}
          <ArrowRight className="w-5 h-5 text-white/60 transition-all duration-300 group-hover:translate-x-1.5 group-hover:text-[#bb8b57]" />
        </Link>
        <p className="mt-4 text-[17px] leading-relaxed text-white/75 max-w-[380px]">
          {MENU_DESCRIPTIONS[label]}
        </p>

        {primaryLinks.length > 0 && (
          <ul className="mt-12 flex flex-col gap-6">
            {primaryLinks.map((l) => (
              <li key={l.title}>
                <Link
                  href={l.href}
                  onClick={onNavigate}
                  className="group inline-flex items-center gap-2 text-[21px] font-semibold text-white/55 hover:text-white transition-colors duration-300"
                >
                  <span className="relative">
                    {l.title}
                    <span className="absolute left-0 -bottom-1 h-[1.5px] w-0 bg-[#bb8b57] transition-all duration-300 group-hover:w-full" />
                  </span>
                  <ChevronRight className="w-5 h-5 opacity-0 -translate-x-2 transition-all duration-300 group-hover:opacity-100 group-hover:translate-x-0" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Column B: section-specific extras */}
      <div>
        {label === 'Conferences' && (
          <ConferencesDetail navigationData={navigationData} onNavigate={onNavigate} />
        )}
        {label === 'Programs' &&
          PROGRAM_GROUPS.map((g) => (
            <RowGroup key={g.title} title={g.title} links={g.links} onNavigate={onNavigate} />
          ))}
        {label !== 'Conferences' && label !== 'Programs' && (
          <CircleCta href={href} label={`Explore ${label}`} onNavigate={onNavigate} />
        )}
      </div>
    </>
  );
}

function CircleCta({ href, label, onNavigate }: { href: string; label: string; onNavigate: () => void }) {
  return (
    <Link href={href} onClick={onNavigate} className="group inline-flex items-center gap-4 mt-1">
      <span className="w-12 h-12 rounded-full bg-white/15 flex items-center justify-center transition-colors duration-300 group-hover:bg-[#bb8b57]">
        <ArrowRight className="w-5 h-5 text-white group-hover:text-black transition-colors" />
      </span>
      <span className="text-[19px] font-semibold text-white">{label}</span>
    </Link>
  );
}

function RowGroup({ title, links, onNavigate }: LinkGroup & { onNavigate: () => void }) {
  return (
    <div className="mb-10 last:mb-0">
      <p className="text-[11px] uppercase tracking-[0.22em] text-[#bb8b57] mb-3">{title}</p>
      <ul>
        {links.map((l) => (
          <li key={l.title} className="border-t border-white/10">
            <Link
              href={l.href}
              onClick={onNavigate}
              className="group flex items-center justify-between py-4 text-[18px] font-semibold text-white/85 hover:text-white transition-colors"
            >
              {l.title}
              <ArrowRight className="w-4 h-4 opacity-0 -translate-x-2 transition-all duration-300 group-hover:opacity-100 group-hover:translate-x-0 text-[#bb8b57]" />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ConferencesDetail({
  navigationData,
  onNavigate,
}: {
  navigationData: NavigationData;
  onNavigate: () => void;
}) {
  const { featuredConference, upcomingConferences } = navigationData;
  const upcoming = upcomingConferences
    .filter((c) => c.slug !== featuredConference?.slug)
    .slice(0, 3);

  return (
    <div>
      <p className="text-[11px] uppercase tracking-[0.22em] text-[#bb8b57] mb-3">Featured Conference</p>
      {featuredConference ? (
        <div className="mb-10">
          <p style={{ fontFamily: SERIF }} className="text-[28px] leading-snug text-white">
            {featuredConference.title}
          </p>
          <p className="mt-2 text-[14px] text-white/55">
            {[featuredConference.venue, featuredConference.date].filter(Boolean).join(' · ')}
          </p>
          <div className="mt-5">
            <CircleCta
              href={`/conferences/${featuredConference.slug}`}
              label="View Conference"
              onNavigate={onNavigate}
            />
          </div>
        </div>
      ) : (
        <p className="mb-10 text-[15px] text-white/45">No featured conference right now.</p>
      )}

      {upcoming.length > 0 && (
        <RowGroup
          title="Upcoming"
          links={upcoming.map((c) => ({ title: c.title, href: `/conferences/${c.slug}` }))}
          onNavigate={onNavigate}
        />
      )}
    </div>
  );
}
