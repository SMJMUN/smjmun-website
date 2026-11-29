"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

/* One observer for the whole site. Anything marked `data-reveal` gets
   `data-in` the first time it scrolls into view; CSS does the animation.
   Anything marked `data-loop` gets `data-paused` while off screen so its
   infinite CSS animations stop costing frames. A MutationObserver picks up
   nodes added later (client navigation, lazy sections).

   Observed nodes are tracked in WeakSets (no marker attributes), and the
   first scan waits for idle time so React has finished hydrating; touching
   attributes earlier causes hydration mismatches. */
export function RevealObserver() {
  const pathname = usePathname();

  useEffect(() => {
    if (!("IntersectionObserver" in window)) {
      document.querySelectorAll("[data-reveal]").forEach((n) => n.setAttribute("data-in", ""));
      return;
    }

    const seenReveal = new WeakSet<Element>();
    const seenLoop = new WeakSet<Element>();

    const reveal = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            e.target.setAttribute("data-in", "");
            reveal.unobserve(e.target);
          }
        }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.12 }
    );

    const loops = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) e.target.removeAttribute("data-paused");
          else e.target.setAttribute("data-paused", "");
        }
      },
      { rootMargin: "200px 0px" }
    );

    const scan = () => {
      document.querySelectorAll("[data-reveal]:not([data-in])").forEach((n) => {
        if (seenReveal.has(n)) return;
        seenReveal.add(n);
        reveal.observe(n);
      });
      document.querySelectorAll("[data-loop]").forEach((n) => {
        if (seenLoop.has(n)) return;
        seenLoop.add(n);
        loops.observe(n);
      });
    };

    let queued = false;
    const mo = new MutationObserver(() => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        scan();
      });
    });

    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    const start = () => {
      scan();
      mo.observe(document.body, { childList: true, subtree: true });
    };
    const usesIdle = typeof w.requestIdleCallback === "function";
    const idle = usesIdle ? w.requestIdleCallback!(start, { timeout: 600 }) : window.setTimeout(start, 200);

    return () => {
      if (usesIdle) w.cancelIdleCallback?.(idle);
      else clearTimeout(idle);
      reveal.disconnect();
      loops.disconnect();
      mo.disconnect();
    };
  }, [pathname]);

  return null;
}
