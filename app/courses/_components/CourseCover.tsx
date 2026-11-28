"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";

/**
 * Cover image (the course's own cover, or its first lesson's video thumbnail),
 * falling back to an on-brand placeholder built from the title if there is no
 * image or it fails to load.
 */
export function CourseCover({ title, src, className }: { title: string; src: string | null; className?: string }) {
  // Remember WHICH image failed, so a newly uploaded one is tried again.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  if (src && failedSrc !== src) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={src} alt="" onError={() => setFailedSrc(src)} className={cn("aspect-[16/9] w-full object-cover", className)} />
    );
  }
  const initials = title
    .split(/\s+/)
    .filter((w) => /^[A-Za-z]/.test(w))
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
  return (
    <div
      className={cn(
        "relative flex aspect-[16/9] w-full items-center justify-center overflow-hidden bg-[radial-gradient(circle_at_25%_20%,#3a0a0d,#111111_65%)]",
        className
      )}
      aria-hidden
    >
      <div className="absolute inset-0 opacity-[0.07] [background-image:linear-gradient(#BB8B57_1px,transparent_1px),linear-gradient(90deg,#BB8B57_1px,transparent_1px)] [background-size:32px_32px]" />
      <span className="relative font-[family-name:var(--font-playfair)] text-5xl font-bold italic text-[#BB8B57]/80">{initials || "MUN"}</span>
    </div>
  );
}
