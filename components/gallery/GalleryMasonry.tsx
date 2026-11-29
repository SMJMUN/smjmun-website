"use client";

import { useCallback, useState } from "react";
import dynamic from "next/dynamic";
import Image from "next/image";
import { Expand } from "lucide-react";
import { urlFor } from "@/lib/sanity/image";
import type { GalleryImage } from "@/lib/sanity/gallery/types";
import { GALLERY_CATEGORY_LABELS } from "@/lib/sanity/gallery/types";

const GalleryLightbox = dynamic(() => import("./GalleryLightbox"), { ssr: false });

/* Sanity asset refs encode the original size: image-<hash>-1600x1067-jpg. */
function ratioOf(img: GalleryImage) {
  const m = img.asset?._ref?.match(/-(\d+)x(\d+)-/);
  return m ? Number(m[1]) / Number(m[2]) : 4 / 3;
}

/* True masonry (CSS columns) at each photo's real aspect ratio, so nothing
   is cropped and nothing shifts while loading. Lightbox loads on first open. */
export default function GalleryMasonry({ images, activeCategory = "All" }: { images: GalleryImage[]; activeCategory?: string }) {
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const close = useCallback(() => setLightboxIndex(null), []);

  const filtered =
    activeCategory === "All"
      ? images
      : images.filter((img) => img.category && (GALLERY_CATEGORY_LABELS[img.category] === activeCategory || img.category === activeCategory));

  if (filtered.length === 0) {
    return (
      <div className="rounded-[20px] border border-dashed border-white/10 py-20 text-center">
        <p className="font-[family-name:var(--font-playfair)] text-2xl italic text-white/60">No photographs in this category.</p>
        <p className="mt-2 text-sm text-[#7A7A7A]">Pick another category to keep exploring.</p>
      </div>
    );
  }

  return (
    <>
      <div className="masonry">
        {filtered.map((img, index) => {
          const ratio = ratioOf(img);
          const src = img.asset ? urlFor(img).width(ratio < 1 ? 600 : 800).quality(72).url() : null;
          const label = img.category && img.category !== "other" ? GALLERY_CATEGORY_LABELS[img.category] : null;
          return (
            <button
              key={img._key ?? index}
              type="button"
              onClick={() => setLightboxIndex(index)}
              aria-label={img.alt ?? `View photo ${index + 1}`}
              data-reveal=""
              style={{ "--d": index % 4 } as React.CSSProperties}
              className="group frame block w-full cursor-zoom-in"
            >
              <div className="relative w-full" style={{ aspectRatio: String(ratio) }}>
                {src && (
                  <Image
                    src={src}
                    alt={img.alt ?? `Conference photograph ${index + 1}`}
                    fill
                    unoptimized
                    loading={index < 4 ? "eager" : "lazy"}
                    sizes="(max-width:640px) 100vw, (max-width:1024px) 50vw, 25vw"
                    className="object-cover"
                  />
                )}
                <div className="absolute inset-0 flex items-end justify-between bg-gradient-to-t from-black/75 via-transparent to-transparent p-3 opacity-0 transition-opacity duration-300 group-hover:opacity-100">
                  {label ? <span className="rounded-full bg-black/60 px-2.5 py-1 text-[9px] font-semibold uppercase tracking-[0.16em] text-white">{label}</span> : <span />}
                  <span className="grid size-8 place-items-center rounded-full bg-[#BB8B57] text-black">
                    <Expand size={14} />
                  </span>
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {lightboxIndex !== null && <GalleryLightbox images={filtered} initialIndex={lightboxIndex} onClose={close} />}
    </>
  );
}
