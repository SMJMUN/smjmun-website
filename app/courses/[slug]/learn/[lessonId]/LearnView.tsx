"use client";

import {
  ArrowLeft,
  ArrowRight,
  BookOpenText,
  CheckCircle2,
  Lock,
  MessageCircle,
  PlayCircle,
  Sparkles,
  Star,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useState } from "react";
import { cn } from "@/lib/utils";
import { formatDateIST, formatDuration } from "@/lib/courses/format";
import { Discussion } from "../../../_components/Discussion";
import { FeedbackForm } from "../../../_components/FeedbackForm";
import { SecurePlayer } from "../../../_components/SecurePlayer";
import { Thumb } from "../../../_components/Thumb";

type SidebarLesson = {
  id: string;
  title: string;
  durationSec: number | null;
  thumbnailUrl: string | null;
  completed: boolean;
  open: boolean;
  isPreview: boolean;
};

type Tab = "discussion" | "about" | "feedback";

export function LearnView({
  course,
  lesson,
  sections,
  prevHref,
  nextHref,
  enrolled,
  position,
  viewer,
}: {
  course: { id: string; slug: string; title: string };
  lesson: {
    id: string;
    title: string;
    description: string | null;
    isPreview: boolean;
  };
  sections: { id: string | null; title: string; lessons: SidebarLesson[] }[];
  prevHref: string | null;
  nextHref: string | null;
  enrolled: boolean;
  position: { index: number; total: number };
  viewer: { name: string; avatarUrl: string | null } | null;
}) {
  const [done, setDone] = useState<Set<string>>(
    () =>
      new Set(
        sections.flatMap((s) =>
          s.lessons.filter((l) => l.completed).map((l) => l.id),
        ),
      ),
  );
  const [accessUntil, setAccessUntil] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>(
    lesson.description ? "about" : "discussion",
  );
  const [commentCount, setCommentCount] = useState<number | null>(null);
  const onCompleted = useCallback(
    (id: string) => setDone((d) => new Set(d).add(id)),
    [],
  );
  const total = sections.reduce((n, s) => n + s.lessons.length, 0);
  const pct = total ? Math.round((done.size / total) * 100) : 0;

  const tabs: {
    id: Tab;
    label: string;
    icon: typeof MessageCircle;
    count?: number | null;
  }[] = [
    { id: "about", label: "About", icon: BookOpenText },
    {
      id: "discussion",
      label: "Discussion",
      icon: MessageCircle,
      count: commentCount,
    },
    { id: "feedback", label: "Rate & feedback", icon: Star },
  ];

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
      <div className="min-w-0 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink/62">
          <Link
            href={`/courses/${course.slug}`}
            className="inline-flex h-8 min-w-0 max-w-full items-center gap-1.5 rounded-[10px] border border-line bg-ink/[0.042] px-3 text-ink/80 transition hover:border-line-2 hover:bg-ink/[0.07] hover:text-ink"
          >
            <ArrowLeft className="size-3.5 shrink-0" />{" "}
            <span className="truncate">{course.title}</span>
          </Link>
          <span className="inline-flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-line bg-ink/[0.021] px-2.5 py-0.5 tabular-nums">
              Lesson {position.index} of {position.total}
            </span>
            {enrolled && accessUntil && (
              <span>Access until {formatDateIST(accessUntil)}</span>
            )}
          </span>
        </div>

        <div className="-mx-4 sm:mx-0">
        <SecurePlayer
          key={lesson.id}
          lessonId={lesson.id}
          courseSlug={course.slug}
          nextHref={nextHref}
          onCompleted={onCompleted}
          onAccessUntil={setAccessUntil}
        />
        </div>

        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-2xl leading-tight text-ink sm:text-[32px]">
              {lesson.title}
            </h1>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {done.has(lesson.id) && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                  <CheckCircle2 className="size-3.5" /> Completed
                </span>
              )}
              {lesson.isPreview && !enrolled && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#BB8B57]/40 bg-[#BB8B57]/10 px-2.5 py-0.5 text-[11px] font-semibold text-[#8a6238]">
                  <PlayCircle className="size-3.5" /> Free preview
                </span>
              )}
            </div>
          </div>
          <div className="flex w-full gap-2 sm:w-auto">
            {prevHref && (
              <Link
                href={prevHref}
                className="inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-[14px] border border-line-2 sm:h-10 sm:flex-none bg-ink/[0.015] px-4 text-sm text-ink/84 transition hover:border-[#BB8B57]/60 hover:text-ink"
              >
                <ArrowLeft className="size-4" /> Previous
              </Link>
            )}
            {nextHref && (
              <Link
                href={nextHref}
                className="inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-[14px] bg-gradient-to-r sm:h-10 sm:flex-none from-[#83090E] to-[#5a0609] px-4 text-sm font-medium text-white shadow-[0_10px_30px_-12px_rgba(131,9,14,0.9)] transition hover:brightness-110"
              >
                Next lesson <ArrowRight className="size-4" />
              </Link>
            )}
          </div>
        </div>

        {lesson.isPreview && !enrolled && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[18px] border border-[#BB8B57]/25 bg-[linear-gradient(110deg,rgba(187,139,87,0.12),rgba(187,139,87,0.06))] p-4">
            <span className="inline-flex items-center gap-2 text-sm text-ink/84">
              <Sparkles className="size-4 text-[#8a6238]" /> Enjoying the
              preview? All {total} lessons are waiting.
            </span>
            <Link
              href={`/courses/${course.slug}`}
              className="inline-flex h-10 w-full items-center justify-center rounded-[12px] bg-[#BB8B57] sm:h-9 sm:w-auto px-4 text-[13px] font-semibold text-[#0A0A0A] transition hover:bg-[#c99a66]"
            >
              Get full access
            </Link>
          </div>
        )}

        {/* Tabs */}
        <div>
          <div
            className="-mx-4 flex gap-1 overflow-x-auto border-b px-4 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden border-line"
            role="tablist"
          >
            {tabs.map((t) => (
              <button
                key={t.id}
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
                className={cn(
                  "relative -mb-px inline-flex shrink-0 items-center gap-2 border-b-2 px-3 py-3 text-sm transition sm:px-4",
                  tab === t.id
                    ? "border-[#BB8B57] text-ink"
                    : "border-transparent text-ink/65 hover:text-ink",
                )}
              >
                <t.icon
                  className={cn("size-4", tab === t.id && "text-[#a57541]")}
                />
                {t.label}
                {t.count !== undefined && t.count !== null && (
                  <span className="rounded-full bg-ink/[0.07] px-1.5 text-[10.5px] tabular-nums text-ink/76">
                    {t.count}
                  </span>
                )}
              </button>
            ))}
          </div>
          <div className="pt-6">
            {tab === "about" &&
              (lesson.description ? (
                <p className="max-w-3xl whitespace-pre-line text-[15px] leading-relaxed text-ink/80">
                  {lesson.description}
                </p>
              ) : (
                <p className="text-sm text-ink/60">
                  No notes for this lesson.
                </p>
              ))}
            {/* Kept mounted so the count stays fresh when switching tabs. */}
            <div hidden={tab !== "discussion"}>
              <Discussion
                lessonId={lesson.id}
                viewer={viewer}
                onCount={setCommentCount}
              />
            </div>
            {tab === "feedback" && (
              <div className="max-w-2xl">
                <FeedbackForm
                  courseId={course.id}
                  lessonId={lesson.id}
                  lessonTitle={lesson.title}
                  signedIn={!!viewer}
                />
              </div>
            )}
          </div>
        </div>
      </div>

      <aside className="min-w-0 xl:sticky xl:top-24 xl:self-start">
        <div className="overflow-hidden rounded-[22px] border border-line bg-paper shadow-[0_30px_60px_-40px_rgba(131,9,14,0.5)]">
          <div className="border-b border-line bg-[linear-gradient(135deg,rgba(187,139,87,0.10),transparent_70%)] px-4 py-4">
            <div className="text-[11px] font-semibold uppercase tracking-[0.22em] text-[#a57541]">
              Course content
            </div>
            {enrolled && (
              <div className="mt-3">
                <div className="flex items-baseline justify-between text-[12px]">
                  <span className="text-ink/76">
                    {done.size}/{total} lessons
                  </span>
                  <span className="font-semibold tabular-nums text-ink">
                    {pct}%
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-ink/[0.07]">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#BB8B57] via-[#c99a66] to-[#d9b48a] transition-all"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            )}
          </div>
          <div className="max-h-[60vh] overflow-y-auto xl:max-h-[calc(100vh-240px)]">
            {sections.map((s) => (
              <div key={s.id ?? "loose"}>
                <div className="sticky top-0 z-[1] bg-paper/95 px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-ink/62 backdrop-blur">
                  {s.title}
                </div>
                <ul>
                  {s.lessons.map((l) => {
                    const current = l.id === lesson.id;
                    const isDone = done.has(l.id);
                    const inner = (
                      <>
                        <span className="flex w-5 shrink-0 justify-center">
                          {isDone ? (
                            <CheckCircle2 className="size-4 text-emerald-700" />
                          ) : current ? (
                            <PlayCircle className="size-4 text-[#a57541]" />
                          ) : l.open ? (
                            <span className="size-3 rounded-full border border-line-2" />
                          ) : (
                            <Lock className="size-3.5 text-ink/45" />
                          )}
                        </span>
                        <Thumb
                          src={l.thumbnailUrl}
                          label={l.title}
                          className="w-16"
                        />
                        <span
                          className={cn(
                            "min-w-0 flex-1 truncate text-[13px]",
                            current
                              ? "font-medium text-ink"
                              : "text-ink/76",
                          )}
                        >
                          {l.title}
                        </span>
                        <span className="text-[11px] tabular-nums text-ink/50">
                          {formatDuration(l.durationSec)}
                        </span>
                      </>
                    );
                    return (
                      <li key={l.id}>
                        {l.open && !current ? (
                          <Link
                            href={`/courses/${course.slug}/learn/${l.id}`}
                            className="flex items-center gap-2.5 px-4 py-2.5 transition hover:bg-ink/[0.028]"
                          >
                            {inner}
                          </Link>
                        ) : (
                          <div
                            className={cn(
                              "flex items-center gap-2.5 px-4 py-2.5",
                              current &&
                                "border-l-2 border-[#BB8B57] bg-[#BB8B57]/[0.08]",
                            )}
                          >
                            {inner}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </aside>
    </div>
  );
}
