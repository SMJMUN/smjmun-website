"use client";

import { useState, useCallback } from "react";
import type { Gallery } from "@/lib/sanity/gallery/types";
import GalleryGrid from "./GalleryGrid";

interface GalleryPageClientProps {
  galleries: Gallery[];
  featuredGallery: Gallery | null;
}

function getYears(galleries: Gallery[]): string[] {
  const years = galleries
    .filter((g) => g.eventDate)
    .map((g) => new Date(g.eventDate!).getFullYear().toString());
  return Array.from(new Set(years)).sort((a, b) => Number(b) - Number(a));
}

export default function GalleryPageClient({
  galleries,
}: GalleryPageClientProps) {
  const [activeYear, setActiveYear] = useState("All");

  const years = getYears(galleries);

  const filtered =
    activeYear === "All"
      ? galleries
      : galleries.filter(
          (g) =>
            g.eventDate &&
            new Date(g.eventDate).getFullYear().toString() === activeYear
        );

  const handleYear = useCallback((year: string) => {
    setActiveYear(year);
  }, []);

  return (
    <>
      {/* Filters */}
      <div className="pb-6 pt-10">
        <div className="mx-auto w-full max-w-[1280px] px-5 sm:px-8 lg:px-12">
          <nav aria-label="Filter galleries by year" className="w-full">
            <div className="flex items-center gap-2 overflow-x-auto scrollbar-hide pb-1">
              {["All", ...years].map((year) => {
                const isActive = activeYear === year;
                return (
                  <button
                    key={year}
                    id={`gallery-filter-${year.toLowerCase()}`}
                    onClick={() => handleYear(year)}
                    aria-pressed={isActive}
                    className={`
                      flex-shrink-0 cursor-pointer whitespace-nowrap rounded-full border px-5 py-2.5 text-[11px] font-semibold uppercase tracking-[0.16em] transition-colors duration-300
                      ${
                        isActive
                          ? "border-[#BB8B57] bg-[#BB8B57] text-black"
                          : "border-white/15 bg-transparent text-white/55 hover:border-[#BB8B57]/60 hover:text-white"
                      }
                    `}
                  >
                    {year}
                  </button>
                );
              })}
            </div>
          </nav>
        </div>
      </div>

      {/* Grid */}
      <div className="mx-auto w-full max-w-[1280px] px-5 py-12 sm:px-8 lg:px-12 lg:py-16">
        <GalleryGrid galleries={filtered} />
      </div>
    </>
  );
}
