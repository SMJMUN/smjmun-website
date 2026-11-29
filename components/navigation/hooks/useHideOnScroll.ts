'use client';

import { useEffect, useState } from 'react';

/* Hide the header while the user scrolls down; bring it back on the
   slightest scroll up. Never hidden near the top of the page. rAF-throttled,
   passive listener, so it costs nothing while scrolling. */
export function useHideOnScroll({ topZone = 120, downDelta = 6, upDelta = 2 } = {}) {
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    let last = window.scrollY;
    let ticking = false;

    const update = () => {
      ticking = false;
      const y = window.scrollY;
      const dy = y - last;
      if (y < topZone) setHidden(false);
      else if (dy > downDelta) setHidden(true);
      else if (dy < -upDelta) setHidden(false);
      if (Math.abs(dy) > upDelta) last = y;
    };

    const onScroll = () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(update);
      }
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [topZone, downDelta, upDelta]);

  return hidden;
}
