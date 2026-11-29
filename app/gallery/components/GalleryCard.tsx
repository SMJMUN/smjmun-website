import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight, Calendar, Images, MapPin } from "lucide-react";
import { urlFor } from "@/lib/sanity/image";
import type { Gallery } from "@/lib/sanity/gallery/types";

/* Album card: stacked-print edges behind a full-bleed cover, details over a
   gradient, arrow chip on hover. */
export default function GalleryCard({ gallery }: { gallery: Gallery }) {
  const cover = gallery.coverImage ? urlFor(gallery.coverImage).width(900).height(1125).fit("crop").quality(72).url() : null;
  const date = gallery.eventDate ? new Date(gallery.eventDate).toLocaleDateString("en-IN", { month: "long", year: "numeric" }) : null;
  const href = `/gallery/${gallery.slug.current}`;

  return (
    <article className="group relative pt-3">
      {/* print stack */}
      <span aria-hidden className="absolute inset-x-6 top-0 h-6 rounded-t-[18px] border border-white/[0.06] bg-[#151515] transition-transform duration-500 group-hover:-translate-y-1" />
      <span aria-hidden className="absolute inset-x-3 top-1.5 h-6 rounded-t-[18px] border border-white/[0.08] bg-[#1a1a1a] transition-transform duration-500 group-hover:-translate-y-0.5" />

      <Link href={href} className="frame relative block aspect-[4/5]">
        {cover ? (
          <Image src={cover} alt={gallery.title} fill unoptimized sizes="(max-width:768px) 100vw, 33vw" className="object-cover" />
        ) : (
          <div className="h-full w-full bg-[linear-gradient(135deg,#171717,rgba(187,139,87,.1))]" />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/30 to-transparent" />

        <div className="absolute left-4 right-4 top-4 flex items-center justify-between">
          {gallery.photoCount !== undefined && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/50 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-white">
              <Images size={12} /> {gallery.photoCount}
            </span>
          )}
          <span className="grid size-10 place-items-center rounded-full border border-white/20 text-white transition-all duration-300 group-hover:rotate-45 group-hover:border-[#BB8B57] group-hover:bg-[#BB8B57] group-hover:text-black">
            <ArrowUpRight size={16} />
          </span>
        </div>

        <div className="absolute inset-x-0 bottom-0 p-6">
          <h3 className="font-[family-name:var(--font-playfair)] text-2xl leading-tight text-white md:text-[1.7rem]">{gallery.title}</h3>
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-white/65">
            {date && (
              <span className="inline-flex items-center gap-1.5"><Calendar size={12} className="text-[#BB8B57]" />{date}</span>
            )}
            {gallery.location && (
              <span className="inline-flex items-center gap-1.5"><MapPin size={12} className="text-[#BB8B57]" />{gallery.location}</span>
            )}
          </div>
          {gallery.description && <p className="mt-3 line-clamp-2 max-h-0 text-sm text-white/70 opacity-0 transition-all duration-500 group-hover:max-h-12 group-hover:opacity-100">{gallery.description}</p>}
        </div>
      </Link>
    </article>
  );
}
