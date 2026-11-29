import Link from "next/link";
import Image from "next/image";
import { ArrowUpRight, Calendar, MapPin, Users } from "lucide-react";
import { urlFor } from "@/lib/sanity/image";
import type { Conference } from "@/lib/sanity/conference/types";

const STATUS: Record<string, { text: string; dot: string }> = {
  upcoming: { text: "Upcoming", dot: "bg-[#BB8B57]" },
  live: { text: "Live now", dot: "bg-emerald-400 animate-pulse" },
  completed: { text: "Completed", dot: "bg-white/30" },
};

/* Ticket-style conference card: photo, date block, meta row, arrow. */
export default function ConferenceCard({ conference }: { conference: Conference }) {
  const cover = conference.heroImage ? urlFor(conference.heroImage).width(900).height(600).fit("crop").quality(75).url() : null;

  let statusKey: string = conference.status;
  // Server component: "now" is the request time, which is what we want.
  // eslint-disable-next-line react-hooks/purity
  if (conference.date && Date.now() > new Date(conference.date).getTime()) statusKey = "completed";
  const status = STATUS[statusKey] ?? STATUS.upcoming;

  const date = conference.date ? new Date(conference.date) : null;
  const day = date ? date.toLocaleDateString("en-IN", { day: "2-digit" }) : "--";
  const month = date ? date.toLocaleDateString("en-IN", { month: "short", year: "numeric" }) : "TBA";
  const href = `/conferences/${conference.slug.current}`;

  return (
    <article className="group panel panel-hover flex h-full flex-col overflow-hidden">
      <Link href={href} className="relative block aspect-[3/2] overflow-hidden" tabIndex={-1} aria-hidden>
        {cover ? (
          <Image src={cover} alt="" fill unoptimized sizes="(max-width:768px) 100vw, 33vw" className="object-cover transition-transform duration-[1200ms] ease-out group-hover:scale-[1.05]" />
        ) : (
          <div className="h-full w-full bg-[linear-gradient(135deg,#171717,rgba(187,139,87,.08))]" />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#111] via-transparent to-black/30" />
        <span className="absolute left-4 top-4 inline-flex items-center gap-2 rounded-full border border-white/15 bg-black/50 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-white">
          <span className={`size-1.5 rounded-full ${status.dot}`} />
          {status.text}
        </span>
        <div className="absolute bottom-0 right-4 translate-y-1/2 rounded-2xl border border-[#BB8B57]/40 bg-[#111] px-4 py-2 text-center">
          <p className="font-[family-name:var(--font-sora)] text-2xl font-semibold leading-none text-[#BB8B57]">{day}</p>
          <p className="mt-1 text-[10px] uppercase tracking-[0.14em] text-white/60">{month}</p>
        </div>
      </Link>

      <div className="flex flex-1 flex-col p-6 pt-8">
        <h3 className="font-[family-name:var(--font-playfair)] text-2xl leading-tight text-white">
          <Link href={href} className="after:absolute after:inset-0 focus:outline-none">
            {conference.title}
          </Link>
        </h3>
        <ul className="mt-5 space-y-2 text-sm text-[#9A9A9A]">
          {conference.venue && (
            <li className="flex items-center gap-2.5">
              <MapPin size={14} className="text-[#BB8B57]" />
              <span className="line-clamp-1">{conference.venue}</span>
            </li>
          )}
          <li className="flex items-center gap-2.5">
            <Calendar size={14} className="text-[#BB8B57]" />
            {date ? date.toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" }) : "Date to be announced"}
          </li>
          {conference.committees?.length ? (
            <li className="flex items-center gap-2.5">
              <Users size={14} className="text-[#BB8B57]" />
              {conference.committees.length} committees
            </li>
          ) : null}
        </ul>
        <div className="mt-auto flex items-center justify-between border-t border-white/[0.08] pt-5">
          <span className="text-[11px] font-semibold uppercase tracking-[0.2em] text-white/70 transition-colors group-hover:text-[#BB8B57]">
            {statusKey === "completed" ? "View recap" : conference.registrationOpen ? "Register" : "Details"}
          </span>
          <span className="grid size-9 place-items-center rounded-full border border-white/15 text-white transition-all duration-300 group-hover:rotate-45 group-hover:border-[#BB8B57] group-hover:bg-[#BB8B57] group-hover:text-black">
            <ArrowUpRight size={16} />
          </span>
        </div>
      </div>
    </article>
  );
}
