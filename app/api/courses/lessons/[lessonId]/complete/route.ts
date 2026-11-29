import { loadLessonAccess } from "@/lib/courses/access";
import { requireLearner } from "@/lib/courses/auth";
import { isCourseAdminEmail } from "@/lib/courses/admin-emails";
import { CourseError, notFound, parseBody, route } from "@/lib/courses/http";
import { markComplete } from "@/lib/courses/progress";
import { completeSchema } from "@/lib/courses/validations";

type Ctx = { params: Promise<{ lessonId: string }> };

export const POST = route<Ctx>(async (request, ctx) => {
  const { lessonId } = await ctx.params;
  const learner = await requireLearner();
  const isAdmin = isCourseAdminEmail(learner.email);
  const access = await loadLessonAccess(lessonId, learner.id, isAdmin);
  if (!access) throw notFound("Lesson");
  if (!access.decision.ok) throw new CourseError(403, "You don't have access to this lesson.", access.decision.reason);
  const { positionSec } = await parseBody(request, completeSchema);
  const p = await markComplete(learner.id, lessonId, access.video?.durationSec ?? null, positionSec, isAdmin);
  return { ok: true, completed: p.completed };
});
