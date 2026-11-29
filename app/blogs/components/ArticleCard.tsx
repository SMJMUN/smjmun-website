import Image from "next/image";
import Link from "next/link";
import { urlFor } from "@/lib/sanity/image";
import type { Blog } from "@/lib/sanity/blog/types";
import { ArrowUpRight } from "lucide-react";

function formatDate(dateStr: string) {
  return new Date(dateStr).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function estimateReadingTime(excerpt?: string): string {
  if (!excerpt) return "3 min read";
  const words = excerpt.split(/\s+/).length;
  const minutes = Math.max(1, Math.ceil((words * 5) / 200));
  return `${minutes} min read`;
}

interface ArticleCardProps {
  post: Blog;
  variant?: "default" | "compact";
}

export default function ArticleCard({ post, variant = "default" }: ArticleCardProps) {
  const coverUrl = post.coverImage
    ? urlFor(post.coverImage).width(800).height(500).quality(80).url()
    : null;

  const category = post.tags?.[0] ?? "Journal";
  const readTime = estimateReadingTime(post.excerpt);

  if (variant === "compact") {
    return (
      <Link
        href={`/blogs/${post.slug.current}`}
        className="group flex gap-4 items-start no-underline"
        aria-label={`Read: ${post.title}`}
      >
        {/* Thumbnail */}
        <div className="flex-shrink-0 w-16 h-16 bg-[#1A1A1A] overflow-hidden relative">
          {coverUrl ? (
            <Image
              src={coverUrl}
              alt={post.title}
              fill
              unoptimized
              sizes="64px"
              className="object-cover rounded-md  transition-transform duration-500 group-hover:scale-105"
            />
          ) : (
            <div className="w-full h-full bg-white/10" />
          )}
        </div>
        {/* Text */}
        <div className="flex-1 min-w-0">
          <p
            className="font-sans text-[11px] font-medium tracking-[0.12em] uppercase text-gold mb-1"
          >
            {category} 
          </p>
          <h4
            className="font-serif text-[14px] font-bold leading-snug text-white line-clamp-2 group-hover:text-white/80 transition-colors duration-300"
          >
            {post.title}
          </h4>
          <p className="font-sans text-[11px] text-white/40 mt-1">
            {formatDate(post.publishedAt)}
          </p>
        </div>
      </Link>
    );
  }

  return (
    <article className="group panel panel-hover flex h-full flex-col overflow-hidden">
      <Link href={`/blogs/${post.slug.current}`} className="relative block aspect-[16/10] overflow-hidden" tabIndex={-1} aria-hidden>
        {coverUrl ? (
          <Image src={coverUrl} alt="" fill unoptimized sizes="(max-width:640px) 100vw, 40vw" className="object-cover transition-transform duration-[1200ms] ease-out group-hover:scale-[1.05]" />
        ) : (
          <div className="h-full w-full bg-[linear-gradient(135deg,#171717,rgba(187,139,87,.1))]" />
        )}
        <span className="absolute left-4 top-4 rounded-full bg-[#BB8B57] px-3 py-1 text-[10px] font-bold uppercase tracking-[0.16em] text-black">{category}</span>
      </Link>
      <div className="flex flex-1 flex-col p-6">
        <p className="text-[11px] uppercase tracking-[0.16em] text-[#7A7A7A]">
          {post.publishedAt ? formatDate(post.publishedAt) : ""} · {readTime}
        </p>
        <h3 className="mt-3 font-[family-name:var(--font-playfair)] text-[1.4rem] leading-snug text-white transition-colors group-hover:text-[#BB8B57]">
          <Link href={`/blogs/${post.slug.current}`}>{post.title}</Link>
        </h3>
        {post.excerpt && <p className="mt-3 line-clamp-3 text-sm leading-relaxed text-[#9A9A9A]">{post.excerpt}</p>}
        <div className="mt-auto flex items-center justify-between pt-6">
          <span className="text-[11px] font-semibold uppercase tracking-[0.2em] text-white/70 group-hover:text-[#BB8B57]">Read article</span>
          <span className="grid size-9 place-items-center rounded-full border border-white/15 text-white transition-all duration-300 group-hover:rotate-45 group-hover:border-[#BB8B57] group-hover:bg-[#BB8B57] group-hover:text-black">
            <ArrowUpRight size={15} />
          </span>
        </div>
      </div>
    </article>
  );
}
