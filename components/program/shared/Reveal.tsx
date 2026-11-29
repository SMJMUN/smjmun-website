import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";

type Direction = "up" | "down" | "left" | "right" | "none";

interface RevealProps {
  children: React.ReactNode;
  className?: string;
  direction?: Direction;
  /** seconds */
  delay?: number;
  /** seconds */
  duration?: number;
  distance?: number;
  /** kept for API compatibility; reveals always run once */
  once?: boolean;
  margin?: string;
}

/* CSS-driven reveal (see app/styles/site.css + RevealObserver).
   Same props as the old framer-motion version, zero JS per instance. */
export function Reveal({
  children,
  className,
  direction = "up",
  delay = 0,
  duration = 0.7,
  distance = 40,
}: RevealProps) {
  const offset: Record<Direction, [string, string]> = {
    up: ["0px", `${distance}px`],
    down: ["0px", `-${distance}px`],
    left: [`${distance}px`, "0px"],
    right: [`-${distance}px`, "0px"],
    none: ["0px", "0px"],
  };
  const [rx, ry] = offset[direction];
  const style = {
    "--rx": rx,
    "--ry": ry,
    "--rdur": `${Math.round(duration * 1000)}ms`,
    "--rdelay": `${Math.round(delay * 1000)}ms`,
  } as CSSProperties;

  return (
    <div data-reveal="" className={cn(className)} style={style}>
      {children}
    </div>
  );
}
