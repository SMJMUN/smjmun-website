import { z } from "zod";
import { db } from "@/lib/db";
import { requireAccess, requireAdmin } from "@/lib/live-command/access";
import { listConferenceSources, openWorkspace } from "@/lib/live-command/conferences";
import { parseBody, route } from "@/lib/live-command/http";

/** Conferences available to the signed-in user. */
export const GET = route(async () => {
  const access = await requireAccess();
  if (access.isAdmin) {
    return { isAdmin: true, ...(await listConferenceSources()) };
  }
  const workspaces = await db.lcConference.findMany({
    where: { id: { in: [...access.organizerOf] } },
    orderBy: { date: "desc" },
  });
  return { isAdmin: false, workspaces };
});

const openSchema = z.object({ sanityConferenceId: z.string().trim().min(1).max(200) });

/** Platform admin: open the operational workspace for an existing conference. */
export const POST = route(async (request) => {
  const access = await requireAdmin();
  const { sanityConferenceId } = await parseBody(request, openSchema);
  const conference = await openWorkspace(sanityConferenceId, access.user.email);
  return { conference };
});
