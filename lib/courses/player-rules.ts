/**
 * Playback rules shared by the player (client) and the progress API (server).
 *
 *  - Speeds: learners can only pick these. Keep in sync with the Bunny
 *    library's "Playback speeds" setting (scripts/bunny-player-settings.mjs).
 *  - No skipping ahead: a learner may rewind freely and return to the
 *    furthest point they have already watched, never beyond it. Admins
 *    (COURSE_ADMIN_EMAILS) can seek anywhere to review lessons.
 */

export const PLAYBACK_SPEEDS = [0.25, 1, 1.25] as const;
export type PlaybackSpeed = (typeof PLAYBACK_SPEEDS)[number];
export const DEFAULT_SPEED: PlaybackSpeed = 1;
export const MAX_SPEED = Math.max(...PLAYBACK_SPEEDS);

/** Seconds of slack for network jitter / heartbeat timing. */
export const SEEK_SLACK_SEC = 15;

/**
 * The furthest position the server accepts: the stored furthest point plus
 * what could have been watched since the last save at the fastest speed.
 */
export function allowedMaxPosition(storedMax: number, lastSavedAt: Date | null, now: Date, durationSec: number | null) {
  // No saved row yet: the playback grant always creates one first, so a
  // position reported without it gets only the slack.
  const elapsed = lastSavedAt ? Math.max(0, (now.getTime() - lastSavedAt.getTime()) / 1000) : 0;
  const cap = storedMax + elapsed * MAX_SPEED + SEEK_SLACK_SEC;
  return Math.floor(durationSec ? Math.min(durationSec, cap) : cap);
}
