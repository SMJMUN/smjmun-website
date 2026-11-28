import { db } from "@/lib/db";
import { loadLessonAccess } from "./access";
import { isCourseAdminEmail } from "./admin-emails";
import type { SessionState } from "./auth";
import { allowedMaxPosition } from "./player-rules";

export type KickCode = "SIGNED_IN_ELSEWHERE" | "EXPIRED" | "REVOKED" | "SIGNED_OUT" | "LOCKED" | "UNAVAILABLE";

export type HeartbeatResult =
  | { ok: true; completed?: boolean; maxPositionSec?: number }
  | { kick: KickCode; message: string }
  | { pause: "OTHER_TAB"; message: string };

/** A tab that played within this window keeps the "active tab" claim. */
const TAB_CLAIM_MS = 75_000;

function kickForSession(s: SessionState): HeartbeatResult | null {
  if (s.state === "ok") return null;
  if (s.state === "revoked" && s.reason === "SIGNED_IN_ELSEWHERE")
    return { kick: "SIGNED_IN_ELSEWHERE", message: "Your account was signed in on another device." };
  if (s.state === "revoked" && s.reason === "LOCKED")
    return { kick: "LOCKED", message: "This account is temporarily locked. Contact support." };
  return { kick: "SIGNED_OUT", message: "You were signed out. Please sign in again." };
}

/**
 * Heartbeat (every 30 s + on pagehide): saves progress and re-checks the
 * session, the enrollment and the active tab. Plan §5 / P6 / P7 / P9 / S1.
 */
export async function saveHeartbeat(
  session: SessionState,
  input: { lessonId: string; positionSec: number; watchedDeltaSec: number; tabId: string; claim: boolean; playing: boolean }
): Promise<HeartbeatResult> {
  const access = await loadLessonAccess(
    input.lessonId,
    session.state === "ok" ? session.learner.id : null,
    session.state === "ok" && isCourseAdminEmail(session.learner.email)
  );
  if (!access) return { kick: "UNAVAILABLE", message: "This lesson is no longer available." };

  // Anonymous preview viewers (no session at all): nothing to save, nothing
  // to kick. A *revoked* session falls through and is kicked (S1).
  if (access.decision.ok && access.decision.preview && session.state === "none") {
    return { ok: true };
  }

  const sessionKick = kickForSession(session);
  if (sessionKick) return sessionKick;
  if (session.state !== "ok") return { kick: "SIGNED_OUT", message: "Please sign in again." };

  if (!access.decision.ok) {
    const r = access.decision.reason;
    if (r === "EXPIRED") {
      const until = access.enrollment?.expiresAt;
      return {
        kick: "EXPIRED",
        message: `Your access ended on ${until ? until.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }) : "an earlier date"}.`,
      };
    }
    if (r === "REVOKED" || r === "NOT_ENROLLED") return { kick: "REVOKED", message: "Access removed. Contact support." };
    return { kick: "UNAVAILABLE", message: "This lesson is no longer available." };
  }

  // P9: the most recently playing tab wins.
  const now = new Date();
  const otherTabActive =
    session.activeTabId &&
    session.activeTabId !== input.tabId &&
    session.activeTabAt &&
    now.getTime() - session.activeTabAt.getTime() < TAB_CLAIM_MS;

  if (input.claim || (input.playing && !otherTabActive)) {
    await db.learnerSession.update({
      where: { id: session.sessionId },
      data: { activeTabId: input.tabId, activeTabAt: now },
    });
  } else if (otherTabActive && input.playing) {
    return { pause: "OTHER_TAB", message: "Playing in another tab." };
  }

  const learnerId = session.learner.id;
  const duration = access.video?.durationSec ?? null;
  const delta = Math.max(0, Math.min(Math.floor(input.watchedDeltaSec), 40));
  const p = await recordPosition({
    learnerId,
    lessonId: input.lessonId,
    reportedSec: input.positionSec,
    durationSec: duration,
    watchedDeltaSec: delta,
    freeSeek: isCourseAdminEmail(session.learner.email),
  });
  return { ok: true, completed: p.completed, maxPositionSec: p.maxPositionSec };
}

/**
 * Save a reported position under the "no skipping ahead" rule: a position
 * beyond what could have been watched since the last save is clamped, so a
 * forged heartbeat or complete call cannot unlock the rest of the lesson.
 * A lesson completes once the furthest watched point reaches 90%.
 */
export async function recordPosition(input: {
  learnerId: string;
  lessonId: string;
  reportedSec: number;
  durationSec: number | null;
  watchedDeltaSec?: number;
  freeSeek?: boolean;
  forceComplete?: boolean;
}) {
  const { learnerId, lessonId, durationSec } = input;
  const now = new Date();
  const existing = await db.lessonProgress.findUnique({ where: { learnerId_lessonId: { learnerId, lessonId } } });
  const storedMax = Math.max(existing?.maxPositionSec ?? 0, existing?.completed && durationSec ? durationSec : 0);
  const reported = Math.max(0, Math.min(Math.floor(input.reportedSec), durationSec ?? 24 * 3600));
  const ceiling = input.freeSeek ? reported : Math.max(storedMax, allowedMaxPosition(storedMax, existing?.updatedAt ?? null, now, durationSec));
  const position = Math.min(reported, ceiling);
  const maxPositionSec = Math.max(storedMax, position);
  const completed = !!input.forceComplete || (!!durationSec && maxPositionSec >= durationSec * 0.9);
  const delta = input.watchedDeltaSec ?? 0;

  return db.lessonProgress.upsert({
    where: { learnerId_lessonId: { learnerId, lessonId } },
    create: { learnerId, lessonId, positionSec: position, maxPositionSec, watchedSec: delta, completed },
    update: {
      positionSec: position,
      maxPositionSec,
      watchedSec: { increment: delta },
      ...(completed ? { completed: true } : {}),
    },
  });
}

/** The player's "ended" event. Only completes if the end was actually reached. */
export async function markComplete(learnerId: string, lessonId: string, durationSec: number | null, positionSec?: number, freeSeek = false) {
  return recordPosition({
    learnerId,
    lessonId,
    reportedSec: positionSec ?? durationSec ?? 0,
    durationSec,
    freeSeek,
    forceComplete: freeSeek,
  });
}
