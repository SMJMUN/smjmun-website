import type { Course, Enrollment, Lesson, Video } from "@prisma/client";
import { db } from "@/lib/db";
import { isPlayableStatus } from "./bunny";
import { enrollmentState, type EnrollmentState } from "./enrollment";

/**
 * The ONLY definition of "may watch" (plan §3). Every route calls it.
 *
 * canWatch = lesson PUBLISHED && video PLAYABLE/READY && course PUBLISHED/ARCHIVED &&
 *            (lesson.isPreview || enrollment active and not expired)
 */

export type WatchDenial =
  | "LESSON_UNAVAILABLE"
  | "VIDEO_NOT_READY"
  | "COURSE_UNAVAILABLE"
  | "SIGN_IN_REQUIRED"
  | "NOT_ENROLLED"
  | "EXPIRED"
  | "REVOKED";

export type WatchDecision =
  | { ok: true; preview: boolean; enrollment: EnrollmentState }
  | { ok: false; reason: WatchDenial; enrollment: EnrollmentState };

export function canWatch(
  input: {
    lesson: Pick<Lesson, "status" | "isPreview">;
    video: Pick<Video, "status"> | null;
    course: Pick<Course, "status">;
    enrollment: Enrollment | null;
    signedIn: boolean;
    /** Course admins may watch any ready video (drafts included) to check it. */
    isAdmin?: boolean;
  },
  now = new Date()
): WatchDecision {
  const enrollment = enrollmentState(input.enrollment, now);
  if (input.isAdmin && input.signedIn) {
    if (!input.video || !isPlayableStatus(input.video.status)) return { ok: false, reason: "VIDEO_NOT_READY", enrollment };
    return { ok: true, preview: false, enrollment };
  }
  if (input.course.status !== "PUBLISHED" && input.course.status !== "ARCHIVED")
    return { ok: false, reason: "COURSE_UNAVAILABLE", enrollment };
  if (input.lesson.status !== "PUBLISHED") return { ok: false, reason: "LESSON_UNAVAILABLE", enrollment };
  if (!input.video || !isPlayableStatus(input.video.status)) return { ok: false, reason: "VIDEO_NOT_READY", enrollment };
  if (enrollment.kind === "active") return { ok: true, preview: false, enrollment };
  // P14: archived courses are only for already-enrolled learners — previews included.
  if (input.lesson.isPreview && input.course.status === "PUBLISHED") return { ok: true, preview: true, enrollment };
  if (!input.signedIn) return { ok: false, reason: "SIGN_IN_REQUIRED", enrollment };
  if (enrollment.kind === "expired") return { ok: false, reason: "EXPIRED", enrollment };
  if (enrollment.kind === "revoked") return { ok: false, reason: "REVOKED", enrollment };
  return { ok: false, reason: "NOT_ENROLLED", enrollment };
}

/** Load everything canWatch() needs for a lesson in one parallel batch. */
export async function loadLessonAccess(lessonId: string, learnerId: string | null, isAdmin = false) {
  const lesson = await db.lesson.findUnique({
    where: { id: lessonId },
    include: { video: true, course: true },
  });
  if (!lesson) return null;
  const enrollment = learnerId
    ? await db.enrollment.findUnique({ where: { learnerId_courseId: { learnerId, courseId: lesson.courseId } } })
    : null;
  const decision = canWatch({ lesson, video: lesson.video, course: lesson.course, enrollment, signedIn: !!learnerId, isAdmin });
  return { lesson, video: lesson.video, course: lesson.course, enrollment, decision };
}

export const DENIAL_MESSAGES: Record<WatchDenial, string> = {
  LESSON_UNAVAILABLE: "This lesson is not available.",
  VIDEO_NOT_READY: "This lesson's video is still being prepared. Please check back soon.",
  COURSE_UNAVAILABLE: "This course is not available.",
  SIGN_IN_REQUIRED: "Please sign in to watch this lesson.",
  NOT_ENROLLED: "Buy a plan to watch this lesson.",
  EXPIRED: "Your access to this course has ended. Renew to keep watching.",
  REVOKED: "Your access to this course was removed. Please contact support.",
};
