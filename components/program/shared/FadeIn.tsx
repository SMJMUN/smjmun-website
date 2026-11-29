import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";

type Direction = "up" | "down" | "left" | "right" | "none";

interface FadeInProps {
  children: React.ReactNode;
  className?: string;
  direction?: Direction;
  /** seconds */
  delay?: number;
  /** seconds */
  duration?: number;
  /** Distance in pixels for the slide */
  distance?: number;
}

/* On-mount entrance, CSS only (was framer-motion). */
export function FadeIn({ children, className, direction = "up", delay = 0, duration = 0.7, distance = 30 }: FadeInProps) {
  const from = {
    up: `translate3d(0, ${distance}px, 0)`,
    down: `translate3d(0, -${distance}px, 0)`,
    left: `translate3d(${distance}px, 0, 0)`,
    right: `translate3d(-${distance}px, 0, 0)`,
    none: "none",
  }[direction];
  return (
    <div
      className={cn("fade-in", className)}
      style={{ "--fi-from": from, animationDuration: `${duration}s`, animationDelay: `${delay}s` } as CSSProperties}
    >
      {children}
    </div>
  );
}
