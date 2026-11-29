import { db } from "@/lib/db";
import { requireLearner, resolveSession } from "@/lib/courses/auth";
import { isCourseAdminEmail } from "@/lib/courses/admin";
import { enrollmentState } from "@/lib/courses/enrollment";
import { parseBody, route } from "@/lib/courses/http";
import { profileSchema } from "@/lib/courses/validations";

export const GET = route(async () => {
  const s = await resolveSession();
  if (s.state !== "ok") {
    return { learner: null, kicked: s.state === "revoked" ? s.reason : null };
  }
  const enrollments = await db.enrollment.findMany({
    where: { learnerId: s.learner.id },
    include: { course: { select: { slug: true, title: true } } },
  });
  return {
    learner: { id: s.learner.id, email: s.learner.email, name: s.learner.name, phone: s.learner.phone },
    isAdmin: isCourseAdminEmail(s.learner.email),
    enrollments: enrollments.map((e) => ({ courseSlug: e.course.slug, courseTitle: e.course.title, ...enrollmentState(e) })),
  };
});

/** Name + phone (needed by the payment gateway). */
export const PATCH = route(async (request) => {
  const learner = await requireLearner();
  const { name, phone } = await parseBody(request, profileSchema);
  const updated = await db.learner.update({
    where: { id: learner.id },
    data: { name, phone: phone.replace(/^\+91/, "") },
  });
  return { ok: true, learner: { name: updated.name, phone: updated.phone } };
});
