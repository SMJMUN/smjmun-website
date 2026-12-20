"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Disc } from "lucide-react";
import { cn } from "@/lib/utils";
import { useR } from "../ctx";

/**
 * Full-session recording, saved to Google Drive.
 *
 * One continuous MediaRecorder on the chair's laptop; every ~8 s a piece goes
 * to the server, which joins the pieces and files them under
 * smjmun / <conference> / <committee> / Day N when the recording stops
 * (or, if the laptop disappears, a few minutes later).
 *
 * While it runs, delegates' and advisors' devices show a red REC badge
 * (state.rec, written by the server) and a notice. The chair's console shows
 * nothing (the owner's choice); the Secretariat General's desk shows whether each
 * live room is recording and whether each file reached Drive.
 */

const SLICE_MS = 8000;

function pickMime(): string {
  if (typeof MediaRecorder === "undefined") return "";
  for (const m of ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4", "audio/webm"]) if (MediaRecorder.isTypeSupported(m)) return m;
  return "";
}

type RecStatus = { code: string | null; live: boolean; level: number; sent: number; secs: number; error: string | null; saving: boolean; saved: string | null };
const IDLE: RecStatus = { code: null, live: false, level: 0, sent: 0, secs: 0, error: null, saving: false, saved: null };

class Recorder {
  status: RecStatus = IDLE;
  private listeners = new Set<() => void>();
  private stream: MediaStream | null = null;
  private rec: MediaRecorder | null = null;
  private meter: ReturnType<typeof setInterval> | null = null;
  private clock: ReturnType<typeof setInterval> | null = null;
  private ctx: AudioContext | null = null;
  private token = "";
  private id = "";
  private seq = 0;
  private queue: Promise<void> = Promise.resolve();
  private t0 = 0;
  private maxSecs = 4 * 3600;
  private cap: ReturnType<typeof setTimeout> | null = null;

  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => this.listeners.delete(fn); };
  get = () => this.status;
  private set(p: Partial<RecStatus>) { this.status = { ...this.status, ...p }; this.listeners.forEach((f) => f()); }

  private async call(code: string, init: RequestInit, qs = "") {
    const r = await fetch(`/api/dais/r/${code}/recording${qs}`, { ...init, headers: { "x-dais-token": this.token, ...(init.headers as Record<string, string>) } });
    const j = (await r.json().catch(() => ({}))) as { error?: string; id?: string; ok?: boolean; stop?: boolean };
    if (!r.ok) throw new Error(j.error ?? `Request failed (${r.status})`);
    return j;
  }

  async start(code: string, token: string) {
    if (this.status.live) return;
    const mime = pickMime();
    if (!mime || !navigator.mediaDevices?.getUserMedia) throw new Error("This browser cannot record audio. Use Chrome, Edge or Safari on the chair's laptop.");
    this.token = token;
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    try {
      const j = await this.call(code, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "start", mime }) });
      this.id = j.id!;
      this.maxSecs = (j as { maxSecs?: number }).maxSecs ?? 4 * 3600;
    } catch (e) {
      stream.getTracks().forEach((t) => t.stop());
      throw e;
    }
    this.stream = stream;
    this.seq = 0;
    this.queue = Promise.resolve();
    this.t0 = Date.now();
    this.set({ code, live: true, sent: 0, secs: 0, error: null, saving: false, saved: null });
    // Forgotten recordings close themselves and are saved to Drive.
    this.cap = setTimeout(() => void this.stop(), this.maxSecs * 1000);
    this.clock = setInterval(() => this.set({ secs: Math.floor((Date.now() - this.t0) / 1000) }), 1000);
    try {
      this.ctx = new AudioContext();
      const an = this.ctx.createAnalyser();
      an.fftSize = 256;
      this.ctx.createMediaStreamSource(stream).connect(an);
      const buf = new Uint8Array(an.frequencyBinCount);
      this.meter = setInterval(() => {
        an.getByteTimeDomainData(buf);
        let peak = 0;
        for (const v of buf) peak = Math.max(peak, Math.abs(v - 128));
        this.set({ level: Math.min(1, peak / 64) });
      }, 200);
    } catch { /* meter is optional */ }
    const rec = new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 32000 });
    rec.ondataavailable = (e) => { if (e.data.size) this.send(code, e.data); };
    rec.start(SLICE_MS);
    this.rec = rec;
  }

  /** Pieces go one at a time, in order; a failed piece is retried a few times. */
  private send(code: string, blob: Blob) {
    const seq = this.seq++;
    this.queue = this.queue.then(async () => {
      for (let i = 0; i < 5; i++) {
        try {
          const j = await this.call(code, { method: "PUT", headers: { "content-type": "application/octet-stream" }, body: blob }, `?id=${this.id}&seq=${seq}`);
          this.set({ sent: this.status.sent + 1, error: null });
          if (j.stop) void this.stop(); // the session ended while no console was watching
          return;
        } catch (e) {
          this.set({ error: "Connection trouble, retrying…" });
          if (/already ended/i.test((e as Error).message)) return void this.stop(); // never leave the microphone on
          await new Promise((r) => setTimeout(r, 2000 * (i + 1)));
        }
      }
      this.set({ error: "Could not upload part of the recording." });
    });
  }

  async stop() {
    const code = this.status.code, rec = this.rec;
    if (!this.status.live || !code) return;
    if (this.clock) clearInterval(this.clock);
    if (this.cap) clearTimeout(this.cap);
    this.cap = null;
    if (this.meter) clearInterval(this.meter);
    this.clock = this.meter = null;
    this.set({ live: false, level: 0, saving: true });
    await new Promise<void>((done) => {
      if (!rec || rec.state === "inactive") return done();
      rec.addEventListener("stop", () => done(), { once: true });
      try { rec.stop(); } catch { done(); }
    });
    this.stream?.getTracks().forEach((t) => t.stop());
    void this.ctx?.close().catch(() => {});
    this.stream = null; this.rec = null; this.ctx = null;
    try {
      await this.queue;
      const j = await this.call(code, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "stop", id: this.id }) });
      if (!j.ok) throw new Error(j.error ?? "Drive did not confirm the file.");
      this.set({ saving: false, saved: "Saved to Google Drive", error: null });
    } catch (e) {
      // kept on the server and retried there; the desk's Recordings list shows it
      this.set({ saving: false, error: (e as Error).message });
    }
  }
}

const recorder = typeof window !== "undefined" ? new Recorder() : null;
const SERVER = IDLE;
export function useRecStatus(): RecStatus {
  return useSyncExternalStore(recorder?.subscribe ?? (() => () => {}), recorder?.get ?? (() => SERVER), () => SERVER);
}

/** Closing the console while recording asks first; the recording itself is saved either way. */
export function RecSync() {
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => { if (recorder?.status.live) { e.preventDefault(); e.returnValue = ""; } };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, []);
  return null;
}

const RETRY_MS = 60_000;

/**
 * Starts the recording by itself when the session begins (the browser asks for
 * the microphone) and saves it when the session ends. One that stops while the
 * session goes on (a new day, the time limit) is followed by a new one. If it cannot start it tries again every
 * minute, unless the microphone was refused.
 */
export function AutoRecord() {
  const { code, seat, state, actor } = useR();
  const st = useRecStatus();
  const [attempt, setAttempt] = useState(0);
  const tried = useRef(-1);
  const retry = useRef<ReturnType<typeof setTimeout> | null>(null);
  const day = useRef(state.day);
  const isChair = actor.kind === "chair";
  const active = state.phase === "rollcall" || state.phase === "live";
  const mine = st.live && st.code === code;

  async function begin() {
    try {
      const r = await fetch(`/api/dais/r/${code}/recording`, { headers: { "x-dais-token": seat.token } });
      const j = (await r.json().catch(() => ({}))) as { enabled?: boolean; active?: boolean; error?: string };
      if (!r.ok) throw new Error(j.error ?? "Could not check the recording.");
      if (j.active) return; // another chair's laptop is already recording this room
      if (!j.enabled) throw new Error("Google Drive is not connected.");
      await recorder!.start(code, seat.token);
    } catch (e) {
      console.warn("session recording did not start:", (e as Error).message);
      if ((e as Error).name !== "NotAllowedError") retry.current = setTimeout(() => setAttempt((n) => n + 1), RETRY_MS);
    }
  }
  useEffect(() => () => { if (retry.current) clearTimeout(retry.current); }, []);

  // once a recording ran, or the session ended, the next start is a fresh one
  useEffect(() => {
    if (mine || !active) tried.current = -1;
  }, [mine, active]);

  useEffect(() => {
    if (!isChair || !active || tried.current === attempt || st.live || st.saving) return;
    tried.current = attempt;
    void begin();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isChair, active, attempt, st.live, st.saving]);

  // a new conference day gets its own file in its own Day folder (the effect above starts it)
  useEffect(() => {
    if (day.current === state.day) return;
    day.current = state.day;
    if (recorder?.status.live && recorder.status.code === code) void recorder.stop();
  }, [state.day, code]);

  // the session is over: finish and save
  useEffect(() => {
    if (state.phase === "ended" && mine) void recorder!.stop();
  }, [state.phase, mine]);

  return null;
}

/** Red REC badge for delegates' and advisors' devices. */
export function RecBadge({ className }: { className?: string }) {
  const { state } = useR();
  if (!state.rec.on) return null;
  return <span className={cn("d-onair", className)} title="This session’s audio is being recorded for the SMJMUN Secretariat" data-testid="rec-badge">Rec</span>;
}

/** Tells delegates and advisors, once per device and room, that the session is recorded. */
export function RecNotice() {
  const { state, code } = useR();
  const key = `smj-dais:rec-seen:${code}`;
  const [seen, setSeen] = useState(() => {
    try { return !!localStorage.getItem(key); } catch { return false; }
  });
  if (!state.rec.on || seen) return null;
  return (
    <div role="status" data-testid="rec-notice" className="flex items-center gap-2.5 bg-[var(--d-ink)] px-4 py-2.5 text-xs text-white">
      <Disc size={16} className="shrink-0 text-[#ff6b6b]" />
      <span className="min-w-0 flex-1"><b>The audio of this session is being recorded</b> and kept by the SMJMUN Secretariat. Speak to your Executive Board if you have a concern.</span>
      <button
        className="shrink-0 rounded-md bg-white px-2 py-1 text-[10px] font-bold text-[var(--d-ink)]"
        onClick={() => { setSeen(true); try { localStorage.setItem(key, "1"); } catch { /* ignore */ } }}
      >
        OK
      </button>
    </div>
  );
}
