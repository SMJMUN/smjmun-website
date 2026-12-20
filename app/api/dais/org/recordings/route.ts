import { after } from "next/server";
import { db } from "@/lib/db";
import { badRequest, forbidden, notFound, route } from "@/lib/live-command/http";
import { driveEnabled } from "@/lib/dais/drive";
import { RETRYABLE, finalizeRecording, sweepNowAndThen } from "@/lib/dais/drive-save";
import { normCode, requireOrganizer } from "@/lib/dais/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Recordings are for the Secretariat General: admins see all, organizers their own conferences'. */
async function roomScope() {
  const a = await requireOrganizer();
  if (a.isAdmin) return {};
  if (!a.organizerOf.size) throw forbidden("Only the Secretariat General can see recordings.");
  return { conferenceId: { in: [...a.organizerOf] } };
}

/** Newest first. ?code=<room> limits the list to one committee. */
export const GET = route(async (request) => {
  const scope = await roomScope();
  const code = normCode(new URL(request.url).searchParams.get("code") ?? "");
  after(sweepNowAndThen);
  const rows = await db.daisRecording.findMany({
    where: { room: { ...scope, ...(code ? { code } : {}) } },
    orderBy: { startedAt: "desc" }, take: 200,
    select: { id: true, day: true, status: true, startedAt: true, driveUrl: true, error: true, room: { select: { code: true, title: true, conferenceId: true } } },
  });
  const failed = rows.filter((r) => r.status === "failed").map((r) => r.id);
  const confIds = [...new Set(rows.flatMap((r) => r.room.conferenceId ?? []))];
  const [retryable, confs] = await Promise.all([
    failed.length ? db.daisRecording.findMany({ where: { id: { in: failed }, ...RETRYABLE }, select: { id: true } }) : [],
    confIds.length ? db.lcConference.findMany({ where: { id: { in: confIds } }, select: { id: true, title: true } }) : [],
  ]);
  const canRetry = new Set(retryable.map((r) => r.id));
  const conf = new Map(confs.map((c) => [c.id, c.title]));
  return {
    enabled: driveEnabled(),
    recordings: rows.map(({ room, ...r }) => ({ ...r, startedAt: r.startedAt.getTime(), code: room.code, committee: room.title || room.code, conference: room.conferenceId ? conf.get(room.conferenceId) ?? null : null, canRetry: canRetry.has(r.id) })),
  };
});

/** { id } → try again to save a failed recording to Drive. */
export const POST = route(async (request) => {
  const scope = await roomScope();
  if (!driveEnabled()) throw badRequest("Google Drive is not connected yet.");
  const { id } = (await request.json().catch(() => ({}))) as { id?: unknown };
  const rec = await db.daisRecording.findFirst({ where: { id: String(id ?? ""), room: scope, ...RETRYABLE }, select: { id: true } });
  if (!rec) throw notFound("A failed recording to retry");
  return finalizeRecording(rec.id);
});
