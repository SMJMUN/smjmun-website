"use client";

import { useState } from "react";
import { Play } from "lucide-react";
import { cn } from "@/lib/utils";

export const youtubeId = (url: string) =>
  url.match(/(?:youtube\.com\/(?:[^/]+\/.+\/|(?:v|e(?:mbed)?|shorts)\/|.*[?&]v=)|youtu\.be\/)([^"&?/\s]{11})/i)?.[1] ?? null;

/* Thumbnail facade: the YouTube player (~1 MB of JS per embed) only loads
   when someone actually presses play. */
export function LiteYouTube({ url, title, className }: { url: string; title: string; className?: string }) {
  const id = youtubeId(url);
  const [on, setOn] = useState(false);
  if (!id) return null;

  return (
    <div className={cn("group frame relative aspect-[9/16] w-full", className)}>
      {on ? (
        <iframe
          src={`https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0&modestbranding=1&playsinline=1`}
          title={title}
          allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
          className="absolute inset-0 h-full w-full border-0"
        />
      ) : (
        <button type="button" onClick={() => setOn(true)} className="absolute inset-0 h-full w-full cursor-pointer text-left" aria-label={`Play: ${title}`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={`https://i.ytimg.com/vi/${id}/hq720.jpg`}
            onError={(e) => ((e.currentTarget as HTMLImageElement).src = `https://i.ytimg.com/vi/${id}/hqdefault.jpg`)}
            alt=""
            loading="lazy"
            decoding="async"
            className="absolute inset-0 h-full w-full object-cover"
          />
          <span className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/10 to-black/30" />
          <span className="absolute left-1/2 top-1/2 grid size-16 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-white/30 bg-black/40 text-white transition-all duration-300 group-hover:scale-110 group-hover:border-[#BB8B57] group-hover:bg-[#BB8B57] group-hover:text-black">
            <Play size={20} className="ml-0.5" fill="currentColor" />
          </span>
          <span className="absolute bottom-4 left-4 right-4 text-[12px] font-semibold uppercase tracking-[0.18em] text-white/90">{title}</span>
        </button>
      )}
    </div>
  );
}
