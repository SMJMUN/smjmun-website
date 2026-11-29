"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { apply, EngineError, type Action } from "@/lib/dais/engine";
import { migrate } from "@/lib/dais/defaults";
import type { ChatMsg } from "@/lib/dais/chat";
import type { Actor, RoomState } from "@/lib/dais/types";

// ─── Seat token (per room, per browser) ───────────────────────────

export interface Seat {
  token: string;
  kind: "chair" | "delegate" | "advisor";
  name: string;
  chairId?: string;
  seat?: string;
  organizer?: boolean;
}

const KEY = (code: string) => `smj-dais:${code.toUpperCase()}`;

export function loadSeat(code: string): Seat | null {
  try {
    const raw = localStorage.getItem(KEY(code));
    return raw ? (JSON.parse(raw) as Seat) : null;
  } catch {
    return null;
  }
}
export function saveSeat(code: string, seat: Seat) {
  try {
    localStorage.setItem(KEY(code), JSON.stringify(seat));
  } catch {
    /* private mode */
  }
}
export function clearSeat(code: string) {
  try {
    localStorage.removeItem(KEY(code));
  } catch {
    /* ignore */
  }
}

function payloadOf(token: string): { m: string; k: Seat["kind"]; c?: string; s?: string; o?: 1 } | null {
  try {
    const body = token.split(".")[0].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(body));
  } catch {
    return null;
  }
}

export function actorFor(seat: Seat): Actor {
  const p = payloadOf(seat.token);
  if (!p) return { kind: "advisor", member: "" };
  if (p.k === "chair") return { kind: "chair", member: p.m, chair: p.c ?? "org", organizer: p.o === 1 };
  if (p.k === "delegate") return { kind: "delegate", member: p.m, seat: p.s ?? "" };
  return { kind: "advisor", member: p.m };
}

// ─── Server clock ─────────────────────────────────────────────────

let offset = 0; // serverNow - Date.now()
export const serverNow = () => Date.now() + offset;
export function syncClock(server: number, sentAt: number) {
  const rtt = Date.now() - sentAt;
  const est = server + rtt / 2 - Date.now();
  // smooth, but jump when far off
  offset = Math.abs(est - offset) > 2000 ? est : offset * 0.7 + est * 0.3;
}

// A shared 4 Hz clock so only timer components re-render.
const listeners = new Set<() => void>();
let tickNow = Date.now();
let ticking: ReturnType<typeof setInterval> | null = null;
function subscribe(cb: () => void) {
  listeners.add(cb);
  if (!ticking) {
    ticking = setInterval(() => {
      tickNow = serverNow();
      listeners.forEach((l) => l());
    }, 250);
  }
  return () => {
    listeners.delete(cb);
    if (!listeners.size && ticking) {
      clearInterval(ticking);
      ticking = null;
    }
  };
}
export function useNow() {
  return useSyncExternalStore(subscribe, () => tickNow, () => 0);
}

// ─── API ──────────────────────────────────────────────────────────

export class DaisApiError extends Error {
  constructor(public status: number, message: string, public code?: string, public body?: unknown) {
    super(message);
  }
}

export async function daisFetch<T>(path: string, init: RequestInit & { token?: string; json?: unknown } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (init.token) headers["x-dais-token"] = init.token;
  let body = init.body;
  if (init.json !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(init.json);
  }
  let res: Response;
  try {
    res = await fetch(path, { ...init, body, headers: { ...headers, ...(init.headers as object) }, cache: "no-store" });
  } catch {
    throw new DaisApiError(0, "Connection lost — retrying…");
  }
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    /* empty */
  }
  if (!res.ok) {
    const j = json as { error?: string; code?: string } | null;
    throw new DaisApiError(res.status, j?.error ?? `Request failed (${res.status})`, j?.code, json);
  }
  return json as T;
}

// ─── Room hook ────────────────────────────────────────────────────

type Listener = (msg: string, kind?: "error" | "ok") => void;
let notify: Listener = () => {};
export function setNotifier(fn: Listener) {
  notify = fn;
}
export const toast = (m: string, kind: "error" | "ok" = "ok") => notify(m, kind);

export interface RoomApi {
  state: RoomState | null;
  version: number;
  seat: Seat;
  actor: Actor;
  online: boolean;
  msgs: ChatMsg[];
  dispatch: (a: Action | Action[]) => boolean;
  refresh: () => void;
  sendChat: (thread: string, body: string, extra?: { gif?: string; fileId?: string; fileName?: string }) => Promise<void>;
  error: string | null;
  /** actions have been waiting for the server for more than ~1.5 s */
  syncing: boolean;
}

export function useRoom(code: string, seat: Seat): RoomApi {
  const actor = useMemo(() => actorFor(seat), [seat]);
  const [state, setState] = useState<RoomState | null>(null);
  const [version, setVersion] = useState(-1);
  const [online, setOnline] = useState(true);
  const [msgs, setMsgs] = useState<ChatMsg[]>([]);
  const [error, setError] = useState<string | null>(null);
  const base = useRef<{ state: RoomState | null; v: number }>({ state: null, v: -1 });
  const pending = useRef<Action[]>([]); // not yet sent
  const inflight = useRef<Action[]>([]); // sent, awaiting response
  const [syncing, setSyncing] = useState(false);
  const syncTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const markSynced = useCallback(() => {
    if (pending.current.length || inflight.current.length) return;
    if (syncTimer.current) clearTimeout(syncTimer.current);
    syncTimer.current = null;
    setSyncing(false);
  }, []);

  const lastChat = useRef(0);
  const sending = useRef(false);
  const stateRef = useRef<RoomState | null>(null);

  const optimistic = actor.kind === "chair";

  const recompute = useCallback(() => {
    let s = base.current.state;
    if (s && optimistic) {
      for (const a of [...inflight.current, ...pending.current]) {
        try {
          s = apply(s, a, { now: typeof a.t === "number" ? a.t : serverNow(), actor });
        } catch {
          /* the server will report it */
        }
      }
    }
    stateRef.current = s;
    setState(s);
    setVersion(base.current.v);
  }, [actor, optimistic]);

  const acceptServer = useCallback(
    (s: RoomState, v: number) => {
      if (v < base.current.v) return;
      base.current = { state: migrate(s), v };
      recompute();
    },
    [recompute]
  );

  const flush = useCallback(async () => {
    if (sending.current || !pending.current.length) return;
    sending.current = true;
    inflight.current = pending.current.splice(0, 50);
    const sentAt = Date.now();
    try {
      const res = await daisFetch<{ v: number; now: number; state: RoomState }>(`/api/dais/r/${code}/act`, {
        method: "POST",
        token: seat.token,
        json: { actions: inflight.current },
        // keepalive: the request survives the chair closing or reloading the tab
        keepalive: true,
      });
      syncClock(res.now, sentAt);
      inflight.current = [];
      acceptServer(res.state, res.v);
      setOnline(true);
      markSynced();
    } catch (e) {
      const err = e as DaisApiError;
      inflight.current = [];
      const body = err.body as { state?: RoomState; v?: number } | undefined;
      if (body?.state && typeof body.v === "number") acceptServer(body.state, body.v);
      else recompute();
      if (err.status === 0) setOnline(false);
      if (err.status === 401) setError(err.message);
      toast(err.message, "error");
      markSynced();
    } finally {
      sending.current = false;
      if (pending.current.length) void flush();
    }
  }, [acceptServer, code, recompute, seat.token, markSynced]);

  const dispatch = useCallback(
    (a: Action | Action[]) => {
      // Stamp each action with the moment the chair acted (server clock), so a
      // timer started while earlier requests are still in flight starts *now*,
      // not when the request reaches the server.
      const at = Math.round(serverNow());
      const list = (Array.isArray(a) ? a : [a]).map((x) => ({ ...x, t: at }));
      if (optimistic && stateRef.current) {
        // validate locally first so the chair gets instant feedback
        let s = stateRef.current;
        for (const x of list) {
          try {
            s = apply(s, x, { now: at, actor });
          } catch (e) {
            if (e instanceof EngineError) {
              toast(e.message, "error");
              return false;
            }
            throw e;
          }
        }
        stateRef.current = s;
        setState(s);
      }
      pending.current.push(...list);
      if (!syncTimer.current) syncTimer.current = setTimeout(() => (pending.current.length || inflight.current.length) && setSyncing(true), 3000);
      void flush();
      return true;
    },
    [actor, flush, optimistic]
  );

  const poll = useCallback(async () => {
    if (sending.current || pending.current.length) return;
    const sentAt = Date.now();
    try {
      const res = await daisFetch<{ v: number; now: number; state?: RoomState; msgs?: ChatMsg[]; c?: number }>(
        `/api/dais/r/${code}/state?v=${base.current.v}&c=${lastChat.current}`,
        { token: seat.token }
      );
      syncClock(res.now, sentAt);
      setOnline(true);
      if (res.state && !sending.current && !pending.current.length) acceptServer(res.state, res.v);
      if (res.msgs?.length) {
        setMsgs((old) => {
          const seen = new Set(old.map((m) => m.id));
          const add = res.msgs!.filter((m) => !seen.has(m.id));
          return add.length ? [...old.filter((m) => m.id > 0), ...add].slice(-1000) : old.filter((m) => m.id > 0 || Date.now() - m.at < 15000);
        });
      }
      if (typeof res.c === "number") lastChat.current = res.c;
    } catch (e) {
      const err = e as DaisApiError;
      if (err.status === 0 || err.status >= 500) setOnline(false);
      if (err.status === 401 || err.status === 404) setError(err.message);
    }
  }, [acceptServer, code, seat.token]);

  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const loop = async () => {
      await poll();
      if (stop) return;
      const hidden = typeof document !== "undefined" && document.hidden;
      const ms = hidden ? 5000 : seat.kind === "chair" ? 1000 : 1500;
      timer = setTimeout(loop, ms);
    };
    void loop();
    const onVis = () => {
      if (!document.hidden) void poll();
    };
    document.addEventListener("visibilitychange", onVis);
    // Last chance for queued actions when the tab closes or reloads.
    const onHide = () => {
      if (!pending.current.length) return;
      const actions = pending.current.splice(0, 50);
      try {
        void fetch(`/api/dais/r/${code}/act`, {
          method: "POST",
          keepalive: true,
          headers: { "content-type": "application/json", "x-dais-token": seat.token },
          body: JSON.stringify({ actions }),
        });
      } catch {
        /* nothing more we can do */
      }
    };
    window.addEventListener("pagehide", onHide);
    return () => {
      stop = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("pagehide", onHide);
    };
  }, [poll, seat.kind, code, seat.token]);

  const sendChat = useCallback(
    async (thread: string, body: string, extra: { gif?: string; fileId?: string; fileName?: string } = {}) => {
      const key = actor.kind === "chair" ? `c:${actor.chair}` : actor.kind === "delegate" ? `s:${actor.seat}` : "";
      const temp: ChatMsg = { id: -Date.now(), thread, fromKey: key, fromName: seat.name, body, gif: extra.gif ?? null, fileId: extra.fileId ?? null, fileName: extra.fileName ?? null, at: Date.now() };
      setMsgs((m) => [...m, temp]);
      try {
        await daisFetch(`/api/dais/r/${code}/chat`, { method: "POST", token: seat.token, json: { thread, body, ...extra } });
        void poll();
      } catch (e) {
        setMsgs((m) => m.filter((x) => x.id !== temp.id));
        toast((e as Error).message, "error");
      }
    },
    [actor, code, poll, seat.name, seat.token]
  );

  return { state, version, seat, actor, online, msgs, dispatch, refresh: () => void poll(), sendChat, error, syncing };
}

