import { randomUUID } from "crypto";
import type { VideoStatus } from "@prisma/client";
import * as bunny from "./bunny";
import { bunnyConfig, videoProviderName } from "./config";

/**
 * Video provider abstraction. "bunny" is the real one; "mock" lets the whole
 * course flow run offline (no upload, simulated player). Each Video row stores
 * its provider so a later move (e.g. Bunny DRM) is a data migration.
 */

export interface UploadTicket {
  provider: "bunny" | "mock";
  providerVideoId: string;
  libraryId: string;
  /** TUS credentials (bunny only). */
  tus?: { endpoint: string; signature: string; expire: number; enabledResolutions: string };
}

export interface RemoteVideoState {
  status: VideoStatus;
  durationSec: number | null;
  encodeProgress: number;
  availableResolutions: string | null;
  thumbnailUrl: string | null;
  errorMessage: string | null;
}

export interface VideoProvider {
  name: "bunny" | "mock";
  createUpload(input: { title: string; collectionId?: string | null }): Promise<UploadTicket>;
  getState(providerVideoId: string): Promise<RemoteVideoState>;
  remove(providerVideoId: string): Promise<void>;
  /** Upload a custom thumbnail; returns the new thumbnail URL (or null if unsupported). */
  setThumbnail(providerVideoId: string, image: ArrayBuffer, contentType: string): Promise<string | null>;
  embed(providerVideoId: string, expiresUnixSec: number, opts: { startSec?: number; autoplay?: boolean }): string;
  /** Direct HLS URL for our own player, or null to use the embed. */
  hls(providerVideoId: string, expiresUnixSec: number): string | null;
}

const bunnyProvider: VideoProvider = {
  name: "bunny",
  async createUpload({ title, collectionId }) {
    const v = await bunny.createVideo({ title, collectionId });
    const expire = Math.floor(Date.now() / 1000) + 24 * 3600;
    return {
      provider: "bunny",
      providerVideoId: v.guid,
      libraryId: bunnyConfig().libraryId,
      tus: {
        endpoint: bunny.TUS_ENDPOINT,
        signature: bunny.tusSignature(v.guid, expire),
        expire,
        enabledResolutions: bunny.ENABLED_RESOLUTIONS,
      },
    };
  },
  async getState(id) {
    const v = await bunny.getVideo(id);
    const status = bunny.mapApiStatus(v.status);
    const msg = v.transcodingMessages?.map((m) => m.message ?? m.value).filter(Boolean).join("; ") || null;
    return {
      status,
      durationSec: v.length ? Math.round(v.length) : null,
      encodeProgress: v.encodeProgress ?? 0,
      availableResolutions: v.availableResolutions || null,
      thumbnailUrl: bunny.thumbnailUrl(id, v.thumbnailFileName),
      errorMessage: status === "FAILED" ? msg ?? "Encoding failed." : null,
    };
  },
  remove: (id) => bunny.deleteVideo(id),
  async setThumbnail(id, image, contentType) {
    await bunny.setThumbnail(id, image, contentType);
    const v = await bunny.getVideo(id);
    const url = bunny.thumbnailUrl(id, v.thumbnailFileName);
    // Bunny may keep the same file name; bust browser/CDN caches.
    return url ? `${url}?v=${Date.now().toString(36)}` : null;
  },
  embed: (id, expires, opts) => bunny.embedUrl(id, expires, opts),
  hls: (id, expires) => bunny.hlsUrl(id, expires),
};

/** Mock: "uploads" finish instantly; the player is a simulated one. */
const mockProvider: VideoProvider = {
  name: "mock",
  async createUpload() {
    return { provider: "mock", providerVideoId: `mock-${randomUUID()}`, libraryId: "mock" };
  },
  async getState() {
    return {
      status: "READY",
      durationSec: Number(process.env.COURSE_MOCK_DURATION_SEC ?? 300) || 300,
      encodeProgress: 100,
      availableResolutions: "360p,480p,720p,1080p",
      thumbnailUrl: null,
      errorMessage: null,
    };
  },
  async remove() {},
  async setThumbnail(_id, image, contentType) {
    // Dev only: keep the image inline so the UI can be tried without Bunny.
    if (image.byteLength > 512 * 1024) return null;
    return `data:${contentType};base64,${Buffer.from(image).toString("base64")}`;
  },
  embed(id, expires, opts) {
    const p = new URLSearchParams({ expires: String(expires) });
    if (opts.startSec) p.set("t", String(Math.floor(opts.startSec)));
    if (opts.autoplay) p.set("autoplay", "true");
    return `/api/courses/mock-player/${encodeURIComponent(id)}?${p}`;
  },
  hls: () => null,
};

/** Provider used for NEW uploads. */
export function currentProvider(): VideoProvider {
  return videoProviderName() === "mock" ? mockProvider : bunnyProvider;
}

/** Provider that owns an existing video row. */
export function providerFor(name: string): VideoProvider {
  if (name === "mock") {
    // Re-uses the production guard in videoProviderName() semantics.
    if (process.env.NODE_ENV === "production") throw new Error("Mock videos cannot be served in production.");
    return mockProvider;
  }
  return bunnyProvider;
}
