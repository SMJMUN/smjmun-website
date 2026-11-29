'use client';

import React from 'react';
import { cn } from '@/lib/utils';
import { useScrolledHeader } from './hooks/useScrolledHeader';
import { useHideOnScroll } from './hooks/useHideOnScroll';
import { Logo } from './Logo';
import { DesktopMenuBar } from './desktop/DesktopMenuBar';
import { MobileNav } from './MobileNav';
import { InstallButton } from '@/components/pwa/InstallButton';
import { NavigationData } from '@/lib/sanity/navigation/types';
import { RegistrationModal } from './RegistrationModal';
import { useState } from 'react';

interface ClientHeaderProps {
  navigationData: NavigationData;
}

export function ClientHeader({ navigationData }: ClientHeaderProps) {
  const isScrolled = useScrolledHeader(60);
  // Slides away while scrolling down, slides back on any scroll up.
  const isHidden = useHideOnScroll();
  const [isRegisterModalOpen, setIsRegisterModalOpen] = useState(false);

  return (
    <>
      <RegistrationModal 
        isOpen={isRegisterModalOpen} 
        onClose={() => setIsRegisterModalOpen(false)} 
      />
      <header
      className={cn(
        "fixed top-0 w-full z-[100] transition-all overflow-visible duration-500 ease-[cubic-bezier(0.25,0.1,0.25,1)]",
        isHidden && !isRegisterModalOpen && "-translate-y-full",
        isScrolled
          ? "h-[66px] bg-[#0a0a0a] backdrop-blur-[8px] border-b border-white/10"
          : "h-[96px] bg-transparent border-transparent shadow-none"
      )}
    >
      <div className="max-w-[1440px] mx-auto w-full h-full px-6 md:px-10 flex items-center justify-between">

        {/* Left: Logo */}
        <div className="flex-shrink-0">
          <Logo isScrolled={isScrolled} />
        </div>

        {/* Right: Actions / Mobile Toggle */}
        <div className="flex-shrink-0 flex items-center gap-3 justify-end min-w-[120px]">
          <InstallButton isScrolled={isScrolled} />

          {/* Desktop: intro links that fold into the Menu button, Register Now, full-screen menu */}
          <DesktopMenuBar
            isScrolled={isScrolled}
            navigationData={navigationData}
            onRegisterClick={() => setIsRegisterModalOpen(true)}
          />

          <MobileNav navigationData={navigationData} onRegisterClick={() => setIsRegisterModalOpen(true)} />
        </div>

      </div>
    </header>
    </>
  );
}
