import type { Learner } from "@prisma/client";
import { db } from "@/lib/db";
import { loadLessonAccess } from "./access";
import { isCourseAdminEmail } from "./admin-emails";
import { audit } from "./admin";
import { sendFeedbackEmail } from "./emails";
import { CourseError, forbidden, notFound } from "./http";
import { limit } from "./rate-limit";

/**
 * Lesson discussion (YouTube-style comments with likes and one level of
 * replies) and course feedback. Authors are shown by name + photo only;
 * emails are never sent to other learners.
 */

export type CommentAuthor = {
  name: string;
  avatarUrl: string | null;
  instructor: boolean;
  initials: string;
};
export type CommentView = {
  id: string;
  body: string;
  createdAt: string;
  likeCount: number;
  likedByMe: boolean;
  mine: boolean;
  deleted: boolean;
  author: CommentAuthor;
  replies: CommentView[];
};

const MAX_TOP_LEVEL = 100;

function author(
  l: Pick<Learner, "name" | "email" | "avatarUrl">,
): CommentAuthor {
  const instructor = isCourseAdminEmail(l.email);
  const name =
    l.name?.trim() || (instructor ? "SMJMUN Team" : "SMJMUN learner");
  const initials =
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]!.toUpperCase())
      .join("") || "S";
  return { name, avatarUrl: l.avatarUrl, instructor, initials };
}

async function requireLessonAccess(lessonId: string, viewer: Learner | null) {
  const access = await loadLessonAccess(
    lessonId,
    viewer?.id ?? null,
    !!viewer && isCourseAdminEmail(viewer.email),
  );
  if (!access) throw notFound("Lesson");
  if (!access.decision.ok)
    throw new CourseError(
      403,
      "Only learners with access to this lesson can see its discussion.",
      access.decision.reason,
    );
  return access;
}

export async function listComments(
  lessonId: string,
  viewer: Learner | null,
  sort: "top" | "new" = "top",
) {
  await requireLessonAccess(lessonId, viewer);
  const authorSelect = {
    select: { name: true, email: true, avatarUrl: true },
  } as const;
  const rows = await db.lessonComment.findMany({
    where: {
      lessonId,
      parentId: null,
      OR: [{ deletedAt: null }, { replies: { some: { deletedAt: null } } }],
    },
    orderBy:
      sort === "top"
        ? [{ likeCount: "desc" }, { createdAt: "desc" }]
        : [{ createdAt: "desc" }],
    take: MAX_TOP_LEVEL,
    include: {
      learner: authorSelect,
      replies: {
        where: { deletedAt: null },
        orderBy: { createdAt: "asc" },
        include: { learner: authorSelect },
      },
    },
  });
  const ids = rows.flatMap((r) => [r.id, ...r.replies.map((x) => x.id)]);
  const liked =
    viewer && ids.length
      ? new Set(
          (
            await db.lessonCommentLike.findMany({
              where: { learnerId: viewer.id, commentId: { in: ids } },
              select: { commentId: true },
            })
          ).map((l) => l.commentId),
        )
      : new Set<string>();
  const total = await db.lessonComment.count({
    where: { lessonId, deletedAt: null },
  });

  const view = (
    c: (typeof rows)[number] | (typeof rows)[number]["replies"][number],
    replies: CommentView[] = [],
  ): CommentView => ({
    id: c.id,
    body: c.deletedAt ? "" : c.body,
    createdAt: c.createdAt.toISOString(),
    likeCount: c.likeCount,
    likedByMe: liked.has(c.id),
    mine: !!viewer && c.learnerId === viewer.id,
    deleted: !!c.deletedAt,
    author: c.deletedAt
      ? {
          name: "Deleted comment",
          avatarUrl: null,
          instructor: false,
          initials: "–",
        }
      : author(c.learner),
    replies,
  });
  return {
    total,
    canPost: !!viewer,
    canModerate: !!viewer && isCourseAdminEmail(viewer.email),
    comments: rows.map((r) =>
      view(
        r,
        r.replies.map((x) => view(x)),
      ),
    ),
  };
}

export async function createComment(
  viewer: Learner,
  lessonId: string,
  input: { body: string; parentId?: string | null },
) {
  await requireLessonAccess(lessonId, viewer);
  limit(`comment:${viewer.id}`, 10, 5 * 60_000);
  let parentId: string | null = null;
  if (input.parentId) {
    const parent = await db.lessonComment.findUnique({
      where: { id: input.parentId },
    });
    if (!parent || parent.lessonId !== lessonId || parent.deletedAt)
      throw notFound("Comment");
    parentId = parent.parentId ?? parent.id; // replies stay one level deep
  }
  const c = await db.lessonComment.create({
    data: { lessonId, learnerId: viewer.id, parentId, body: input.body },
  });
  return { id: c.id };
}

export async function toggleLike(viewer: Learner, commentId: string) {
  const c = await db.lessonComment.findUnique({ where: { id: commentId } });
  if (!c || c.deletedAt) throw notFound("Comment");
  await requireLessonAccess(c.lessonId, viewer);
  limit(`like:${viewer.id}`, 60, 60_000);
  const key = { commentId_learnerId: { commentId, learnerId: viewer.id } };
  const existing = await db.lessonCommentLike.findUnique({ where: key });
  if (existing) {
    const [, u] = await db.$transaction([
      db.lessonCommentLike.delete({ where: key }),
      db.lessonComment.update({
        where: { id: commentId },
        data: { likeCount: { decrement: 1 } },
      }),
    ]);
    return { liked: false, likeCount: Math.max(0, u.likeCount) };
  }
  const [, u] = await db.$transaction([
    db.lessonCommentLike.create({ data: { commentId, learnerId: viewer.id } }),
    db.lessonComment.update({
      where: { id: commentId },
      data: { likeCount: { increment: 1 } },
    }),
  ]);
  return { liked: true, likeCount: u.likeCount };
}

export async function deleteComment(viewer: Learner, commentId: string) {
  const c = await db.lessonComment.findUnique({ where: { id: commentId } });
  if (!c || c.deletedAt) throw notFound("Comment");
  const admin = isCourseAdminEmail(viewer.email);
  if (c.learnerId !== viewer.id && !admin)
    throw forbidden("You can only delete your own comments.");
  await db.lessonComment.update({
    where: { id: commentId },
    data: { deletedAt: new Date(), deletedBy: viewer.email, body: "" },
  });
  if (admin && c.learnerId !== viewer.id)
    await audit(viewer.email, "COMMENT_DELETE", "LessonComment", commentId, {
      lessonId: c.lessonId,
    });
  return { ok: true };
}

// ─── Feedback ──────────────────────────────────────────────────────

/** Who gets feedback emails: COURSE_FEEDBACK_EMAILS (founder/owner), else the course admins. */
export function feedbackRecipients(): string[] {
  const raw =
    process.env.COURSE_FEEDBACK_EMAILS || process.env.COURSE_ADMIN_EMAILS || "";
  return [
    ...new Set(
      raw
        .split(/[,;\s]+/)
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean),
    ),
  ];
}

export async function submitFeedback(
  learner: Learner,
  input: {
    courseId: string;
    lessonId?: string | null;
    rating: number;
    message: string;
  },
) {
  limit(`feedback:${learner.id}`, 5, 60 * 60_000);
  const course = await db.course.findUnique({
    where: { id: input.courseId },
    select: { id: true, title: true, slug: true },
  });
  if (!course) throw notFound("Course");
  const lesson = input.lessonId
    ? await db.lesson.findFirst({
        where: { id: input.lessonId, courseId: course.id },
        select: { id: true, title: true, isPreview: true },
      })
    : null;
  if (input.lessonId && !lesson) throw notFound("Lesson");
  const enrolled = await db.enrollment.findUnique({
    where: {
      learnerId_courseId: { learnerId: learner.id, courseId: course.id },
    },
  });
  if (!enrolled && !lesson?.isPreview && !isCourseAdminEmail(learner.email)) {
    throw forbidden("Feedback is open to learners of this course.");
  }

  const fb = await db.courseFeedback.create({
    data: {
      courseId: course.id,
      lessonId: lesson?.id ?? null,
      learnerId: learner.id,
      rating: input.rating,
      message: input.message,
    },
  });
  const to = feedbackRecipients();
  // Awaited: on serverless, work left running after the response may be dropped.
  if (to.length) {
    try {
      const ok = await sendFeedbackEmail({
        to,
        learnerName: learner.name,
        learnerEmail: learner.email,
        courseTitle: course.title,
        courseId: course.id,
        lessonTitle: lesson?.title ?? null,
        rating: input.rating,
        message: input.message,
      });
      if (ok)
        await db.courseFeedback.update({
          where: { id: fb.id },
          data: { emailedAt: new Date() },
        });
    } catch (e) {
      console.error("[courses] feedback email failed", e);
    }
  }
  return { ok: true, id: fb.id };
}

export async function adminFeedback(courseId: string | null) {
  const where = courseId ? { courseId } : {};
  const [rows, agg, dist] = await Promise.all([
    db.courseFeedback.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 300,
      include: {
        learner: { select: { email: true, name: true, avatarUrl: true } },
        lesson: { select: { title: true } },
        course: { select: { title: true } },
      },
    }),
    db.courseFeedback.aggregate({
      where,
      _avg: { rating: true },
      _count: { _all: true },
    }),
    db.courseFeedback.groupBy({
      by: ["rating"],
      where,
      _count: { _all: true },
    }),
  ]);
  return {
    count: agg._count._all,
    average: agg._avg.rating,
    distribution: [5, 4, 3, 2, 1].map((r) => ({
      rating: r,
      count: dist.find((d) => d.rating === r)?._count._all ?? 0,
    })),
    items: rows.map((f) => ({
      id: f.id,
      rating: f.rating,
      message: f.message,
      createdAt: f.createdAt.toISOString(),
      emailed: !!f.emailedAt,
      email: f.learner.email,
      name: f.learner.name,
      avatarUrl: f.learner.avatarUrl,
      lessonTitle: f.lesson?.title ?? null,
      courseTitle: f.course.title,
    })),
  };
}
