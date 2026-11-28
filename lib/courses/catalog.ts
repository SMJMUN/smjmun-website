import type { Enrollment } from "@prisma/client";
import { db } from "@/lib/db";
import { isPlayableStatus } from "./bunny";
import { enrollmentState, type EnrollmentState } from "./enrollment";

/** Read models for the student pages (server components). */

/** The course's own cover, else the first lesson's video thumbnail. */
function coverOrThumbnail(cover: string | null, lessons: { video: { thumbnailUrl: string | null } | null }[]) {
  return cover ?? lessons.find((l) => l.video?.thumbnailUrl)?.video?.thumbnailUrl ?? null;
}

export interface CatalogCard {
  id: string;
  slug: string;
  title: string;
  subtitle: string | null;
  coverImageUrl: string | null;
  level: string | null;
  lessonCount: number;
  totalSec: number;
  fromPaise: number | null;
  currency: string;
  enrollment: EnrollmentState;
}

export async function listCatalog(learnerId: string | null): Promise<CatalogCard[]> {
  const [courses, enrollments] = await Promise.all([
    db.course.findMany({
      where: { status: "PUBLISHED" },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
      include: {
        lessons: {
          where: { status: "PUBLISHED" },
          orderBy: { sortOrder: "asc" },
          select: { video: { select: { durationSec: true, thumbnailUrl: true } } },
        },
        plans: { where: { isActive: true }, select: { pricePaise: true, currency: true } },
      },
    }),
    learnerId ? db.enrollment.findMany({ where: { learnerId } }) : Promise.resolve([] as Enrollment[]),
  ]);
  const byCourse = new Map(enrollments.map((e) => [e.courseId, e]));
  return courses.map((c) => {
    const prices = c.plans.map((p) => p.pricePaise);
    return {
      id: c.id,
      slug: c.slug,
      title: c.title,
      subtitle: c.subtitle,
      coverImageUrl: coverOrThumbnail(c.coverImageUrl, c.lessons),
      level: c.level,
      lessonCount: c.lessons.length,
      totalSec: c.lessons.reduce((s, l) => s + (l.video?.durationSec ?? 0), 0),
      fromPaise: prices.length ? Math.min(...prices) : null,
      currency: c.plans[0]?.currency ?? "INR",
      enrollment: enrollmentState(byCourse.get(c.id)),
    };
  });
}

export interface CurriculumLesson {
  id: string;
  title: string;
  description: string | null;
  isPreview: boolean;
  durationSec: number | null;
  thumbnailUrl: string | null;
  playable: boolean;
  completed: boolean;
  positionSec: number;
}
export interface CurriculumSection {
  id: string | null;
  title: string;
  lessons: CurriculumLesson[];
}

/** Course + published curriculum + plans + this learner's state. */
export async function getCourseForLearner(slug: string, learnerId: string | null) {
  const course = await db.course.findUnique({
    where: { slug },
    include: {
      modules: { orderBy: { sortOrder: "asc" } },
      lessons: {
        where: { status: "PUBLISHED" },
        orderBy: { sortOrder: "asc" },
        include: { video: { select: { durationSec: true, status: true, thumbnailUrl: true } } },
      },
      plans: { where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { pricePaise: "asc" }] },
    },
  });
  if (!course || course.status === "DRAFT") return null;

  const [enrollment, progress] = learnerId
    ? await Promise.all([
        db.enrollment.findUnique({ where: { learnerId_courseId: { learnerId, courseId: course.id } } }),
        db.lessonProgress.findMany({ where: { learnerId, lesson: { courseId: course.id } } }),
      ])
    : [null, []];

  const state = enrollmentState(enrollment);
  // P14: archived courses are visible only to learners who have (or had) access.
  if (course.status === "ARCHIVED" && state.kind === "none") return null;

  const prog = new Map(progress.map((p) => [p.lessonId, p]));
  const toLesson = (l: (typeof course.lessons)[number]): CurriculumLesson => ({
    id: l.id,
    title: l.title,
    description: l.description,
    isPreview: l.isPreview,
    durationSec: l.video?.durationSec ?? null,
    thumbnailUrl: l.video?.thumbnailUrl ?? null,
    playable: !!l.video && isPlayableStatus(l.video.status),
    completed: prog.get(l.id)?.completed ?? false,
    positionSec: prog.get(l.id)?.positionSec ?? 0,
  });

  const sections: CurriculumSection[] = [];
  const loose = course.lessons.filter((l) => !l.moduleId || !course.modules.some((m) => m.id === l.moduleId));
  if (loose.length) sections.push({ id: null, title: course.modules.length ? "Introduction" : "Lessons", lessons: loose.map(toLesson) });
  for (const m of course.modules) {
    const lessons = course.lessons.filter((l) => l.moduleId === m.id).map(toLesson);
    if (lessons.length) sections.push({ id: m.id, title: m.title, lessons });
  }
  const ordered = sections.flatMap((s) => s.lessons);
  const completedCount = ordered.filter((l) => l.completed).length;
  const resumeLesson =
    ordered.find((l) => !l.completed && l.positionSec > 0) ?? ordered.find((l) => !l.completed) ?? ordered[0] ?? null;

  return {
    course: {
      id: course.id,
      slug: course.slug,
      title: course.title,
      subtitle: course.subtitle,
      description: course.description,
      coverImageUrl: coverOrThumbnail(course.coverImageUrl, course.lessons),
      level: course.level,
      status: course.status,
    },
    plans: course.status === "PUBLISHED"
      ? course.plans.map((p) => ({ id: p.id, name: p.name, pricePaise: p.pricePaise, currency: p.currency, durationDays: p.durationDays }))
      : [],
    sections,
    ordered,
    totalSec: ordered.reduce((s, l) => s + (l.durationSec ?? 0), 0),
    completedCount,
    resumeLessonId: resumeLesson?.id ?? null,
    enrollment: state,
  };
}

export async function myCourses(learnerId: string) {
  const enrollments = await db.enrollment.findMany({
    where: { learnerId },
    include: {
      course: {
        include: {
          lessons: {
            where: { status: "PUBLISHED" },
            orderBy: { sortOrder: "asc" },
            select: { id: true, video: { select: { thumbnailUrl: true } } },
          },
        },
      },
    },
    orderBy: { updatedAt: "desc" },
  });
  const lessonIds = enrollments.flatMap((e) => e.course.lessons.map((l) => l.id));
  const done = lessonIds.length
    ? await db.lessonProgress.findMany({ where: { learnerId, lessonId: { in: lessonIds }, completed: true }, select: { lessonId: true } })
    : [];
  const doneSet = new Set(done.map((d) => d.lessonId));
  return enrollments.map((e) => ({
    courseId: e.courseId,
    slug: e.course.slug,
    title: e.course.title,
    subtitle: e.course.subtitle,
    coverImageUrl: coverOrThumbnail(e.course.coverImageUrl, e.course.lessons),
    courseStatus: e.course.status,
    total: e.course.lessons.length,
    completed: e.course.lessons.filter((l) => doneSet.has(l.id)).length,
    state: enrollmentState(e),
  }));
}
