/**
 * Our own player for Bunny lessons: a plain <video> fed by hls.js (or the
 * browser's native HLS on older iPhones). It exposes the same small surface
 * as the player.js object used for the embed iframe, so SecurePlayer's rules
 * (no skipping ahead, allowed speeds, heartbeat) work unchanged.
 */

export type Quality = { index: number; height: number };

type Handler = (data?: any) => void; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface HlsPlayer {
  on(event: "ready" | "timeupdate" | "play" | "pause" | "ended" | "error" | "waiting" | "playing", cb: Handler): void;
  play(): void;
  pause(): void;
  setCurrentTime(t: number): void;
  getDuration(cb: (d: number) => void): void;
  setPlaybackRate(r: number): void;
  getPlaybackRate(cb: (r: number) => void): void;
  mute(): void;
  unmute(): void;
  setVolume(v: number): void;
  /** -1 = automatic. */
  setQuality(index: number): void;
  destroy(): void;
}

export async function createHlsPlayer(
  video: HTMLVideoElement,
  src: string,
  opts: {
    startSec: number;
    autoplay: boolean;
    onQualities: (levels: Quality[]) => void;
    /** Height actually playing now (for "Auto · 720p"). */
    onActiveHeight: (h: number | null) => void;
  }
): Promise<HlsPlayer> {
  const handlers = new Map<string, Handler[]>();
  const emit = (ev: string, data?: unknown) => handlers.get(ev)?.forEach((h) => h(data));
  let ready = false;
  let networkRetries = 0;

  const { default: Hls } = await import("hls.js");
  let hls: InstanceType<typeof Hls> | null = null;

  const onReady = () => {
    if (ready) return;
    ready = true;
    emit("ready");
    if (opts.autoplay) video.play().catch(() => {});
  };

  if (Hls.isSupported()) {
    hls = new Hls({ startPosition: opts.startSec, capLevelToPlayerSize: false, backBufferLength: 60 });
    hls.on(Hls.Events.MANIFEST_PARSED, (_e, d) => {
      const levels = d.levels
        .map((l, index) => ({ index, height: l.height }))
        .filter((l) => l.height > 0)
        .sort((a, b) => b.height - a.height);
      opts.onQualities(levels);
    });
    hls.on(Hls.Events.LEVEL_SWITCHED, (_e, d) => opts.onActiveHeight(hls?.levels[d.level]?.height ?? null));
    hls.on(Hls.Events.ERROR, (_e, d) => {
      if (!d.fatal || !hls) return;
      if (d.type === Hls.ErrorTypes.NETWORK_ERROR && networkRetries++ < 3) hls.startLoad();
      else if (d.type === Hls.ErrorTypes.MEDIA_ERROR && networkRetries++ < 3) hls.recoverMediaError();
      else emit("error", d);
    });
    hls.loadSource(src);
    hls.attachMedia(video);
  } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
    // Native HLS (older iOS): quality stays automatic.
    video.src = src;
    video.addEventListener(
      "loadedmetadata",
      () => {
        if (opts.startSec > 0) video.currentTime = opts.startSec;
      },
      { once: true }
    );
    opts.onQualities([]);
  } else {
    throw new Error("This browser can't play the lesson video.");
  }

  const listeners: [string, EventListener][] = [
    ["loadedmetadata", onReady],
    ["timeupdate", () => emit("timeupdate", { seconds: video.currentTime, duration: video.duration })],
    ["play", () => emit("play")],
    ["pause", () => !video.ended && emit("pause")],
    ["ended", () => emit("ended")],
    ["waiting", () => emit("waiting")],
    ["playing", () => emit("playing")],
    ["error", () => !hls && emit("error")],
  ];
  listeners.forEach(([ev, fn]) => video.addEventListener(ev, fn));
  if (video.readyState >= 1) queueMicrotask(onReady);

  return {
    on(ev, cb) {
      handlers.set(ev, [...(handlers.get(ev) ?? []), cb]);
      if (ev === "ready" && ready) cb();
    },
    play: () => void video.play().catch(() => {}),
    pause: () => video.pause(),
    setCurrentTime: (t) => {
      video.currentTime = t;
    },
    getDuration: (cb) => cb(Number.isFinite(video.duration) ? video.duration : 0),
    setPlaybackRate: (r) => {
      video.playbackRate = r;
    },
    getPlaybackRate: (cb) => cb(video.playbackRate),
    mute: () => {
      video.muted = true;
    },
    unmute: () => {
      video.muted = false;
    },
    setVolume: (v) => {
      video.volume = Math.max(0, Math.min(1, v / 100));
    },
    setQuality: (index) => {
      if (hls) hls.currentLevel = index;
    },
    destroy: () => {
      listeners.forEach(([ev, fn]) => video.removeEventListener(ev, fn));
      hls?.destroy();
      hls = null;
      video.removeAttribute("src");
      video.load();
    },
  };
}
