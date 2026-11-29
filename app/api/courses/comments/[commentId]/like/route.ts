import { requireLearner } from "@/lib/courses/auth";
import { toggleLike } from "@/lib/courses/community";
import { route } from "@/lib/courses/http";

type Ctx = { params: Promise<{ commentId: string }> };

export const POST = route<Ctx>(async (_request, ctx) => {
  const { commentId } = await ctx.params;
  return toggleLike(await requireLearner(), commentId);
});
