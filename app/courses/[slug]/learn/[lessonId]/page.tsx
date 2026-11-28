import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getLearner } from "@/lib/courses/auth";
import { getCourseForLearner } from "@/lib/courses/catalog";
import { LearnView } from "./LearnView";

type Props = { params: Promise<{ slug: string; lessonId: string }> };

export const metadata: Metadata = { robots: { index: false } };

export default async function LearnPage({ params }: Props) {
  const { slug, lessonId } = await params;
  const learner = await getLearner();
  const data = await getCourseForLearner(slug, learner?.id ?? null);
  if (!data) notFound();
  const lesson = data.ordered.find((l) => l.id === lessonId);
  if (!lesson) notFound();

  const enrolled = data.enrollment.kind === "active";
  const isOpenPreview = lesson.isPreview && data.course.status === "PUBLISHED";
  if (!learner && !isOpenPreview) redirect(`/courses/login?next=${encodeURIComponent(`/courses/${slug}/learn/${lessonId}`)}`);

  const idx = data.ordered.findIndex((l) => l.id === lessonId);
  const canOpen = (l: (typeof data.ordered)[number]) => l.playable && (enrolled || (l.isPreview && data.course.status === "PUBLISHED"));
  const prev = data.ordered.slice(0, idx).reverse().find(canOpen) ?? null;
  const next = data.ordered.slice(idx + 1).find(canOpen) ?? null;

  return (
    <LearnView
      course={{ id: data.course.id, slug: data.course.slug, title: data.course.title }}
      lesson={{ id: lesson.id, title: lesson.title, description: lesson.description, isPreview: lesson.isPreview }}
      sections={data.sections.map((s) => ({
        id: s.id,
        title: s.title,
        lessons: s.lessons.map((l) => ({
          id: l.id,
          title: l.title,
          durationSec: l.durationSec,
          thumbnailUrl: l.thumbnailUrl,
          completed: l.completed,
          open: canOpen(l),
          isPreview: l.isPreview,
        })),
      }))}
      prevHref={prev ? `/courses/${slug}/learn/${prev.id}` : null}
      nextHref={next ? `/courses/${slug}/learn/${next.id}` : null}
      enrolled={enrolled}
      position={{ index: idx + 1, total: data.ordered.length }}
      viewer={learner ? { name: learner.name?.trim() || "SMJMUN learner", avatarUrl: learner.avatarUrl } : null}
    />
  );
}
