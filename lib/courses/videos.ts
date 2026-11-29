import type { Video, VideoStatus } from "@prisma/client";
import { db } from "@/lib/db";
import { createCollection, isForwardTransition, isPlayableStatus, mapWebhookStatus, verifyWebhook } from "./bunny";
import { badRequest, conflict, notFound } from "./http";
import { currentProvider, providerFor, type RemoteVideoState, type UploadTicket } from "./provider";
import { audit } from "./admin";
import { assertImage } from "./images";

const IN_PROGRESS: VideoStatus[] = ["AWAITING_UPLOAD", "UPLOADING", "PROCESSING"];

/** Plan §6.2: create the provider video and return TUS credentials. */
export async function startUpload(adminEmail: string, lessonId: string, replace: boolean): Promise<{ video: Video; ticket: UploadTicket }> {
  const lesson = await db.lesson.findUnique({ where: { id: lessonId }, include: { course: true, video: true } });
  if (!lesson) throw notFound("Lesson");

  // U11: one upload at a time per lesson unless the admin chooses "replace".
  const inProgress = await db.video.findMany({
    where: {
      status: { in: IN_PROGRESS },
      OR: [{ pendingLessonId: lessonId }, ...(lesson.videoId ? [{ id: lesson.videoId }] : [])],
    },
  });
  if (inProgress.length && !replace) {
    throw conflict("A video is already uploading or processing for this lesson. Choose “Replace” to discard it and upload again.");
  }
  for (const v of inProgress) await discardVideo(v, adminEmail, "superseded by a new upload");

  const provider = currentProvider();
  const collectionId = provider.name === "bunny" ? await ensureCollection(lesson.course) : null;
  const ticket = await provider.createUpload({
    title: `${lesson.course.title} · ${lesson.title}`,
    collectionId,
  });

  // Attach directly unless the lesson already has a playable video (then swap on ready).
  const current = lesson.videoId ? await db.video.findUnique({ where: { id: lesson.videoId } }) : null;
  const attachNow = !current || !isPlayableStatus(current.status);

  const video = await db.$transaction(async (tx) => {
    const v = await tx.video.create({
      data: {
        provider: ticket.provider,
        providerVideoId: ticket.providerVideoId,
        providerLibraryId: ticket.libraryId,
        title: `${lesson.course.title} · ${lesson.title}`.slice(0, 200),
        uploadedByEmail: adminEmail,
        pendingLessonId: attachNow ? null : lessonId,
      },
    });
    if (attachNow) {
      if (current) await tx.video.update({ where: { id: current.id }, data: { detachedAt: new Date() } });
      await tx.lesson.update({ where: { id: lessonId }, data: { videoId: v.id } });
    }
    return v;
  });
  await audit(adminEmail, current ? "VIDEO_REPLACE_START" : "VIDEO_UPLOAD_START", "Lesson", lessonId, { videoId: video.id });
  return { video, ticket };
}

/**
 * One Bunny collection (dashboard folder) per course, created on first
 * upload. Best effort: an upload never fails because of it.
 */
async function ensureCollection(course: { id: string; title: string; bunnyCollectionId: string | null }) {
  if (course.bunnyCollectionId) return course.bunnyCollectionId;
  try {
    const c = await createCollection(`SMJMUN · ${course.title}`);
    await db.course.update({ where: { id: course.id }, data: { bunnyCollectionId: c.guid } });
    return c.guid;
  } catch (e) {
    console.error("[courses] could not create Bunny collection", e);
    return null;
  }
}

/** Upload progress reported by the admin's browser. */
export async function reportClientStatus(videoId: string, status: "UPLOADING" | "PROCESSING") {
  const video = await db.video.findUnique({ where: { id: videoId } });
  if (!video) throw notFound("Video");
  if (video.provider === "mock" && status === "PROCESSING") {
    return applyRemoteState(video, await providerFor("mock").getState(video.providerVideoId));
  }
  if (!isForwardTransition(video.status, status)) return video;
  return db.video.update({ where: { id: videoId }, data: { status } });
}

/**
 * Apply a provider state. Status never moves backwards (U4); a playable
 * replacement is swapped onto its lesson (§6.2.4).
 */
export async function applyRemoteState(video: Video, state: Partial<RemoteVideoState> & { status: VideoStatus }, eventAt?: Date) {
  const forward = isForwardTransition(video.status, state.status) || video.status === state.status;
  if (!forward) return video;
  const updated = await db.video.update({
    where: { id: video.id },
    data: {
      status: state.status,
      ...(state.durationSec != null ? { durationSec: state.durationSec } : {}),
      ...(state.encodeProgress != null ? { encodeProgress: state.encodeProgress } : {}),
      ...(state.availableResolutions != null ? { availableResolutions: state.availableResolutions } : {}),
      ...(state.thumbnailUrl != null ? { thumbnailUrl: state.thumbnailUrl } : {}),
      errorMessage: state.status === "FAILED" ? state.errorMessage ?? "Encoding failed." : null,
      ...(eventAt ? { lastEventAt: eventAt } : {}),
    },
  });
  if (isPlayableStatus(updated.status) && updated.pendingLessonId) await swapOntoLesson(updated);
  return updated;
}

async function swapOntoLesson(video: Video) {
  const lessonId = video.pendingLessonId!;
  await db.$transaction(async (tx) => {
    const lesson = await tx.lesson.findUnique({ where: { id: lessonId } });
    if (!lesson) {
      await tx.video.update({ where: { id: video.id }, data: { pendingLessonId: null, detachedAt: new Date() } });
      return;
    }
    if (lesson.videoId && lesson.videoId !== video.id) {
      await tx.lesson.update({ where: { id: lessonId }, data: { videoId: null } });
      await tx.video.update({ where: { id: lesson.videoId }, data: { detachedAt: new Date() } });
    }
    await tx.lesson.update({ where: { id: lessonId }, data: { videoId: video.id } });
    await tx.video.update({ where: { id: video.id }, data: { pendingLessonId: null, detachedAt: null } });
  });
}

/** U2: manual/cron sync from the provider API. */
export async function syncVideo(videoId: string) {
  const video = await db.video.findUnique({ where: { id: videoId } });
  if (!video) throw notFound("Video");
  if (video.status === "DELETED") return video;
  const state = await providerFor(video.provider).getState(video.providerVideoId);
  // The API can report "Created" for an upload still in flight; don't regress.
  if (state.status === "AWAITING_UPLOAD") return video;
  return applyRemoteState(video, state);
}

async function discardVideo(video: Video, actor: string, reason: string) {
  try {
    await providerFor(video.provider).remove(video.providerVideoId);
  } catch (e) {
    console.error("[courses] provider delete failed", video.id, e);
  }
  await db.$transaction([
    db.lesson.updateMany({ where: { videoId: video.id }, data: { videoId: null } }),
    db.video.update({ where: { id: video.id }, data: { status: "DELETED", pendingLessonId: null, detachedAt: video.detachedAt ?? new Date() } }),
  ]);
  await audit(actor, "VIDEO_DELETE", "Video", video.id, { reason });
}

export const THUMBNAIL_MAX_BYTES = 4 * 1024 * 1024; // under Vercel's 4.5 MB body limit

/** Admin: replace a video's thumbnail with a custom image. */
export async function setCustomThumbnail(adminEmail: string, videoId: string, image: ArrayBuffer, contentType: string) {
  const video = await db.video.findUnique({ where: { id: videoId } });
  if (!video || video.status === "DELETED") throw notFound("Video");
  if (!isPlayableStatus(video.status)) throw badRequest("Wait until the video has finished processing, then set its thumbnail.");
  assertImage(image, contentType, THUMBNAIL_MAX_BYTES, "1280×720");

  const url = await providerFor(video.provider).setThumbnail(video.providerVideoId, image, contentType);
  const updated = await db.video.update({ where: { id: videoId }, data: url ? { thumbnailUrl: url } : {} });
  await audit(adminEmail, "VIDEO_THUMBNAIL_SET", "Video", videoId, { bytes: image.byteLength, contentType });
  return updated;
}

/** Admin delete. A published lesson can't lose its only video (U9). */
export async function deleteVideoAsAdmin(adminEmail: string, videoId: string) {
  const video = await db.video.findUnique({ where: { id: videoId }, include: { lesson: true } });
  if (!video) throw notFound("Video");
  if (video.lesson?.status === "PUBLISHED") {
    throw badRequest("Unpublish the lesson before deleting its video, or upload a replacement instead.");
  }
  await discardVideo(video, adminEmail, "admin delete");
}

/** Cron: delete detached videos after the 7-day grace and stale uploads after 48 h. */
export async function cleanupVideos() {
  const now = Date.now();
  const [detached, stale] = await Promise.all([
    db.video.findMany({
      where: { detachedAt: { lt: new Date(now - 7 * 86400_000) }, status: { not: "DELETED" }, lesson: null, pendingLessonId: null },
      take: 50,
    }),
    db.video.findMany({
      where: { status: { in: ["AWAITING_UPLOAD", "UPLOADING"] }, createdAt: { lt: new Date(now - 48 * 3600_000) } },
      take: 50,
    }),
  ]);
  for (const v of [...detached, ...stale]) await discardVideo(v, "system", v.detachedAt ? "grace period ended" : "upload abandoned");
  return { deleted: detached.length + stale.length };
}

/** Cron: pull status for videos stuck in PROCESSING/PLAYABLE (missed webhooks). */
export async function syncStuckVideos() {
  const stuck = await db.video.findMany({
    where: { status: { in: ["PROCESSING", "PLAYABLE"] }, updatedAt: { lt: new Date(Date.now() - 10 * 60_000) } },
    take: 50,
  });
  let synced = 0;
  for (const v of stuck) {
    try {
      await syncVideo(v.id);
      synced++;
    } catch (e) {
      console.error("[courses] sync failed", v.id, e);
    }
  }
  return { synced };
}

// ─── Webhook (plan §6.3) ───────────────────────────────────────────

export interface BunnyWebhookBody {
  VideoLibraryId: number | string;
  VideoGuid: string;
  Status: number;
  EventId?: string;
  Timestamp?: string | number;
  IsLiveStreamWebhook?: boolean;
  Reason?: string;
}

export async function handleBunnyWebhook(raw: string, signature: string | null): Promise<{ status: number; body: Record<string, unknown> }> {
  const key = process.env.BUNNY_STREAM_READONLY_KEY;
  const libraryId = process.env.BUNNY_STREAM_LIBRARY_ID;
  if (!key || !libraryId) return { status: 503, body: { error: "webhook not configured" } };
  if (!verifyWebhook(raw, signature, key)) return { status: 401, body: { error: "invalid signature" } }; // U6

  let body: BunnyWebhookBody;
  try {
    body = JSON.parse(raw);
  } catch {
    return { status: 400, body: { error: "invalid json" } };
  }
  if (body.IsLiveStreamWebhook) return { status: 200, body: { ignored: "live" } };
  if (String(body.VideoLibraryId) !== libraryId) return { status: 200, body: { ignored: "other library" } }; // U5

  const eventId = body.EventId || `${body.VideoGuid}:${body.Status}:${body.Timestamp ?? ""}`;
  try {
    await db.bunnyWebhookEvent.create({ data: { eventId, videoGuid: body.VideoGuid, status: body.Status } });
  } catch {
    return { status: 200, body: { duplicate: true } }; // U4
  }

  const video = await db.video.findUnique({ where: { providerVideoId: body.VideoGuid } });
  if (!video) return { status: 200, body: { ignored: "unknown video" } };

  const eventAt = parseTimestamp(body.Timestamp);
  if (eventAt && video.lastEventAt && eventAt < video.lastEventAt) return { status: 200, body: { ignored: "stale" } };

  const mapped = mapWebhookStatus(body.Status);
  if (!mapped) return { status: 200, body: { ignored: "status" } };

  if (mapped === "READY") {
    // Fetch length/resolutions; fall back to just the status if the API call fails.
    try {
      const state = await providerFor(video.provider).getState(video.providerVideoId);
      await applyRemoteState(video, { ...state, status: "READY" }, eventAt ?? undefined);
    } catch {
      await applyRemoteState(video, { status: "READY", encodeProgress: 100 }, eventAt ?? undefined);
    }
  } else if (mapped === "FAILED") {
    let message = body.Reason || null;
    try {
      message = (await providerFor(video.provider).getState(video.providerVideoId)).errorMessage ?? message;
    } catch {
      /* keep Reason */
    }
    await applyRemoteState(video, { status: "FAILED", errorMessage: message }, eventAt ?? undefined);
  } else {
    await applyRemoteState(video, { status: mapped }, eventAt ?? undefined);
  }
  return { status: 200, body: { ok: true } };
}

function parseTimestamp(t: string | number | undefined): Date | null {
  if (t === undefined || t === null || t === "") return null;
  const d = typeof t === "number" ? new Date(t > 1e12 ? t : t * 1000) : new Date(t);
  return Number.isNaN(d.getTime()) ? null : d;
}
