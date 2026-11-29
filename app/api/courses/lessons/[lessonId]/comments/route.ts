import { getLearner, requireLearner } from "@/lib/courses/auth";
import { createComment, listComments } from "@/lib/courses/community";
import { parseBody, route } from "@/lib/courses/http";
import { commentSchema } from "@/lib/courses/validations";

type Ctx = { params: Promise<{ lessonId: string }> };

export const GET = route<Ctx>(async (request, ctx) => {
  const { lessonId } = await ctx.params;
  const sort = new URL(request.url).searchParams.get("sort") === "new" ? "new" : "top";
  return listComments(lessonId, await getLearner(), sort);
});

export const POST = route<Ctx>(async (request, ctx) => {
  const { lessonId } = await ctx.params;
  const learner = await requireLearner();
  return createComment(learner, lessonId, await parseBody(request, commentSchema));
});
