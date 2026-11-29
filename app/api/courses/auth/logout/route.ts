import { logoutCurrentSession } from "@/lib/courses/auth";
import { route } from "@/lib/courses/http";

/** S6: revokes only the current session. */
export const POST = route(async () => {
  await logoutCurrentSession();
  return { ok: true };
});
