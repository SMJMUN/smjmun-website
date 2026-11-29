import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getLearner } from "@/lib/courses/auth";
import { getCourseForLearner } from "@/lib/courses/catalog";
import { formatDateIST, formatDuration } from "@/lib/courses/format";
import { Badge } from "@/app/courses/_components/ui";
import { CourseCover } from "../_components/CourseCover";
import { FeedbackForm } from "../_components/FeedbackForm";
import { Thumb } from "../_components/Thumb";
import { BuyPanel } from "./BuyPanel";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const data = await getCourseForLearner(slug, null);
  return data ? { title: data.course.title, description: data.course.subtitle ?? undefined } : { title: "Course" };
}

export default async function CoursePage({ params }: Props) {
  const { slug } = await params;
  const learner = await getLearner();
  const data = await getCourseForLearner(slug, learner?.id ?? null);
  if (!data) notFound();
  const { course, sections, enrollment, plans } = data;
  const enrolled = enrollment.kind === "active";
  const progressPct = data.ordered.length ? Math.round((data.completedCount / data.ordered.length) * 100) : 0;

  return (
    <div className="space-y-10">
      <Link
        href="/courses"
        className="inline-flex h-8 items-center gap-1.5 rounded-[10px] border border-line bg-ink/[0.042] px-3 text-xs text-ink/80 transition hover:border-line-2 hover:bg-ink/[0.07] hover:text-ink"
      >
        <ArrowLeft className="size-3.5" /> All courses
      </Link>

      <div className="grid gap-8 lg:grid-cols-[1fr_380px]">
        <div className="min-w-0 space-y-8">
          <div>
            <div className="mb-3 flex flex-wrap gap-2">
              {course.level && <Badge tone="gold">{course.level}</Badge>}
              {course.status === "ARCHIVED" && <Badge tone="muted">No longer sold</Badge>}
            </div>
            <h1 className="text-3xl leading-tight text-ink sm:text-5xl">{course.title}</h1>
            {course.subtitle && <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-ink/70">{course.subtitle}</p>}
            <p className="mt-4 text-xs text-ink/60">
              {data.ordered.length} lesson{data.ordered.length === 1 ? "" : "s"} · {formatDuration(data.totalSec)} of video
            </p>
          </div>

          <div className="overflow-hidden rounded-[20px] border border-line lg:hidden">
            <CourseCover title={course.title} src={course.coverImageUrl} />
          </div>

          {course.description && (
            <section>
              <span className="section-label mb-3 block">About this course</span>
              <div className="max-w-3xl space-y-3 whitespace-pre-line text-[15px] leading-relaxed text-ink/80">{course.description}</div>
            </section>
          )}

          <section>
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
              <div>
                <span className="section-label mb-1.5 block">Curriculum</span>
                <h2 className="text-2xl text-ink">What you&apos;ll watch</h2>
              </div>
              {enrolled && data.ordered.length > 0 && (
                <span className="text-xs text-ink/62">
                  {data.completedCount}/{data.ordered.length} complete · {progressPct}%
                </span>
              )}
            </div>
            <div className="space-y-4">
              {sections.map((s) => (
                <div key={s.id ?? "loose"} className="overflow-hidden rounded-[22px] border border-line bg-paper/90 backdrop-blur">
                  <div className="border-b border-line bg-[linear-gradient(90deg,rgba(187,139,87,0.08),transparent_60%)] px-5 py-3 text-sm font-semibold text-ink">{s.title}</div>
                  <ul>
                    {s.lessons.map((l, i) => {
                      const canOpen = l.playable && (enrolled || (l.isPreview && course.status === "PUBLISHED"));
                      const inner = (
                        <>
                          <span
                            className={
                              "flex size-7 shrink-0 items-center justify-center rounded-full border text-[11px] " +
                              (l.completed ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-700" : "border-line-2 text-ink/62")
                            }
                          >
                            {l.completed ? "✓" : i + 1}
                          </span>
                          <Thumb src={l.thumbnailUrl} label={l.title} className="hidden w-24 sm:block" />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm text-ink/90">{l.title}</span>
                            {l.positionSec > 0 && !l.completed && <span className="text-[11px] text-[#a57541]">In progress</span>}
                          </span>
                          {l.isPreview && !enrolled && <Badge tone="gold">▶ Preview</Badge>}
                          {!canOpen && <span className="text-xs text-ink/50" aria-label="Locked">🔒</span>}
                          <span className="w-14 text-right text-xs tabular-nums text-ink/60">{formatDuration(l.durationSec)}</span>
                        </>
                      );
                      return (
                        <li key={l.id} className="border-b border-line last:border-0">
                          {canOpen ? (
                            <Link href={`/courses/${course.slug}/learn/${l.id}`} className="flex items-center gap-3 px-5 py-3 transition hover:bg-ink/[0.021]">
                              {inner}
                            </Link>
                          ) : (
                            <div className="flex items-center gap-3 px-5 py-3">{inner}</div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
              {sections.length === 0 && <p className="text-sm text-ink/62">Lessons are being added.</p>}
            </div>
          </section>

          {enrolled && (
            <section>
              <span className="section-label mb-3 block">Your feedback</span>
              <div className="max-w-2xl">
                <FeedbackForm courseId={course.id} lessonId={null} signedIn />
              </div>
            </section>
          )}
        </div>

        <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
          <div className="hidden overflow-hidden rounded-[20px] border border-line lg:block">
            <CourseCover title={course.title} src={course.coverImageUrl} />
          </div>
          <BuyPanel
            course={{ id: course.id, slug: course.slug, status: course.status }}
            plans={plans}
            signedIn={!!learner}
            hasProfile={!!(learner?.name && learner?.phone)}
            profile={{ name: learner?.name ?? "", phone: learner?.phone ?? "" }}
            enrollment={
              enrollment.kind === "active"
                ? { kind: "active", until: enrollment.expiresAt ? formatDateIST(enrollment.expiresAt) : null }
                : enrollment.kind === "expired"
                  ? { kind: "expired", until: formatDateIST(enrollment.expiresAt) }
                  : { kind: enrollment.kind }
            }
            continueHref={data.resumeLessonId ? `/courses/${course.slug}/learn/${data.resumeLessonId}` : null}
            hasStarted={data.ordered.some((l) => l.positionSec > 0 || l.completed)}
          />
          <ul className="space-y-2 rounded-[20px] border border-line p-5 text-xs leading-relaxed text-ink/62">
            <li>• Stream on any device, one device at a time.</li>
            <li>• Access ends at 11:59 PM IST on the last day. Renewing early adds days on top.</li>
            <li>• Videos carry your name as a watermark and can&apos;t be downloaded.</li>
            <li>
              • <Link href="/courses/terms" className="text-[#a57541] hover:underline">Terms &amp; refund policy</Link>
            </li>
          </ul>
        </aside>
      </div>
    </div>
  );
}
