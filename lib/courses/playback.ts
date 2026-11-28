import { db } from "@/lib/db";
import { DENIAL_MESSAGES, loadLessonAccess } from "./access";
import { isCourseAdminEmail } from "./admin-emails";
import type { SessionState } from "./auth";
import { CourseError, notFound } from "./http";
import { providerFor } from "./provider";
import { learnerCode, maskEmail } from "./format";
import { PLAYBACK_SPEEDS } from "./player-rules";
import { recordPosition } from "./progress";

export interface PlaybackGrant {
  lessonId: string;
  provider: "bunny" | "mock";
  embedUrl: string;
  /** Set → our own <video> + hls.js player (quality menu); null → embed iframe. */
  hlsUrl: string | null;
  /** Unix ms when the signed URL stops working. */
  expiresAt: number;
  resumeAt: number;
  durationSec: number | null;
  preview: boolean;
  watermark: { lines: string[] };
  accessUntil: string | null;
  /** "watched": may not seek past maxSec (no skipping ahead). "free": admins. */
  seek: { mode: "watched" | "free"; maxSec: number };
  speeds: number[];
}

const MIN_TTL = 20 * 60;
const MAX_TTL = 3 * 3600;

/** §6.5: expires = now + clamp(duration − resumeAt + 15 min, 20 min, 3 h). */
export function tokenTtlSec(durationSec: number | null, resumeAt: number) {
  const want = (durationSec ?? MAX_TTL) - resumeAt + 15 * 60;
  return Math.min(MAX_TTL, Math.max(MIN_TTL, want));
}

export async function issuePlayback(
  lessonId: string,
  session: SessionState,
  opts: { startSec?: number; autoplay?: boolean } = {}
): Promise<PlaybackGrant> {
  const learner = session.state === "ok" ? session.learner : null;
  const access = await loadLessonAccess(lessonId, learner?.id ?? null, !!learner && isCourseAdminEmail(learner.email));
  if (!access) throw notFound("Lesson");

  const { decision, video, lesson } = access;
  if (!decision.ok) {
    // Distinguish a kicked session from a never-signed-in visitor.
    if (decision.reason === "SIGN_IN_REQUIRED" && session.state === "revoked" && session.reason === "SIGNED_IN_ELSEWHERE") {
      throw new CourseError(401, "Your account was signed in on another device.", "SIGNED_IN_ELSEWHERE");
    }
    const status = decision.reason === "SIGN_IN_REQUIRED" ? 401 : decision.reason === "VIDEO_NOT_READY" ? 409 : 403;
    throw new CourseError(status, DENIAL_MESSAGES[decision.reason], decision.reason);
  }

  const isAdmin = !!learner && isCourseAdminEmail(learner.email);
  let resumeAt = 0;
  let startSec = opts.startSec !== undefined ? Math.max(0, Math.floor(opts.startSec)) : 0;
  let maxSec = 0;
  if (learner) {
    const p = await db.lessonProgress.findUnique({
      where: { learnerId_lessonId: { learnerId: learner.id, lessonId } },
    });
    // Restart a finished lesson from the beginning.
    if (p && !(video!.durationSec && p.positionSec >= video!.durationSec - 5)) resumeAt = p.positionSec;
    if (opts.startSec === undefined) startSec = resumeAt;
    // Saving the start position applies the no-skip rule to a requested start
    // and marks the moment playback (re)started.
    const saved = await recordPosition({
      learnerId: learner.id,
      lessonId,
      reportedSec: startSec,
      durationSec: video!.durationSec,
      freeSeek: isAdmin,
    });
    startSec = saved.positionSec;
    maxSec = saved.completed && video!.durationSec ? Math.max(saved.maxPositionSec, video!.durationSec) : saved.maxPositionSec;
  }

  const ttl = tokenTtlSec(video!.durationSec, startSec);
  const expiresUnix = Math.floor(Date.now() / 1000) + ttl;
  const provider = providerFor(video!.provider);
  const embedUrl = provider.embed(video!.providerVideoId, expiresUnix, { startSec, autoplay: opts.autoplay });

  const watermark =
    decision.preview && !learner
      ? { lines: ["Preview", "smjmun.com"] }
      : {
          lines: [learner!.name?.trim() || "SMJMUN learner", maskEmail(learner!.email), `ID ${learnerCode(learner!.id)}`],
        };

  return {
    lessonId: lesson.id,
    provider: provider.name,
    embedUrl,
    hlsUrl: provider.hls(video!.providerVideoId, expiresUnix),
    expiresAt: expiresUnix * 1000,
    resumeAt: startSec,
    durationSec: video!.durationSec,
    preview: decision.preview,
    watermark,
    accessUntil:
      decision.enrollment.kind === "active" && decision.enrollment.expiresAt ? decision.enrollment.expiresAt.toISOString() : null,
    seek: { mode: isAdmin ? "free" : "watched", maxSec },
    speeds: [...PLAYBACK_SPEEDS],
  };
}
