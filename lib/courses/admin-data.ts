import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { enrollmentState } from "./enrollment";

function startOfMonthIST() {
  const now = new Date(Date.now() + 5.5 * 3600_000);
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1) - 5.5 * 3600_000);
}

export async function adminCourseList() {
  const now = new Date();
  const [courses, active, revenue, sales, ratings] = await Promise.all([
    db.course.findMany({
      orderBy: [{ updatedAt: "desc" }],
      include: {
        _count: { select: { lessons: true, enrollments: true } },
        lessons: {
          orderBy: { sortOrder: "asc" },
          select: { status: true, video: { select: { status: true, thumbnailUrl: true, durationSec: true } } },
        },
        plans: { where: { isActive: true }, select: { pricePaise: true } },
      },
    }),
    db.enrollment.groupBy({
      by: ["courseId"],
      where: { revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
      _count: { _all: true },
    }),
    db.courseOrder.groupBy({
      by: ["courseId"],
      where: { status: "PAID", paidAt: { gte: startOfMonthIST() } },
      _sum: { amountPaise: true },
    }),
    db.courseOrder.groupBy({
      by: ["courseId"],
      where: { status: "PAID" },
      _count: { _all: true },
      _sum: { amountPaise: true },
      _max: { paidAt: true },
    }),
    db.courseFeedback.groupBy({ by: ["courseId"], _avg: { rating: true }, _count: { _all: true } }),
  ]);
  const salesBy = new Map(sales.map((x) => [x.courseId, x]));
  const ratingBy = new Map(ratings.map((x) => [x.courseId, x]));
  const activeBy = new Map(active.map((a) => [a.courseId, a._count._all]));
  const revBy = new Map(revenue.map((r) => [r.courseId, r._sum.amountPaise ?? 0]));
  return courses.map((c) => {
    const published = c.lessons.filter((l) => l.status === "PUBLISHED");
    return {
      id: c.id,
      slug: c.slug,
      title: c.title,
      subtitle: c.subtitle,
      status: c.status,
      cover: c.coverImageUrl ?? c.lessons.find((l) => l.video?.thumbnailUrl)?.video?.thumbnailUrl ?? null,
      lessons: c._count.lessons,
      publishedLessons: published.length,
      totalSec: published.reduce((s, l) => s + (l.video?.durationSec ?? 0), 0),
      fromPaise: c.plans.length ? Math.min(...c.plans.map((p) => p.pricePaise)) : null,
      setup: {
        basics: !!c.description.trim(),
        lessons: published.length > 0,
        pricing: c.plans.length > 0,
        published: c.status === "PUBLISHED",
      },
      enrollments: c._count.enrollments,
      activeLearners: activeBy.get(c.id) ?? 0,
      revenueThisMonthPaise: revBy.get(c.id) ?? 0,
      sold: salesBy.get(c.id)?._count._all ?? 0,
      revenueAllTimePaise: salesBy.get(c.id)?._sum.amountPaise ?? 0,
      lastSaleAt: salesBy.get(c.id)?._max.paidAt?.toISOString() ?? null,
      rating: ratingBy.get(c.id)?._avg.rating ?? null,
      ratingCount: ratingBy.get(c.id)?._count._all ?? 0,
      updatedAt: c.updatedAt.toISOString(),
    };
  });
}

export async function adminCourseDetail(courseId: string) {
  const course = await db.course.findUnique({
    where: { id: courseId },
    include: {
      modules: { orderBy: { sortOrder: "asc" } },
      lessons: { orderBy: { sortOrder: "asc" }, include: { video: true } },
      plans: { orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], include: { _count: { select: { orders: true } } } },
    },
  });
  if (!course) return null;
  const pending = await db.video.findMany({
    where: { pendingLessonId: { in: course.lessons.map((l) => l.id) }, status: { not: "DELETED" } },
    orderBy: { createdAt: "desc" },
  });
  const pendingBy = new Map<string, (typeof pending)[number]>();
  for (const v of pending) if (!pendingBy.has(v.pendingLessonId!)) pendingBy.set(v.pendingLessonId!, v);

  const video = (v: NonNullable<(typeof course.lessons)[number]["video"]> | undefined | null) =>
    v
      ? {
          id: v.id,
          provider: v.provider,
          status: v.status,
          durationSec: v.durationSec,
          encodeProgress: v.encodeProgress,
          errorMessage: v.errorMessage,
          thumbnailUrl: v.thumbnailUrl,
          updatedAt: v.updatedAt.toISOString(),
        }
      : null;

  return {
    course: {
      id: course.id,
      slug: course.slug,
      title: course.title,
      subtitle: course.subtitle,
      description: course.description,
      coverImageUrl: course.coverImageUrl,
      level: course.level,
      status: course.status,
      bunnyCollectionId: course.bunnyCollectionId,
      publishedAt: course.publishedAt?.toISOString() ?? null,
      slugLocked: !!course.publishedAt,
    },
    modules: course.modules.map((m) => ({ id: m.id, title: m.title, sortOrder: m.sortOrder })),
    lessons: course.lessons.map((l) => ({
      id: l.id,
      moduleId: l.moduleId,
      title: l.title,
      description: l.description,
      sortOrder: l.sortOrder,
      isPreview: l.isPreview,
      status: l.status,
      video: video(l.video),
      pendingVideo: video(pendingBy.get(l.id)),
    })),
    plans: course.plans.map((p) => ({
      id: p.id,
      name: p.name,
      pricePaise: p.pricePaise,
      durationDays: p.durationDays,
      isActive: p.isActive,
      orders: p._count.orders,
    })),
  };
}

export async function adminLearners(courseId: string, q: string | null) {
  const where: Prisma.EnrollmentWhereInput = { courseId };
  if (q) {
    where.learner = {
      OR: [{ email: { contains: q, mode: "insensitive" } }, { name: { contains: q, mode: "insensitive" } }, { id: { endsWith: q.toLowerCase() } }],
    };
  }
  const now = new Date();
  const [enrollments, lessonCount] = await Promise.all([
    db.enrollment.findMany({
      where,
      include: {
        learner: {
          include: {
            sessions: { where: { revokedAt: null, expiresAt: { gt: now } }, select: { id: true, userAgent: true, lastSeenAt: true } },
          },
        },
      },
      orderBy: { updatedAt: "desc" },
      take: 200,
    }),
    db.lesson.count({ where: { courseId, status: "PUBLISHED" } }),
  ]);
  const learnerIds = enrollments.map((e) => e.learnerId);
  const done = learnerIds.length
    ? await db.lessonProgress.groupBy({
        by: ["learnerId"],
        where: { learnerId: { in: learnerIds }, completed: true, lesson: { courseId } },
        _count: { _all: true },
      })
    : [];
  const doneBy = new Map(done.map((d) => [d.learnerId, d._count._all]));
  return {
    lessonCount,
    learners: enrollments.map((e) => ({
      learnerId: e.learnerId,
      email: e.learner.email,
      name: e.learner.name,
      phone: e.learner.phone,
      lockedUntil: e.learner.lockedUntil && e.learner.lockedUntil > now ? e.learner.lockedUntil.toISOString() : null,
      activeSession: e.learner.sessions[0]
        ? { userAgent: e.learner.sessions[0].userAgent, lastSeenAt: e.learner.sessions[0].lastSeenAt.toISOString() }
        : null,
      source: e.source,
      startsAt: e.startsAt.toISOString(),
      expiresAt: e.expiresAt?.toISOString() ?? null,
      revokedAt: e.revokedAt?.toISOString() ?? null,
      revokedReason: e.revokedReason,
      state: enrollmentState(e).kind,
      completed: doneBy.get(e.learnerId) ?? 0,
    })),
  };
}

export async function adminOrders(courseId: string) {
  const orders = await db.courseOrder.findMany({
    where: { courseId },
    include: { learner: { select: { email: true, name: true } } },
    orderBy: { createdAt: "desc" },
    take: 300,
  });
  return orders.map((o) => ({
    id: o.id,
    hdfcOrderId: o.hdfcOrderId,
    email: o.learner.email,
    name: o.learner.name,
    learnerId: o.learnerId,
    planName: o.planNameSnapshot,
    amountPaise: o.amountPaise,
    currency: o.currency,
    durationDays: o.durationDaysSnapshot,
    status: o.status,
    hdfcStatus: o.hdfcStatus,
    paymentId: o.paymentId,
    paidAt: o.paidAt?.toISOString() ?? null,
    flaggedReason: o.flaggedReason,
    createdAt: o.createdAt.toISOString(),
  }));
}
