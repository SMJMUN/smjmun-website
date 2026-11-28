import { requireLearner } from "@/lib/courses/auth";
import { submitFeedback } from "@/lib/courses/community";
import { parseBody, route } from "@/lib/courses/http";
import { feedbackSchema } from "@/lib/courses/validations";

export const POST = route(async (request) => {
  const learner = await requireLearner();
  return submitFeedback(learner, await parseBody(request, feedbackSchema));
});
