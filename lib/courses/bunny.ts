import { createHash, createHmac, timingSafeEqual } from "crypto";
import type { VideoStatus } from "@prisma/client";
import { bunnyConfig } from "./config";

/**
 * Bunny Stream API client (docs/course-management-plan.md §2).
 *
 * ⚠ NEVER call DELETE /collections/{id}: deleting a Bunny collection deletes
 * every video inside it. This module intentionally has no such function.
 */

const API = "https://video.bunnycdn.com";
export const TUS_ENDPOINT = `${API}/tusupload`;
/** Sent on every TUS upload. 1080p also needs enabling in the Bunny library (see scripts/bunny-player-settings.mjs). */
export const ENABLED_RESOLUTIONS = "360p,480p,720p,1080p";

const sha256Hex = (s: string) => createHash("sha256").update(s).digest("hex");

export class BunnyError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const { apiKey } = bunnyConfig();
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      AccessKey: apiKey,
      accept: "application/json",
      ...(init.body ? { "content-type": "application/json" } : {}),
      ...init.headers,
    },
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new BunnyError(res.status, `Bunny ${init.method ?? "GET"} ${path} → ${res.status} ${text.slice(0, 200)}`);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export interface BunnyVideo {
  guid: string;
  title: string;
  status: number;
  length: number;
  encodeProgress: number;
  availableResolutions: string | null;
  storageSize: number;
  thumbnailFileName: string | null;
  transcodingMessages?: { message?: string; value?: string; level?: number }[] | null;
}

export async function createVideo(input: { title: string; collectionId?: string | null }) {
  const { libraryId } = bunnyConfig();
  return call<BunnyVideo>(`/library/${libraryId}/videos`, {
    method: "POST",
    body: JSON.stringify({ title: input.title.slice(0, 200), ...(input.collectionId ? { collectionId: input.collectionId } : {}) }),
  });
}

/** Create a collection (a folder in the Bunny dashboard). Never deleted by the app. */
export async function createCollection(name: string) {
  const { libraryId } = bunnyConfig();
  return call<{ guid: string; name: string }>(`/library/${libraryId}/collections`, {
    method: "POST",
    body: JSON.stringify({ name: name.slice(0, 120) }),
  });
}

export async function getVideo(guid: string) {
  const { libraryId } = bunnyConfig();
  return call<BunnyVideo>(`/library/${libraryId}/videos/${encodeURIComponent(guid)}`);
}

export async function updateVideo(guid: string, input: { title?: string; collectionId?: string }) {
  const { libraryId } = bunnyConfig();
  return call<unknown>(`/library/${libraryId}/videos/${encodeURIComponent(guid)}`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

/**
 * Replace the video's thumbnail with a custom image (raw bytes). Bunny uses it
 * everywhere: the CDN thumbnail and the player's poster before play.
 */
export async function setThumbnail(guid: string, image: ArrayBuffer, contentType: string) {
  const { libraryId, apiKey } = bunnyConfig();
  const path = `/library/${libraryId}/videos/${encodeURIComponent(guid)}/thumbnail`;
  const res = await fetch(`${API}${path}`, {
    method: "POST",
    headers: { AccessKey: apiKey, accept: "application/json", "content-type": contentType },
    body: image,
    cache: "no-store",
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new BunnyError(res.status, `Bunny POST ${path} → ${res.status} ${text.slice(0, 200)}`);
  }
}

/** Deletes a video. A 404 is treated as already deleted. */
export async function deleteVideo(guid: string) {
  const { libraryId } = bunnyConfig();
  try {
    await call<unknown>(`/library/${libraryId}/videos/${encodeURIComponent(guid)}`, { method: "DELETE" });
  } catch (e) {
    if (e instanceof BunnyError && e.status === 404) return;
    throw e;
  }
}

/** TUS upload signature, computed server-side only. */
export function tusSignature(videoId: string, expireUnixSec: number) {
  const { libraryId, apiKey } = bunnyConfig();
  return sha256Hex(`${libraryId}${apiKey}${expireUnixSec}${videoId}`);
}

export const PLAYER_PARAMS: Record<string, string> = {
  autoplay: "false",
  preload: "true",
  playsinline: "true",
  disableIosPlayer: "true",
  // Speed is chosen in our own control bar (PLAYBACK_SPEEDS only).
  showSpeed: "false",
  showHeatmap: "false",
  // Smallest provider bar; ours sits on top of it (see SecurePlayer).
  compactControls: "true",
  rememberPosition: "false",
  chromecast: "false",
  disableAirPlay: "true",
};

const b64url = (b: Buffer) => b.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/**
 * Direct HLS master playlist for our own player (hls.js), or null when no CDN
 * hostname is configured (the embed iframe is used instead).
 *
 * The pull zone currently relies on its referrer allowlist. When CDN token
 * authentication is switched on, set BUNNY_CDN_TOKEN_KEY and the URL is
 * signed with a directory token (token_path=/{videoId}/) placed in the path,
 * so every quality playlist and segment fetched by relative URL is covered.
 */
export function hlsUrl(videoId: string, expires: number) {
  const { cdnHostname, cdnTokenKey } = bunnyConfig();
  if (!cdnHostname) return null;
  const file = `/${encodeURIComponent(videoId)}/playlist.m3u8`;
  if (!cdnTokenKey) return `https://${cdnHostname}${file}`;
  const tokenPath = `/${videoId}/`;
  const token = b64url(createHash("sha256").update(`${cdnTokenKey}${tokenPath}${expires}token_path=${tokenPath}`).digest());
  return `https://${cdnHostname}/bcdn_token=${token}&expires=${expires}&token_path=${encodeURIComponent(tokenPath)}${file}`;
}

/** Signed, short-lived embed URL. `expires` is unix seconds. */
export function embedUrl(videoId: string, expires: number, opts: { startSec?: number; autoplay?: boolean } = {}) {
  const { libraryId, tokenKey } = bunnyConfig();
  const token = sha256Hex(`${tokenKey}${videoId}${expires}`);
  const params = new URLSearchParams({ token, expires: String(expires), ...PLAYER_PARAMS });
  if (opts.autoplay) params.set("autoplay", "true");
  if (opts.startSec && opts.startSec > 0) params.set("t", String(Math.floor(opts.startSec)));
  return `https://player.mediadelivery.net/embed/${libraryId}/${encodeURIComponent(videoId)}?${params}`;
}

export function thumbnailUrl(videoId: string, fileName?: string | null) {
  const { cdnHostname } = bunnyConfig();
  if (!cdnHostname) return null;
  return `https://${cdnHostname}/${videoId}/${fileName || "thumbnail.jpg"}`;
}

/**
 * Verifies X-BunnyStream-Signature (hex HMAC-SHA256 of the RAW body, keyed
 * with the library's Read-Only API key). Always pass the raw request text.
 */
export function verifyWebhook(rawBody: string, signature: string | null, key = bunnyConfig().readOnlyKey): boolean {
  if (!signature) return false;
  const expected = createHmac("sha256", key).update(rawBody, "utf8").digest("hex");
  const a = Buffer.from(expected, "hex");
  let b: Buffer;
  try {
    b = Buffer.from(signature.trim().toLowerCase(), "hex");
  } catch {
    return false;
  }
  return a.length === b.length && timingSafeEqual(a, b);
}

// ─── Status mapping (the two enums differ — keep separate) ─────────

/** GET video `status` → our VideoStatus. */
export function mapApiStatus(status: number): VideoStatus {
  switch (status) {
    case 0:
      return "AWAITING_UPLOAD"; // Created
    case 1: // Uploaded
    case 2: // Processing
    case 3: // Transcoding
    case 7: // JitSegmenting
    case 8: // JitPlaylistsCreated
      return "PROCESSING";
    case 4:
      return "READY"; // Finished
    case 5: // Error
    case 6: // UploadFailed
      return "FAILED";
    default:
      return "PROCESSING";
  }
}

/** Webhook `Status` → our VideoStatus, or null for events we don't act on. */
export function mapWebhookStatus(status: number): VideoStatus | null {
  switch (status) {
    case 0: // Queued
    case 1: // Processing
    case 2: // Encoding
    case 7: // PresignedUploadFinished
      return "PROCESSING";
    case 3:
      return "READY"; // Finished
    case 4:
      return "PLAYABLE"; // Resolution finished (first one = playable)
    case 5: // Failed
    case 8: // PresignedUploadFailed
      return "FAILED";
    case 6:
      return "UPLOADING"; // PresignedUploadStarted
    case 32:
      return "DELETED";
    default:
      return null;
  }
}

/** Status order — status never moves backwards (except FAILED/DELETED). */
const RANK: Record<VideoStatus, number> = {
  AWAITING_UPLOAD: 0,
  UPLOADING: 1,
  PROCESSING: 2,
  PLAYABLE: 3,
  READY: 4,
  FAILED: 5,
  DELETED: 6,
};

export function isForwardTransition(from: VideoStatus, to: VideoStatus): boolean {
  if (from === "DELETED") return false;
  if (to === "DELETED") return true;
  if (to === "FAILED") return from !== "READY";
  if (from === "FAILED") return true; // a re-encode may recover
  return RANK[to] > RANK[from];
}

export const isPlayableStatus = (s: VideoStatus) => s === "PLAYABLE" || s === "READY";
