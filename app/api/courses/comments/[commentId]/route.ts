import { requireLearner } from "@/lib/courses/auth";
import { deleteComment } from "@/lib/courses/community";
import { route } from "@/lib/courses/http";

type Ctx = { params: Promise<{ commentId: string }> };

export const DELETE = route<Ctx>(async (_request, ctx) => {
  const { commentId } = await ctx.params;
  return deleteComment(await requireLearner(), commentId);
});
