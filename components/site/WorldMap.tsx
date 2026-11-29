import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";
import {
  MAP_VIEW,
  LAND_PATH,
  INDIA_PATH,
  DOTS_PATH,
  MAP_CITIES,
  MAP_ARCS,
} from "@/lib/site/world-map-data";

type Variant = "dots" | "outline" | "both";

/* A real, projected world map (Natural Earth; data pre-computed by
   scripts/build-world-map.mjs). Pure SVG rendered on the server:
   arcs draw on when revealed, hub cities pulse, all via CSS. */
export function WorldMap({
  variant = "both",
  className,
  showLabels = true,
}: {
  variant?: Variant;
  className?: string;
  showLabels?: boolean;
}) {
  const { w, h } = MAP_VIEW;
  // Labels: hubs are clustered, so only show one India label.
  const labelled = MAP_CITIES.filter((c) => c.id !== "indore" && c.id !== "mumbai");

  return (
    <div data-reveal="" data-loop="" className={cn("relative w-full", className)} style={{ "--ry": "0px" } as CSSProperties}>
      <svg viewBox={`0 0 ${w} ${h}`} className="h-auto w-full" role="img" aria-label="SMJMUN network: India connected to Dubai, London, New York and Singapore">
        <defs>
          <linearGradient id="arc-grad" x1="0" x2="1">
            <stop offset="0" stopColor="#BB8B57" stopOpacity="0.15" />
            <stop offset="0.5" stopColor="#BB8B57" stopOpacity="0.95" />
            <stop offset="1" stopColor="#e8c79c" stopOpacity="0.7" />
          </linearGradient>
          <radialGradient id="hub-glow">
            <stop offset="0" stopColor="#BB8B57" stopOpacity="0.45" />
            <stop offset="1" stopColor="#BB8B57" stopOpacity="0" />
          </radialGradient>
        </defs>

        {(variant === "outline" || variant === "both") && <path d={LAND_PATH} className="map-land" />}
        {(variant === "dots" || variant === "both") && <path d={DOTS_PATH} className="map-dots" />}
        <path d={INDIA_PATH} className="map-india" />

        {/* India glow */}
        <circle cx={MAP_CITIES[0].x} cy={MAP_CITIES[0].y + 14} r="60" fill="url(#hub-glow)" />

        {MAP_ARCS.map((a, i) => (
          <path key={`${a.from}-${a.to}`} d={a.d} className="map-arc" style={{ "--len": a.length, "--i": i } as CSSProperties} />
        ))}

        {MAP_CITIES.map((c, i) => (
          <g key={c.id}>
            {!("hub" in c) && (
              <circle cx={c.x} cy={c.y} r="4" fill="none" stroke="#BB8B57" strokeWidth="1" className="map-pulse" style={{ "--i": i } as CSSProperties} />
            )}
            <circle cx={c.x} cy={c.y} r={"hub" in c ? 2.6 : 3.2} fill={"hub" in c ? "#fff" : "#BB8B57"} />
          </g>
        ))}

        {showLabels &&
          labelled.map((c) => {
            const left = c.id === "dubai";
            const name = c.id === "delhi" ? "India" : c.name;
            return (
              <text
                key={c.id}
                x={left ? c.x - 10 : c.x + 10}
                y={c.id === "delhi" ? c.y - 10 : c.y + 3.5}
                textAnchor={left ? "end" : "start"}
                className="map-label"
                style={c.id === "delhi" ? { fill: "#BB8B57" } : undefined}
              >
                {name}
              </text>
            );
          })}
      </svg>
    </div>
  );
}
