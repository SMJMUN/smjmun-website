"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";

/**
 * Video thumbnail from Bunny's CDN. Bunny only serves it to allowed referrer
 * domains, so it can fail (e.g. on an unlisted host): then we show a neutral
 * placeholder instead of a broken image.
 */
export function Thumb({ src, className, label }: { src: string | null | undefined; className?: string; label?: string }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  return (
    <span className={cn("relative block aspect-video shrink-0 overflow-hidden rounded-[8px] bg-[radial-gradient(circle_at_30%_30%,#2a0608,#111111_70%)]", className)}>
      {src && failedSrc !== src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={label ?? ""} loading="lazy" onError={() => setFailedSrc(src)} className="absolute inset-0 h-full w-full object-cover" />
      ) : (
        <span className="absolute inset-0 flex items-center justify-center text-[10px] text-white/30" aria-hidden>
          ▶
        </span>
      )}
    </span>
  );
}
