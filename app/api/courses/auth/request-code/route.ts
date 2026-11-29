import { requestLearnerCode } from "@/lib/courses/auth";
import { parseBody, route } from "@/lib/courses/http";
import { clientIp, limit } from "@/lib/courses/rate-limit";
import { emailSchema } from "@/lib/courses/validations";

export const POST = route(async (request) => {
  limit(`code:${clientIp(request)}`, 20, 15 * 60_000);
  const { email } = await parseBody(request, emailSchema);
  const r = await requestLearnerCode(email);
  return { ok: true, message: `We sent a 6-digit sign-in code to ${email}. It expires in 10 minutes.`, devCode: r.devCode };
});
