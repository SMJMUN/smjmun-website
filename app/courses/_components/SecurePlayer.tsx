"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
import { Gauge, Lock, Maximize, Minimize, Pause, Play, RotateCcw, Settings2, Volume1, Volume2, VolumeX } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { DEFAULT_SPEED, PLAYBACK_SPEEDS } from "@/lib/courses/player-rules";
import { Button, Spinner } from "./ui";
import { courseApi, CourseApiError, loginHref } from "./api";
import { createHlsPlayer, type Quality } from "./hlsPlayer";

/**
 * Plan §5 "<SecurePlayer>":
 *  - Bunny lessons play in our own <video> via hls.js (grant.hlsUrl), so no
 *    provider UI exists at all and learners can pick the quality. Without a
 *    CDN hostname (and for mock videos) the embed iframe is used instead.
 *  - Bunny iframe WITHOUT the fullscreen permission; our own fullscreen
 *    button fullscreens #player-shell so the watermark stays on top.
 *  - Moving watermark (name · masked email · learner code), guarded by a
 *    MutationObserver: removing/hiding it pauses playback.
 *  - player.js events → resume position, completion, error state.
 *  - Heartbeat every 30 s (+ sendBeacon on pagehide) → progress + kicks.
 *  - Signed URL refreshed shortly before it expires.
 *
 * Course rules (player-rules.ts):
 *  - A click shield sits over the iframe, so Bunny's own controls can't be
 *    used; our control bar drives playback through player.js.
 *  - Speeds limited to PLAYBACK_SPEEDS (a watchdog resets anything else).
 *  - No skipping ahead: rewind freely, return to the furthest watched point,
 *    never beyond. Any jump past it (keyboard, devtools, native UI) snaps
 *    back; the server clamps saved positions the same way.
 */

type Grant = {
  lessonId: string;
  provider: "bunny" | "mock";
  embedUrl: string;
  hlsUrl: string | null;
  expiresAt: number;
  resumeAt: number;
  durationSec: number | null;
  preview: boolean;
  watermark: { lines: string[] };
  accessUntil: string | null;
  seek: { mode: "watched" | "free"; maxSec: number };
  speeds: number[];
};

type HeartbeatResponse = { ok: true; completed?: boolean } | { kick: string; message: string } | { pause: "OTHER_TAB"; message: string };

type Phase =
  | { kind: "loading" }
  | { kind: "ready" }
  | { kind: "error"; message: string }
  | { kind: "denied"; code: string; message: string }
  | { kind: "kicked"; code: string; message: string }
  | { kind: "other-tab" }
  | { kind: "tampered" }
  | { kind: "ended" };

declare global {
  interface Window {
    playerjs?: any;
  }
}

const PLAYERJS_SRC = "https://assets.mediadelivery.net/playerjs/playerjs-latest.min.js";
let playerjsPromise: Promise<any> | null = null;
function loadPlayerJs(): Promise<any> {
  if (typeof window !== "undefined" && window.playerjs) return Promise.resolve(window.playerjs);
  if (!playerjsPromise) {
    playerjsPromise = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = PLAYERJS_SRC;
      s.async = true;
      s.onload = () => (window.playerjs ? resolve(window.playerjs) : reject(new Error("Player library missing.")));
      s.onerror = () => {
        playerjsPromise = null;
        reject(new Error("Could not load the video player."));
      };
      document.head.appendChild(s);
    });
  }
  return playerjsPromise;
}

const HEARTBEAT_MS = 30_000;
const REFRESH_LEAD_MS = 90_000;
const REWIND_SEC = 10;
/** A timeupdate step bigger than this is a jump, not normal playback. */
const NATURAL_STEP_SEC = 2.5;
const SKIP_HINT = "Skipping ahead is turned off. You can rewind any time.";

function randomSpot() {
  return { top: 8 + Math.random() * 70, left: 4 + Math.random() * 60 };
}

function clock(sec: number) {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const x = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${x}` : `${m}:${x}`;
}

const speedLabel = (r: number) => `${r}×`;

export function SecurePlayer({
  lessonId,
  courseSlug,
  nextHref,
  onCompleted,
  onAccessUntil,
}: {
  lessonId: string;
  courseSlug: string;
  nextHref: string | null;
  onCompleted?: (lessonId: string) => void;
  onAccessUntil?: (iso: string | null) => void;
}) {
  const [grant, setGrant] = useState<Grant | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  const [spot, setSpot] = useState(randomSpot);
  const [fs, setFs] = useState<"none" | "native" | "pseudo">("none");

  // Control-bar state.
  const [playing, setPlaying] = useState(false);
  const [cur, setCur] = useState(0);
  const [dur, setDur] = useState(0);
  const [maxSec, setMaxSec] = useState(0);
  const [rate, setRate] = useState<number>(DEFAULT_SPEED);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(100);
  const [speedOpen, setSpeedOpen] = useState(false);
  const [qualities, setQualities] = useState<Quality[]>([]);
  /** -1 = automatic. */
  const [quality, setQuality] = useState(-1);
  const [activeHeight, setActiveHeight] = useState<number | null>(null);
  const [qualityOpen, setQualityOpen] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [uiAwake, setUiAwake] = useState(true);
  const [hint, setHint] = useState<string | null>(null);
  const [hover, setHover] = useState<{ x: number; t: number } | null>(null);
  /** iOS sometimes refuses a play() sent from outside the iframe: let one tap through. */
  const [needsTap, setNeedsTap] = useState(false);

  const shellRef = useRef<HTMLDivElement>(null);
  const wmRef = useRef<HTMLDivElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const autoplayRef = useRef(false);
  const qualityRef = useRef(-1);
  const trackRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<any>(null);
  const posRef = useRef(0);
  const lastTimeRef = useRef(0);
  const maxRef = useRef(0);
  const watchedRef = useRef(0);
  const playingRef = useRef(false);
  const completedRef = useRef(false);
  const rateRef = useRef<number>(DEFAULT_SPEED);
  const freeSeekRef = useRef(false);
  const phaseRef = useRef<Phase>(phase);
  const grantRef = useRef<Grant | null>(null);
  const hintTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [tabId] = useState(() => Math.random().toString(36).slice(2) + Date.now().toString(36));
  // Parent callbacks via refs so inline functions never re-trigger effects.
  const onCompletedRef = useRef(onCompleted);
  const onAccessUntilRef = useRef(onAccessUntil);
  useEffect(() => {
    onCompletedRef.current = onCompleted;
    onAccessUntilRef.current = onAccessUntil;
  });

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);
  useEffect(() => {
    grantRef.current = grant;
  }, [grant]);

  const flashHint = useCallback((text: string) => {
    setHint(text);
    if (hintTimer.current) clearTimeout(hintTimer.current);
    hintTimer.current = setTimeout(() => setHint(null), 2600);
  }, []);

  const wake = useCallback(() => {
    setUiAwake(true);
    if (idleTimer.current) clearTimeout(idleTimer.current);
    idleTimer.current = setTimeout(() => setUiAwake(false), 2800);
  }, []);

  useEffect(
    () => () => {
      [hintTimer, idleTimer, tapTimer].forEach((t) => t.current && clearTimeout(t.current));
    },
    []
  );

  const stopPlayback = useCallback(() => {
    try {
      playerRef.current?.pause();
    } catch {
      /* ignore */
    }
    playingRef.current = false;
    setPlaying(false);
  }, []);

  // Set while WE remove the player (kick), so the watermark guard doesn't
  // mistake our own DOM removal for tampering.
  const intentionalStopRef = useRef(false);

  const kick = useCallback(
    (code: string, message: string) => {
      intentionalStopRef.current = true;
      stopPlayback();
      playerRef.current = null;
      setGrant(null); // removes the iframe
      setPhase({ kind: "kicked", code, message });
    },
    [stopPlayback]
  );

  // ─── Playback grant ──────────────────────────────────────────────
  const fetchGrant = useCallback(
    async (opts: { startSec?: number; autoplay?: boolean } = {}) => {
      try {
        const g = await courseApi<Grant>(`/api/courses/lessons/${lessonId}/playback`, opts);
        autoplayRef.current = !!opts.autoplay;
        posRef.current = g.resumeAt;
        lastTimeRef.current = g.resumeAt;
        freeSeekRef.current = g.seek?.mode === "free";
        maxRef.current = Math.max(maxRef.current, g.seek?.maxSec ?? 0, g.resumeAt);
        setMaxSec(maxRef.current);
        setCur(g.resumeAt);
        if (g.durationSec) setDur(g.durationSec);
        intentionalStopRef.current = false;
        setGrant(g);
        setPhase({ kind: "ready" });
        onAccessUntilRef.current?.(g.accessUntil);
        return true;
      } catch (e) {
        const err = e as CourseApiError;
        if (err.code === "SIGNED_IN_ELSEWHERE") kick("SIGNED_IN_ELSEWHERE", err.message);
        else if (err.code === "LOCKED") kick("LOCKED", err.message);
        else if (err.status === 401 || err.status === 403 || err.status === 404 || err.status === 409)
          setPhase({ kind: "denied", code: err.code ?? "DENIED", message: err.message });
        else setPhase({ kind: "error", message: err.message || "Could not load the video." });
        return false;
      }
    },
    [lessonId, kick]
  );

  // The parent remounts this component per lesson (key), so state starts fresh.
  useEffect(() => {
    const t = setTimeout(() => void fetchGrant(), 0);
    return () => clearTimeout(t);
  }, [fetchGrant]);

  // ─── Heartbeat ───────────────────────────────────────────────────
  const beatBody = useCallback(
    (claim: boolean) => {
      const delta = Math.floor(watchedRef.current);
      watchedRef.current -= delta;
      return JSON.stringify({
        lessonId,
        positionSec: Math.floor(posRef.current),
        watchedDeltaSec: delta,
        tabId,
        claim,
        playing: playingRef.current,
      });
    },
    [lessonId, tabId]
  );

  const beat = useCallback(
    async (claim = false) => {
      if (!grantRef.current) return;
      try {
        const res = await fetch("/api/courses/heartbeat", { method: "POST", body: beatBody(claim), headers: { "content-type": "application/json" }, cache: "no-store" });
        if (!res.ok) return; // transient: keep playing, next beat retries (P11)
        const r = (await res.json()) as HeartbeatResponse;
        if ("kick" in r) kick(r.kick, r.message);
        else if ("pause" in r) {
          stopPlayback();
          setPhase({ kind: "other-tab" });
        } else if (r.completed && !completedRef.current) {
          completedRef.current = true;
          onCompletedRef.current?.(lessonId);
        }
      } catch {
        /* offline: try again next beat */
      }
    },
    [beatBody, kick, stopPlayback, lessonId]
  );

  useEffect(() => {
    if (!grant) return;
    const id = setInterval(() => beat(false), HEARTBEAT_MS);
    const flush = () => {
      if (!grantRef.current) return;
      try {
        navigator.sendBeacon?.("/api/courses/heartbeat", new Blob([beatBody(false)], { type: "text/plain" }));
      } catch {
        /* ignore */
      }
    };
    const onVis = () => document.visibilityState === "hidden" && flush();
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("pagehide", flush);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("pagehide", flush);
    };
  }, [grant, beat, beatBody]);

  // ─── Token refresh (P8) ──────────────────────────────────────────
  useEffect(() => {
    if (!grant) return;
    const wait = Math.max(10_000, grant.expiresAt - Date.now() - REFRESH_LEAD_MS);
    const t = setTimeout(async () => {
      const ok = await fetchGrant({ startSec: posRef.current, autoplay: playingRef.current });
      if (!ok && phaseRef.current.kind === "error") {
        setPhase({ kind: "error", message: "Your viewing link expired. Reload to continue from where you stopped." });
      }
    }, wait);
    return () => clearTimeout(t);
  }, [grant, fetchGrant]);

  // ─── player.js wiring ────────────────────────────────────────────
  // player.js queues commands until it sees the iframe's `load` event, so the
  // Player must be attached BEFORE the iframe loads: load the library first,
  // render the iframe only then, and attach right after it mounts.
  const [lib, setLib] = useState<any>(null);
  const needLib = !!grant && !grant.hlsUrl;
  useEffect(() => {
    if (!needLib) return;
    let alive = true;
    loadPlayerJs().then(
      (l) => alive && setLib(() => l),
      (e) => alive && setPhase({ kind: "error", message: e instanceof Error ? e.message : "Could not load the player." })
    );
    return () => {
      alive = false;
    };
  }, [needLib]);

  const applyRate = useCallback((r: number) => {
    try {
      playerRef.current?.setPlaybackRate(r);
    } catch {
      /* ignore */
    }
  }, []);

  const embedUrl = grant?.embedUrl;
  const hlsUrl = grant?.hlsUrl ?? null;
  useEffect(() => {
    let player: any = null;
    let cancelled = false;
    const wire = (p: any) => {
      player = p;
      playerRef.current = player;
      if (hlsUrl) {
        player.on("waiting", () => setBuffering(true));
        player.on("playing", () => setBuffering(false));
      }
      player.on("ready", () => {
        applyRate(rateRef.current);
        try {
          player.getDuration((d: number) => Number(d) > 0 && setDur(Number(d)));
        } catch {
          /* ignore */
        }
        player.on("timeupdate", (d: { seconds: number; duration: number }) => {
          const s = Number(d?.seconds) || 0;
          if (Number(d?.duration) > 0) setDur(Number(d.duration));
          const last = lastTimeRef.current;
          const delta = s - last;
          if (!freeSeekRef.current && s > maxRef.current + 1) {
            const natural = delta > 0 && delta <= NATURAL_STEP_SEC && last <= maxRef.current + 1;
            if (!natural) {
              // A jump past the furthest watched point: snap back.
              const back = maxRef.current;
              try {
                player.setCurrentTime(back);
              } catch {
                /* ignore */
              }
              lastTimeRef.current = back;
              posRef.current = back;
              setCur(back);
              flashHint(SKIP_HINT);
              return;
            }
          }
          if (s > maxRef.current) {
            maxRef.current = s;
            setMaxSec(s);
          }
          if (playingRef.current && delta > 0 && delta < 3) watchedRef.current += delta;
          lastTimeRef.current = s;
          posRef.current = s;
          setCur(s);
        });
        player.on("play", () => {
          playingRef.current = true;
          setPlaying(true);
          setNeedsTap(false);
          if (tapTimer.current) clearTimeout(tapTimer.current);
          applyRate(rateRef.current);
          if (phaseRef.current.kind === "other-tab" || phaseRef.current.kind === "ended") setPhase({ kind: "ready" });
          beat(true); // P9: this tab now owns playback
        });
        player.on("pause", () => {
          playingRef.current = false;
          setPlaying(false);
          beat(false);
        });
        player.on("ended", async () => {
          playingRef.current = false;
          setPlaying(false);
          completedRef.current = true;
          try {
            await courseApi(`/api/courses/lessons/${lessonId}/complete`, { positionSec: Math.floor(posRef.current) });
          } catch {
            /* heartbeat auto-completes at 90% anyway */
          }
          onCompletedRef.current?.(lessonId);
          setPhase({ kind: "ended" });
        });
        player.on("error", () => {
          if (phaseRef.current.kind === "ready") {
            setPhase({ kind: "error", message: "The video couldn't play. Check your connection and retry." });
          }
        });
      });
    };

    if (hlsUrl) {
      const video = videoRef.current;
      if (!video) return;
      createHlsPlayer(video, hlsUrl, {
        startSec: posRef.current,
        autoplay: autoplayRef.current,
        onQualities: (levels) => {
          setQualities(levels);
          // Keep the learner's choice across a link refresh.
          if (qualityRef.current >= 0) queueMicrotask(() => playerRef.current?.setQuality?.(qualityRef.current));
        },
        onActiveHeight: setActiveHeight,
      }).then(
        (p) => (cancelled ? p.destroy() : wire(p)),
        (e) => !cancelled && setPhase({ kind: "error", message: e instanceof Error ? e.message : "Could not load the video." })
      );
    } else {
      const iframe = iframeRef.current;
      if (!lib || !embedUrl || !iframe) return;
      wire(new lib.Player(iframe));
    }
    return () => {
      cancelled = true;
      if (playerRef.current === player) playerRef.current = null;
      if (hlsUrl) player?.destroy?.();
    };
  }, [lib, embedUrl, hlsUrl, beat, lessonId, applyRate, flashHint]);

  // Speed watchdog: only the allowed speeds, whatever changed it.
  useEffect(() => {
    if (!grant) return;
    const allowed = new Set<number>(grant.speeds?.length ? grant.speeds : PLAYBACK_SPEEDS);
    const id = setInterval(() => {
      try {
        playerRef.current?.getPlaybackRate((r: number) => {
          const n = Number(r);
          if (Number.isFinite(n) && n > 0 && (!allowed.has(n) || n !== rateRef.current)) applyRate(rateRef.current);
        });
      } catch {
        /* ignore */
      }
    }, 3000);
    return () => clearInterval(id);
  }, [grant, applyRate]);

  // ─── Watermark: move + tamper guard (P5) ─────────────────────────
  useEffect(() => {
    if (!grant) return;
    let t: ReturnType<typeof setTimeout>;
    const move = () => {
      setSpot(randomSpot());
      t = setTimeout(move, 20_000 + Math.random() * 10_000);
    };
    t = setTimeout(move, 20_000 + Math.random() * 10_000);
    return () => clearTimeout(t);
  }, [grant]);

  useEffect(() => {
    const shell = shellRef.current;
    if (!grant || !shell) return;
    const check = () => {
      if (intentionalStopRef.current) return;
      const wm = wmRef.current;
      let bad = !wm || !shell.contains(wm);
      if (!bad && wm) {
        const cs = getComputedStyle(wm);
        const alpha = /rgba?\(([^)]+)\)/.exec(cs.color)?.[1]?.split(/[ ,/]+/).filter(Boolean)[3];
        bad =
          cs.display === "none" ||
          cs.visibility === "hidden" ||
          Number(cs.opacity) < 0.5 ||
          (alpha !== undefined && Number(alpha) < 0.1) ||
          wm.offsetWidth === 0 ||
          (wm.textContent ?? "").trim().length < 3;
      }
      if (bad && phaseRef.current.kind !== "tampered") {
        stopPlayback();
        playerRef.current = null;
        setGrant(null);
        setPhase({ kind: "tampered" });
      }
    };
    const mo = new MutationObserver(check);
    mo.observe(wmRef.current ?? shell, { childList: true, subtree: true, attributes: true, attributeFilter: ["style", "class", "hidden"] });
    mo.observe(shell, { childList: true });
    const iv = setInterval(check, 2000);
    return () => {
      mo.disconnect();
      clearInterval(iv);
    };
  }, [grant, stopPlayback]);

  // ─── Fullscreen on our own container (P4) ────────────────────────
  useEffect(() => {
    const onChange = () => {
      const el = document.fullscreenElement ?? (document as any).webkitFullscreenElement;
      setFs(el ? "native" : (prev) => (prev === "native" ? "none" : prev));
    };
    document.addEventListener("fullscreenchange", onChange);
    document.addEventListener("webkitfullscreenchange", onChange);
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      document.removeEventListener("webkitfullscreenchange", onChange);
    };
  }, []);

  useEffect(() => {
    if (fs !== "pseudo") return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setFs("none");
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener("keydown", onKey);
    };
  }, [fs]);

  async function toggleFullscreen() {
    const shell = shellRef.current as any;
    if (!shell) return;
    if (fs === "native") {
      await (document.exitFullscreen?.() ?? (document as any).webkitExitFullscreen?.());
      return;
    }
    if (fs === "pseudo") {
      setFs("none");
      return;
    }
    const req = shell.requestFullscreen ?? shell.webkitRequestFullscreen;
    if (req && (document.fullscreenEnabled ?? (document as any).webkitFullscreenEnabled)) {
      try {
        await req.call(shell);
        try {
          await (screen.orientation as any)?.lock?.("landscape");
        } catch {
          /* not supported */
        }
        return;
      } catch {
        /* fall through to CSS fullscreen */
      }
    }
    setFs("pseudo"); // iPhone: no element fullscreen
  }

  // ─── Controls ────────────────────────────────────────────────────
  function play() {
    try {
      playerRef.current?.play();
    } catch {
      /* ignore */
    }
    if (tapTimer.current) clearTimeout(tapTimer.current);
    if (grantRef.current?.hlsUrl) return;
    tapTimer.current = setTimeout(() => !playingRef.current && phaseRef.current.kind === "ready" && setNeedsTap(true), 1800);
  }

  function togglePlay() {
    if (playingRef.current) {
      try {
        playerRef.current?.pause();
      } catch {
        /* ignore */
      }
    } else play();
    wake();
  }

  function seekTo(target: number) {
    const end = dur || grantRef.current?.durationSec || Number.MAX_SAFE_INTEGER;
    let t = Math.max(0, Math.min(target, end));
    if (!freeSeekRef.current && t > maxRef.current) {
      t = maxRef.current;
      flashHint(SKIP_HINT);
    }
    try {
      playerRef.current?.setCurrentTime(t);
    } catch {
      /* ignore */
    }
    lastTimeRef.current = t;
    posRef.current = t;
    setCur(t);
    wake();
  }

  function chooseQuality(index: number) {
    qualityRef.current = index;
    setQuality(index);
    playerRef.current?.setQuality?.(index);
    setQualityOpen(false);
    wake();
  }

  function chooseSpeed(r: number) {
    rateRef.current = r;
    setRate(r);
    applyRate(r);
    setSpeedOpen(false);
    wake();
  }

  function toggleMute() {
    try {
      if (muted) playerRef.current?.unmute();
      else playerRef.current?.mute();
    } catch {
      /* ignore */
    }
    setMuted(!muted);
  }

  function changeVolume(v: number) {
    setVolume(v);
    try {
      playerRef.current?.setVolume(v);
      if (v > 0 && muted) {
        playerRef.current?.unmute();
        setMuted(false);
      }
    } catch {
      /* ignore */
    }
  }

  function trackTime(clientX: number) {
    const b = trackRef.current?.getBoundingClientRect();
    if (!b || !dur) return 0;
    return Math.max(0, Math.min(1, (clientX - b.left) / b.width)) * dur;
  }

  function onKey(e: React.KeyboardEvent) {
    if (!grant || phase.kind !== "ready") return;
    const k = e.key.toLowerCase();
    if (k === " " || k === "k") togglePlay();
    else if (k === "arrowleft" || k === "j") seekTo(posRef.current - REWIND_SEC);
    else if (k === "arrowright" || k === "l") seekTo(posRef.current + REWIND_SEC);
    else if (k === "m") toggleMute();
    else if (k === "f") void toggleFullscreen();
    else return;
    e.preventDefault();
  }

  async function playHere() {
    setPhase({ kind: "ready" });
    await beat(true);
    play();
  }

  function replay() {
    setPhase({ kind: "ready" });
    try {
      playerRef.current?.setCurrentTime(0);
      lastTimeRef.current = 0;
      posRef.current = 0;
      play();
    } catch {
      fetchGrant({ startSec: 0, autoplay: true });
    }
  }

  const here = typeof window !== "undefined" ? window.location.pathname : `/courses/${courseSlug}`;
  const ready = !!grant && phase.kind === "ready";
  const showUi = ready && (!playing || uiAwake || speedOpen || qualityOpen);
  const pct = (v: number) => (dur ? `${Math.min(100, (v / dur) * 100)}%` : "0%");
  const locked = !!grant && grant.seek?.mode !== "free";
  const VolIcon = muted || volume === 0 ? VolumeX : volume < 50 ? Volume1 : Volume2;
  const speeds = grant?.speeds?.length ? grant.speeds : [...PLAYBACK_SPEEDS];
  const qualityLabel =
    quality >= 0 ? `${qualities.find((q) => q.index === quality)?.height ?? ""}p` : activeHeight ? `Auto · ${activeHeight}p` : "Auto";

  return (
    <div
      id="player-shell"
      ref={shellRef}
      tabIndex={0}
      onKeyDown={onKey}
      onMouseMove={wake}
      onContextMenu={(e) => e.preventDefault()}
      className={cn(
        "group/player relative w-full select-none overflow-hidden bg-black outline-none focus-visible:ring-2 focus-visible:ring-[#BB8B57]/60",
        fs === "none" && "aspect-video border-y border-white/[0.08] sm:rounded-[22px] sm:border-x shadow-[0_40px_90px_-40px_rgba(131,9,14,0.55)]",
        fs === "native" && "h-full",
        fs === "pseudo" && "fixed inset-0 z-[200] h-[100dvh] w-screen",
        ready && playing && !showUi && "cursor-none"
      )}
    >
      {grant?.hlsUrl && (
        <video
          key={grant.hlsUrl}
          ref={videoRef}
          tabIndex={-1}
          playsInline
          preload="auto"
          disablePictureInPicture
          disableRemotePlayback
          controlsList="nodownload noplaybackrate noremoteplayback"
          className="absolute inset-0 h-full w-full bg-black object-contain"
        />
      )}
      {grant && !grant.hlsUrl && lib && (
        <iframe
          key={grant.embedUrl}
          ref={iframeRef}
          src={grant.embedUrl}
          title="Lesson video"
          tabIndex={-1}
          className="absolute inset-0 h-full w-full border-0"
          allow="autoplay; encrypted-media; picture-in-picture"
          referrerPolicy="strict-origin-when-cross-origin"
          loading="eager"
        />
      )}

      {/* Click shield: the provider's own controls are never reachable. */}
      {grant && (
        <div
          aria-hidden
          className={cn("absolute inset-0 z-[5]", needsTap && "pointer-events-none")}
          onPointerUp={(e) => {
            if (e.pointerType === "touch" && !showUi) wake();
            else togglePlay();
          }}
          onDoubleClick={() => void toggleFullscreen()}
        />
      )}

      {grant && (
        <div
          ref={wmRef}
          aria-hidden
          className="pointer-events-none absolute z-10 whitespace-nowrap text-[11px] font-semibold leading-tight transition-[top,left] duration-[1500ms] ease-in-out [text-shadow:0_0_2px_rgba(0,0,0,0.35)] sm:text-[13px]"
          style={{ top: `${spot.top}%`, left: `${spot.left}%`, opacity: 1, color: "rgba(255,255,255,0.22)" }}
        >
          {grant.watermark.lines.map((l) => (
            <div key={l}>{l}</div>
          ))}
        </div>
      )}

      {ready && playing && buffering && (
        <div className="pointer-events-none absolute inset-0 z-[15] flex items-center justify-center">
          <span className="size-12 animate-spin rounded-full border-[3px] border-white/20 border-t-[#BB8B57]" />
        </div>
      )}

      {/* Big play button while paused */}
      {ready && !playing && !needsTap && (
        <button
          type="button"
          onClick={togglePlay}
          aria-label="Play"
          className="absolute left-1/2 top-1/2 z-20 flex size-20 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-[#BB8B57]/50 bg-[#140d08] text-white shadow-[0_0_0_10px_rgba(0,0,0,0.35),0_10px_40px_-8px_rgba(187,139,87,0.7)] transition hover:scale-105 hover:border-[#BB8B57] sm:size-24"
        >
          <Play className="ml-1 size-7 fill-white sm:size-8" />
        </button>
      )}

      {needsTap && ready && (
        <div className="pointer-events-none absolute inset-x-0 top-4 z-20 flex justify-center">
          <span className="rounded-full bg-black/75 px-3.5 py-1.5 text-xs text-white/85 backdrop-blur">Tap the video once to start</span>
        </div>
      )}

      {hint && (
        <div className="pointer-events-none absolute inset-x-0 top-4 z-20 flex justify-center px-4">
          <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-[#140d08]/90 px-3.5 py-1.5 text-xs text-white/90 shadow-lg backdrop-blur">
            <Lock className="size-3.5 text-[#BB8B57]" /> {hint}
          </span>
        </div>
      )}

      {/* Control bar */}
      {ready && (
        <div
          className={cn(
            "absolute inset-x-0 bottom-0 z-20 bg-[linear-gradient(to_top,#000_0,#000_72px,rgba(0,0,0,0.6)_104px,transparent)] px-3 pb-2.5 pt-10 transition-opacity duration-300 sm:px-4 sm:pb-3",
            showUi ? "opacity-100" : "pointer-events-none opacity-0"
          )}
        >
          {/* Progress */}
          <div
            ref={trackRef}
            role="slider"
            aria-label="Seek"
            aria-valuemin={0}
            aria-valuemax={Math.floor(dur)}
            aria-valuenow={Math.floor(cur)}
            tabIndex={-1}
            className="group/track relative flex h-5 cursor-pointer items-center"
            onPointerDown={(e) => seekTo(trackTime(e.clientX))}
            onPointerMove={(e) => setHover({ x: e.nativeEvent.offsetX, t: trackTime(e.clientX) })}
            onPointerLeave={() => setHover(null)}
          >
            <div className="relative h-1 w-full overflow-hidden rounded-full bg-white/15 transition-[height] group-hover/track:h-1.5">
              {locked && (
                <div
                  className="absolute inset-y-0 right-0 bg-[repeating-linear-gradient(135deg,rgba(255,255,255,0.08)_0_4px,transparent_4px_8px)]"
                  style={{ left: pct(maxSec) }}
                />
              )}
              <div className="absolute inset-y-0 left-0 bg-white/30" style={{ width: locked ? pct(maxSec) : "0%" }} />
              <div className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-[#BB8B57] via-[#c99a66] to-[#d9b48a]" style={{ width: pct(cur) }} />
            </div>
            <span
              className="pointer-events-none absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-[0_0_0_4px_rgba(187,139,87,0.35)] transition-transform group-hover/track:scale-110"
              style={{ left: pct(cur) }}
            />
            {hover && dur > 0 && (
              <span
                className="pointer-events-none absolute -top-7 -translate-x-1/2 rounded-md bg-black/85 px-1.5 py-0.5 text-[11px] tabular-nums text-white"
                style={{ left: hover.x }}
              >
                {locked && hover.t > maxSec ? (
                  <span className="inline-flex items-center gap-1">
                    <Lock className="size-3" /> Not watched yet
                  </span>
                ) : (
                  clock(hover.t)
                )}
              </span>
            )}
          </div>

          <div className="mt-1 flex items-center gap-1 text-white sm:gap-2">
            <CtrlBtn label={playing ? "Pause (k)" : "Play (k)"} onClick={togglePlay}>
              {playing ? <Pause className="size-5 fill-white" /> : <Play className="size-5 fill-white" />}
            </CtrlBtn>
            <CtrlBtn label={`Back ${REWIND_SEC} seconds (j)`} onClick={() => seekTo(posRef.current - REWIND_SEC)}>
              <span className="relative inline-flex">
                <RotateCcw className="size-5" />
                <span className="absolute inset-0 flex items-center justify-center pt-[1px] text-[7.5px] font-bold">{REWIND_SEC}</span>
              </span>
            </CtrlBtn>
            <div className="group/vol flex items-center">
              <CtrlBtn label={muted ? "Unmute (m)" : "Mute (m)"} onClick={toggleMute}>
                <VolIcon className="size-5" />
              </CtrlBtn>
              <input
                type="range"
                min={0}
                max={100}
                value={muted ? 0 : volume}
                onChange={(e) => changeVolume(Number(e.target.value))}
                aria-label="Volume"
                className="hidden h-1 w-0 cursor-pointer accent-[#BB8B57] transition-all duration-200 group-hover/vol:w-20 sm:block"
              />
            </div>
            <span className="ml-1 text-[12px] tabular-nums text-white/80 sm:text-[13px]">
              {clock(cur)} <span className="text-white/40">/ {clock(dur)}</span>
            </span>

            <div className="ml-auto flex items-center gap-1 sm:gap-2">
              {locked && dur > 0 && maxSec < dur - 1 && (
                <span className="hidden items-center gap-1 rounded-full border border-white/10 bg-white/[0.06] px-2 py-0.5 text-[11px] text-white/60 md:inline-flex" title="You can return to any point you've already watched.">
                  <Lock className="size-3" /> Watched to {clock(maxSec)}
                </span>
              )}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setQualityOpen(false);
                    setSpeedOpen((o) => !o);
                  }}
                  aria-haspopup="menu"
                  aria-expanded={speedOpen}
                  className="inline-flex h-8 items-center gap-1.5 rounded-[10px] px-2 text-[12.5px] font-semibold tabular-nums text-white/90 transition hover:bg-white/10"
                  title="Playback speed"
                >
                  <Gauge className="size-4" /> {speedLabel(rate)}
                </button>
                {speedOpen && (
                  <div role="menu" className="absolute bottom-10 right-0 min-w-[120px] overflow-hidden rounded-[14px] border border-white/10 bg-[#140d08]/95 p-1 shadow-2xl backdrop-blur">
                    <div className="px-2.5 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-white/40">Speed</div>
                    {speeds.map((r) => (
                      <button
                        key={r}
                        role="menuitemradio"
                        aria-checked={rate === r}
                        onClick={() => chooseSpeed(r)}
                        className={cn(
                          "flex w-full items-center justify-between rounded-[10px] px-2.5 py-1.5 text-left text-[13px] tabular-nums transition",
                          rate === r ? "bg-[#BB8B57]/20 text-white" : "text-white/75 hover:bg-white/10"
                        )}
                      >
                        {r === 1 ? "Normal" : speedLabel(r)}
                        {rate === r && <span className="size-1.5 rounded-full bg-[#BB8B57]" />}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              {qualities.length > 1 && (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setSpeedOpen(false);
                      setQualityOpen((o) => !o);
                    }}
                    aria-haspopup="menu"
                    aria-expanded={qualityOpen}
                    className="inline-flex h-8 items-center gap-1.5 rounded-[10px] px-2 text-[12.5px] font-semibold tabular-nums text-white/90 transition hover:bg-white/10"
                    title="Video quality"
                  >
                    <Settings2 className="size-4" />
                    <span className={cn(quality < 0 && "hidden sm:inline")}>{qualityLabel}</span>
                  </button>
                  {qualityOpen && (
                    <div role="menu" className="absolute bottom-10 right-0 min-w-[150px] overflow-hidden rounded-[14px] border border-white/10 bg-[#140d08]/95 p-1 shadow-2xl backdrop-blur">
                      <div className="px-2.5 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-white/40">Quality</div>
                      {[{ index: -1, height: 0 }, ...qualities].map((q) => (
                        <button
                          key={q.index}
                          role="menuitemradio"
                          aria-checked={quality === q.index}
                          onClick={() => chooseQuality(q.index)}
                          className={cn(
                            "flex w-full items-center justify-between gap-3 rounded-[10px] px-2.5 py-1.5 text-left text-[13px] tabular-nums transition",
                            quality === q.index ? "bg-[#BB8B57]/20 text-white" : "text-white/75 hover:bg-white/10"
                          )}
                        >
                          <span>
                            {q.index === -1 ? (activeHeight && quality === -1 ? `Auto (${activeHeight}p)` : "Auto") : `${q.height}p`}
                            {q.height >= 720 && <span className="ml-1.5 rounded bg-[#BB8B57]/25 px-1 text-[9.5px] font-bold text-[#d9b48a]">HD</span>}
                          </span>
                          {quality === q.index && <span className="size-1.5 rounded-full bg-[#BB8B57]" />}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
              <CtrlBtn label={fs === "none" ? "Fullscreen (f)" : "Exit fullscreen (f)"} onClick={() => void toggleFullscreen()}>
                {fs === "none" ? <Maximize className="size-5" /> : <Minimize className="size-5" />}
              </CtrlBtn>
            </div>
          </div>
        </div>
      )}

      {fs === "pseudo" && (
        <div className="pointer-events-none absolute inset-x-0 bottom-20 z-20 hidden justify-center portrait:flex">
          <span className="rounded-full bg-black/70 px-3 py-1 text-[11px] text-white/70">Rotate your phone for a bigger picture</span>
        </div>
      )}

      {phase.kind !== "ready" && (
        <Overlay>
          {phase.kind === "loading" && (
            <div className="flex items-center gap-2 text-sm text-white/60">
              <Spinner /> Loading lesson…
            </div>
          )}
          {phase.kind === "error" && (
            <Screen title="Playback problem" text={phase.message}>
              <Button variant="gold" onClick={() => fetchGrant({ startSec: posRef.current })}>Retry</Button>
            </Screen>
          )}
          {phase.kind === "denied" && <DeniedScreen code={phase.code} message={phase.message} courseSlug={courseSlug} here={here} />}
          {phase.kind === "kicked" && <KickScreen code={phase.code} message={phase.message} courseSlug={courseSlug} here={here} />}
          {phase.kind === "other-tab" && (
            <Screen title="Playing in another tab" text="Your lesson is playing in another tab or window. Only one can play at a time.">
              <Button variant="gold" onClick={playHere}>Play here instead</Button>
            </Screen>
          )}
          {phase.kind === "tampered" && (
            <Screen title="Playback paused" text="The viewer watermark was changed or hidden, so playback stopped. Reload the page to continue.">
              <Button variant="gold" onClick={() => window.location.reload()}>Reload</Button>
            </Screen>
          )}
          {phase.kind === "ended" && (
            <Screen title="Lesson complete ✓" text={nextHref ? "Nice work. Ready for the next one?" : "You've reached the end of this course's lessons."}>
              <div className="flex flex-wrap justify-center gap-2">
                <Button variant="ghost" onClick={replay}>Replay</Button>
                {nextHref ? (
                  <Link href={nextHref} className="inline-flex h-10 items-center rounded-[14px] bg-[#83090E] px-4 text-sm font-medium text-white hover:opacity-90">
                    Next lesson →
                  </Link>
                ) : (
                  <Link href={`/courses/${courseSlug}`} className="inline-flex h-10 items-center rounded-[14px] border border-[#BB8B57]/70 px-4 text-sm text-white hover:bg-[#BB8B57]/10">
                    Back to course
                  </Link>
                )}
              </div>
            </Screen>
          )}
        </Overlay>
      )}
    </div>
  );
}

function CtrlBtn({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className="inline-flex size-9 items-center justify-center rounded-[10px] text-white/90 transition hover:bg-white/10 hover:text-white"
    >
      {children}
    </button>
  );
}

function Overlay({ children }: { children: React.ReactNode }) {
  return <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/85 p-5 backdrop-blur-sm">{children}</div>;
}

function Screen({ title, text, children }: { title: string; text: string; children?: React.ReactNode }) {
  return (
    <div className="max-w-sm text-center">
      <div className="font-[family-name:var(--font-playfair)] text-xl font-bold text-white sm:text-2xl">{title}</div>
      <p className="mx-auto mt-2 text-sm leading-relaxed text-white/65">{text}</p>
      {children && <div className="mt-5 flex justify-center">{children}</div>}
    </div>
  );
}

const linkBtn = "inline-flex h-10 items-center rounded-[14px] bg-[#83090E] px-4 text-sm font-medium text-white hover:opacity-90";

function KickScreen({ code, message, courseSlug, here }: { code: string; message: string; courseSlug: string; here: string }) {
  if (code === "SIGNED_IN_ELSEWHERE")
    return (
      <Screen title="Signed in on another device" text="Your account was signed in on another device. Each account can watch on one device at a time.">
        <a href={`/courses/login?next=${encodeURIComponent(here)}&reason=elsewhere`} className={linkBtn}>Sign in again</a>
      </Screen>
    );
  if (code === "EXPIRED")
    return (
      <Screen title="Your access has ended" text={`${message} Renew to keep watching. Your progress is saved.`}>
        <Link href={`/courses/${courseSlug}`} className={linkBtn}>Renew access</Link>
      </Screen>
    );
  if (code === "REVOKED") return <Screen title="Access removed" text="Your access to this course was removed. Please contact support." />;
  if (code === "LOCKED") return <Screen title="Account locked" text={message} />;
  if (code === "UNAVAILABLE")
    return (
      <Screen title="Lesson unavailable" text={message}>
        <Link href={`/courses/${courseSlug}`} className={linkBtn}>Back to course</Link>
      </Screen>
    );
  return (
    <Screen title="Signed out" text={message}>
      <a href={`/courses/login?next=${encodeURIComponent(here)}&reason=signedout`} className={linkBtn}>Sign in</a>
    </Screen>
  );
}

function DeniedScreen({ code, message, courseSlug, here }: { code: string; message: string; courseSlug: string; here: string }) {
  if (code === "SIGN_IN_REQUIRED" || code === "UNAUTHENTICATED")
    return (
      <Screen title="Sign in to watch" text={message}>
        <a href={loginHref(here)} className={linkBtn}>Sign in</a>
      </Screen>
    );
  if (code === "NOT_ENROLLED" || code === "EXPIRED")
    return (
      <Screen title={code === "EXPIRED" ? "Your access has ended" : "This lesson is locked"} text={message}>
        <Link href={`/courses/${courseSlug}`} className={linkBtn}>{code === "EXPIRED" ? "Renew access" : "See plans"}</Link>
      </Screen>
    );
  return (
    <Screen title="Not available" text={message}>
      <Link href={`/courses/${courseSlug}`} className={linkBtn}>Back to course</Link>
    </Screen>
  );
}
