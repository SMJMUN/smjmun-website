"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "../../_components/ui";
import type { Live } from "../../_components/types";

const FAST_MS = 2000;
const SLOW_MS = 10000; // background tab

/**
 * Polls the committee live state. Uses ?since=<version> so unchanged
 * polls are tiny; tracks the server clock offset so timers render
 * correctly even when the device clock is wrong.
 */
export function useLive(committeeId: string) {
  const [state, setState] = useState<Live | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const offset = useRef(0);
  const version = useRef<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inflight = useRef(false);

  const fetchNow = useCallback(
    async (force = false) => {
      if (inflight.current) return;
      inflight.current = true;
      const sentAt = Date.now();
      try {
        const qs = !force && version.current !== null ? `?since=${version.current}` : "";
        const r = await api<Live | { unchanged: true; version: number; serverNow: string }>(`/api/session/committees/${committeeId}${qs}`);
        const rtt = Date.now() - sentAt;
        offset.current = new Date(r.serverNow).getTime() + rtt / 2 - Date.now();
        if (!("unchanged" in r)) {
          version.current = r.version;
          setState(r);
        }
        setOffline(false);
        setError(null);
      } catch (e) {
        if (e instanceof ApiError && (e.status === 404 || e.status === 403)) {
          setFatal(e.message);
        } else {
          setOffline(true);
          setError(e instanceof Error ? e.message : "Connection problem");
        }
      } finally {
        inflight.current = false;
      }
    },
    [committeeId]
  );

  useEffect(() => {
    let stopped = false;
    const loop = async () => {
      await fetchNow();
      if (stopped) return;
      timer.current = setTimeout(loop, document.hidden ? SLOW_MS : FAST_MS);
    };
    loop();
    const onVis = () => {
      if (!document.hidden) fetchNow();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      stopped = true;
      if (timer.current) clearTimeout(timer.current);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [fetchNow]);

  /** Refresh immediately after a mutation. */
  const refresh = useCallback(() => fetchNow(true), [fetchNow]);
  const serverNow = useCallback(() => Date.now() + offset.current, []);

  /** Apply a state returned directly by an action (saves a round trip). */
  const apply = useCallback((next: Live) => {
    if (version.current !== null && next.version < version.current) return; // stale
    offset.current = new Date(next.serverNow).getTime() - Date.now();
    version.current = next.version;
    setState(next);
  }, []);

  return { state, error, fatal, offline, refresh, serverNow, apply };
}

/** Re-render every `ms` while mounted (for ticking clocks). */
export function useTick(ms = 250) {
  const [, setN] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setN((n) => n + 1), ms);
    return () => clearInterval(id);
  }, [ms]);
}

export type TimerData = NonNullable<Live["timers"]["SPEAKER"]>;

export function remainingOf(t: TimerData | null, serverNow: number) {
  if (!t) return null;
  const elapsed = t.accumulatedMs + (t.running && t.startedAt ? serverNow - new Date(t.startedAt).getTime() : 0);
  return { remaining: t.durationMs - elapsed, elapsed, duration: t.durationMs, running: t.running };
}
