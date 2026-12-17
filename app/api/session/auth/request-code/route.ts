import { z } from "zod";
import { requestLoginCode } from "@/lib/live-command/auth";
import { parseBody, route } from "@/lib/live-command/http";

const schema = z.object({ email: z.string().trim().email().max(254) });

export const POST = route(async (request) => {
  const { email } = await parseBody(request, schema);
  const result = await requestLoginCode(email);
  // Always the same message, whether or not the email has access.
  return {
    ok: true,
    message:
      "If this email has access to SMJMUN Live Command, a 6-digit sign-in code has been sent.",
    devCode: result.devCode,
  };
});
