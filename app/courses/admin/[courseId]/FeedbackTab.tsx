"use client";

import { Mail, MessageSquareQuote, Search, Star } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import { formatDateTimeIST } from "@/lib/courses/format";
import { Empty, Spinner } from "../../_components/ui";
import { courseApi } from "../../_components/api";
import { Avatar } from "../../_components/Avatar";
import { NUM } from "../_studio/ui";

type Item = {
  id: string;
  rating: number;
  message: string;
  createdAt: string;
  emailed: boolean;
  email: string;
  name: string | null;
  avatarUrl: string | null;
  lessonTitle: string | null;
  courseTitle?: string;
};
type Data = {
  count: number;
  average: number | null;
  distribution: { rating: number; count: number }[];
  items: Item[];
};

/** One course's feedback, or every course's when `courseId` is omitted (Studio home). */
export function FeedbackTab({ courseId }: { courseId?: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stars, setStars] = useState<number | null>(null);
  const [q, setQ] = useState("");

  useEffect(() => {
    courseApi<Data>(
      `/api/courses/admin/feedback${courseId ? `?courseId=${encodeURIComponent(courseId)}` : ""}`,
    ).then(setData, (e) =>
      setError(e instanceof Error ? e.message : "Could not load feedback."),
    );
  }, [courseId]);

  const shown = useMemo(() => {
    if (!data) return [];
    const needle = q.trim().toLowerCase();
    return data.items.filter(
      (f) =>
        (stars === null || f.rating === stars) &&
        (!needle ||
          `${f.email} ${f.name ?? ""} ${f.message} ${f.lessonTitle ?? ""} ${f.courseTitle ?? ""}`
            .toLowerCase()
            .includes(needle)),
    );
  }, [data, stars, q]);

  if (error) return <p className="text-sm text-red-700">{error}</p>;
  if (!data)
    return (
      <div className="flex items-center gap-2 py-10 text-sm text-ink/62">
        <Spinner /> Loading feedback…
      </div>
    );
  if (data.count === 0)
    return (
      <Empty title="No feedback yet">
        Learners can rate the course and leave a note under every lesson. Each
        one is saved here and emailed to the founder/owner addresses in
        COURSE_FEEDBACK_EMAILS.
      </Empty>
    );

  const max = Math.max(1, ...data.distribution.map((d) => d.count));
  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-[260px_1fr]">
        <div className="rounded-[20px] border border-line bg-[linear-gradient(150deg,#f6e9dc,#fffdf9)] p-5">
          <div className="text-[11px] uppercase tracking-[0.2em] text-ink/60">
            Average rating
          </div>
          <div className={cn("mt-2 text-5xl text-ink", NUM)}>
            {data.average?.toFixed(1)}
          </div>
          <div className="mt-1 text-[15px] tracking-[3px] text-[#a57541]">
            {"★".repeat(Math.round(data.average ?? 0))}
            <span className="text-ink/35">
              {"★".repeat(5 - Math.round(data.average ?? 0))}
            </span>
          </div>
          <div className="mt-2 text-xs text-ink/60">
            {data.count} response{data.count === 1 ? "" : "s"}
          </div>
        </div>
        <div className="space-y-1.5 rounded-[20px] border border-line bg-paper p-5">
          {data.distribution.map((d) => (
            <button
              key={d.rating}
              onClick={() => setStars(stars === d.rating ? null : d.rating)}
              className={cn(
                "flex w-full items-center gap-3 rounded-[10px] px-2 py-1 text-left transition",
                stars === d.rating
                  ? "bg-[#BB8B57]/12"
                  : "hover:bg-ink/[0.028]",
              )}
            >
              <span className="inline-flex w-10 items-center gap-1 text-[13px] text-ink/80">
                {d.rating}{" "}
                <Star className="size-3 fill-[#BB8B57] text-[#a57541]" />
              </span>
              <span className="h-2 flex-1 overflow-hidden rounded-full bg-ink/[0.042]">
                <span
                  className="block h-full rounded-full bg-gradient-to-r from-[#BB8B57] to-[#d9b48a]"
                  style={{ width: `${(d.count / max) * 100}%` }}
                />
              </span>
              <span
                className={cn("w-8 text-right text-[12px] text-ink/65", NUM)}
              >
                {d.count}
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="inline-flex items-center gap-2 text-lg text-ink">
          <MessageSquareQuote className="size-4 text-[#a57541]" />
          {stars ? `${stars}-star feedback` : "All feedback"}{" "}
          <span className="text-sm text-ink/55">({shown.length})</span>
        </h3>
        <label className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink/50" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search email, name or text"
            className="h-10 w-full rounded-[12px] border border-line bg-paper pl-9 pr-3 text-sm text-ink outline-none placeholder:text-ink/45 focus:border-[#BB8B57]/70"
          />
        </label>
      </div>

      <ul className="space-y-3">
        {shown.map((f) => (
          <li
            key={f.id}
            className="rounded-[18px] border border-line bg-paper p-4 sm:p-5"
          >
            <div className="flex flex-wrap items-start gap-3">
              <Avatar name={f.name || f.email} src={f.avatarUrl} size={40} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <a
                    href={`mailto:${f.email}`}
                    className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#8a6238] hover:underline"
                  >
                    <Mail className="size-3.5" /> {f.email}
                  </a>
                  {f.name && (
                    <span className="text-[13px] text-ink/70">{f.name}</span>
                  )}
                  <span className="text-[13px] tracking-[2px] text-[#a57541]">
                    {"★".repeat(f.rating)}
                    <span className="text-ink/35">
                      {"★".repeat(5 - f.rating)}
                    </span>
                  </span>
                </div>
                <div className="mt-0.5 text-[11.5px] text-ink/55">
                  {formatDateTimeIST(f.createdAt)}
                  {!courseId && f.courseTitle ? ` · ${f.courseTitle}` : ""}
                  {f.lessonTitle
                    ? ` · Lesson: ${f.lessonTitle}`
                    : " · Whole course"}
                  {f.emailed ? " · emailed to owner" : ""}
                </div>
                <p className="mt-2.5 whitespace-pre-line text-[14px] leading-relaxed text-ink/88">
                  {f.message}
                </p>
              </div>
            </div>
          </li>
        ))}
        {shown.length === 0 && (
          <p className="py-6 text-center text-sm text-ink/60">
            No feedback matches.
          </p>
        )}
      </ul>
    </div>
  );
}
