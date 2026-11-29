"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight, Search } from "lucide-react";
import { urlFor } from "@/lib/sanity/image";
import type { Blog } from "@/lib/sanity/blog/types";

interface BlogHeroProps {
  featuredPost?: Blog;
  searchValue: string;
  onSearch: (q: string) => void;
}

/* Journal masthead: title + live search on the left, the featured article
   as a large cover story on the right. */
export default function BlogHero({ featuredPost, searchValue, onSearch }: BlogHeroProps) {
  const cover = featuredPost?.coverImage ? urlFor(featuredPost.coverImage).width(1200).height(900).fit("crop").quality(75).url() : null;
  const date = featuredPost?.publishedAt ? new Date(featuredPost.publishedAt).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" }) : "";

  return (
    <section className="grain relative overflow-hidden bg-[#0A0A0A] pb-16 pt-36 md:pb-24 md:pt-44">
      <div className="glow-gold pointer-events-none absolute -left-40 top-0 size-[620px]" aria-hidden />
      <div className="relative mx-auto grid w-full max-w-[1280px] items-end gap-12 px-5 sm:px-8 lg:grid-cols-[1fr_1.05fr] lg:px-12">
        <div>
          <p className="kicker site-rise">The SMJMUN Journal</p>
          <h1 className="display site-rise mt-6 text-[clamp(2.8rem,7vw,6rem)] !leading-[0.95]" style={{ "--d": 1 } as React.CSSProperties}>
            Ideas from <em>the room.</em>
          </h1>
          <p className="site-rise mt-6 max-w-md text-base leading-relaxed text-white/70" style={{ "--d": 2 } as React.CSSProperties}>
            Guides, reflections and research from delegates, chairs and mentors across the SMJMUN community.
          </p>
          <label className="site-rise group mt-10 flex max-w-md items-center gap-3 rounded-full border border-white/15 bg-white/[0.03] px-5 py-3.5 transition-colors focus-within:border-[#BB8B57]" style={{ "--d": 3 } as React.CSSProperties}>
            <Search size={16} className="ico text-[#BB8B57] group-focus-within:scale-110" />
            <span className="sr-only">Search articles</span>
            <input
              type="search"
              value={searchValue}
              onChange={(e) => onSearch(e.target.value)}
              placeholder="Search articles, topics, committees…"
              className="w-full bg-transparent text-sm text-white placeholder:text-white/40 outline-none"
            />
          </label>
        </div>

        {featuredPost && (
          <Link href={`/blogs/${featuredPost.slug.current}`} className="site-rise group frame relative block aspect-[4/3]" style={{ "--d": 2 } as React.CSSProperties}>
            {cover && <Image src={cover} alt={featuredPost.title} fill unoptimized priority sizes="(min-width:1024px) 50vw, 100vw" className="object-cover" />}
            <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/35 to-transparent" />
            <span className="absolute left-5 top-5 rounded-full bg-[#BB8B57] px-3 py-1 text-[10px] font-bold uppercase tracking-[0.16em] text-black">Cover story</span>
            <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-6 p-6 md:p-8">
              <div>
                <p className="text-[11px] uppercase tracking-[0.16em] text-white/60">{date}{featuredPost.author ? ` · ${featuredPost.author}` : ""}</p>
                <h2 className="mt-2 font-[family-name:var(--font-playfair)] text-2xl leading-tight text-white md:text-[2rem]">{featuredPost.title}</h2>
                {featuredPost.excerpt && <p className="mt-2 line-clamp-2 max-w-lg text-sm text-white/70">{featuredPost.excerpt}</p>}
              </div>
              <span className="grid size-12 shrink-0 place-items-center rounded-full border border-white/25 text-white transition-all duration-300 group-hover:rotate-45 group-hover:border-[#BB8B57] group-hover:bg-[#BB8B57] group-hover:text-black">
                <ArrowUpRight size={18} />
              </span>
            </div>
          </Link>
        )}
      </div>
    </section>
  );
}
