import type { Learner, Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { getLearner, requireLearner } from "./auth";
import { isCourseAdminEmail } from "./admin-emails";
import { forbidden } from "./http";

export { isCourseAdminEmail } from "./admin-emails";

/**
 * Course admins sign in with the normal learner OTP; their email must be in
 * COURSE_ADMIN_EMAILS. Re-checked on every request (A5: removing the email
 * from env removes access on the next request).
 */
export async function requireCourseAdmin(): Promise<Learner> {
  const learner = await requireLearner();
  if (!isCourseAdminEmail(learner.email)) throw forbidden("Course admin access required.");
  return learner;
}

/** For server components: the admin, or null. */
export async function getCourseAdmin(): Promise<Learner | null> {
  const learner = await getLearner();
  return learner && isCourseAdminEmail(learner.email) ? learner : null;
}

export async function audit(
  actorEmail: string,
  action: string,
  entityType: string,
  entityId: string,
  meta?: Prisma.InputJsonValue
) {
  await db.courseAuditLog
    .create({ data: { actorEmail, action, entityType, entityId, meta } })
    .catch((e) => console.error("[courses] audit log failed", e));
}
