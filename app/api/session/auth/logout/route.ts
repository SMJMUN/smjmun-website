import { destroyCurrentSession } from "@/lib/live-command/auth";
import { route } from "@/lib/live-command/http";

export const POST = route(async () => {
  await destroyCurrentSession();
  return { ok: true };
});
