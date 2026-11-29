"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";

const GRADIENTS = [
  "from-[#83090E] to-[#BB8B57]",
  "from-[#5a0609] to-[#83090E]",
  "from-[#BB8B57] to-[#8a6238]",
  "from-[#2a2a2a] to-[#83090E]",
  "from-[#8a6238] to-[#d9b48a]",
  "from-[#3a0a0d] to-[#BB8B57]",
];

function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

/** Google profile photo when we have one, otherwise coloured initials. */
export function Avatar({ name, src, size = 36, className }: { name: string; src?: string | null; size?: number; className?: string }) {
  const [failed, setFailed] = useState(false);
  const initials =
    name
      .replace(/@.*/, "")
      .split(/[\s._-]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]!.toUpperCase())
      .join("") || "?";
  const style = { width: size, height: size, fontSize: Math.max(10, size * 0.38) };
  if (src && !failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt=""
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        style={style}
        className={cn("shrink-0 rounded-full object-cover ring-1 ring-white/10", className)}
      />
    );
  }
  return (
    <span
      aria-hidden
      style={style}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br font-semibold text-white ring-1 ring-white/10",
        GRADIENTS[hash(name) % GRADIENTS.length],
        className
      )}
    >
      {initials}
    </span>
  );
}
