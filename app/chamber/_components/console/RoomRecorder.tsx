"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { MicOff } from "lucide-react";
import { useR } from "../ctx";
import { toast } from "../../_lib/store";

/**
 * Full-session recording, saved to Google Drive.
 *
 * One continuous MediaRecorder on the chair's laptop; every ~8 s a piece goes
 * to the server, which joins the pieces and files them under
 * smjmun / <conference> / <committee> / Day N when the recording stops
 * (or, if the laptop disappears, a few minutes later).
 *
 * It is never hidden: the console shows a red REC badge and says so in the
 * dialog.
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
    const j = (await r.json().catch(() => ({}))) as { error?: string; id?: string; ok?: boolean };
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
    this.cap = setTimeout(() => {
      toast(`Recording reached the ${Math.round(this.maxSecs / 3600)}-hour limit and was saved to Drive. Start a new one if the session continues.`, "error");
      void this.stop();
    }, this.maxSecs * 1000);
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
          await this.call(code, { method: "PUT", headers: { "content-type": "application/octet-stream" }, body: blob }, `?id=${this.id}&seq=${seq}`);
          this.set({ sent: this.status.sent + 1, error: null });
          return;
        } catch (e) {
          this.set({ error: "Connection trouble, retrying…" });
          if (/already ended/i.test((e as Error).message)) return;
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
      void j;
      this.set({ saving: false, saved: "Saved to Google Drive", error: null });
    } catch (e) {
      this.set({ saving: false, error: `${(e as Error).message} — the recording is kept; stop again from a new session to retry.` });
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

/**
 * Starts the recording by itself when the session begins (the browser asks for
 * the microphone), restarts it into the new folder when the day changes, and
 * saves it when the session ends. It runs in the background; only when the
 * mic is not on does a small "Mic off" chip appear in the header.
 */
export function AutoRecord() {
  const { code, seat, state, actor } = useR();
  const st = useRecStatus();
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const tried = useRef(false);
  const day = useRef(state.day);
  const isChair = actor.kind === "chair";
  const active = state.phase === "rollcall" || state.phase === "live";
  const mine = st.live && st.code === code;

  async function begin(auto: boolean) {
    setBusy(true);
    try {
      if (auto) {
        const r = await fetch(`/api/dais/r/${code}/recording`, { headers: { "x-dais-token": seat.token } });
        const j = (await r.json().catch(() => ({}))) as { enabled?: boolean; active?: boolean; error?: string };
        if (!r.ok) throw new Error(j.error ?? "Could not check the recording.");
        if (j.active) return; // another chair's laptop is already recording this room
        if (!j.enabled) return; // Drive is not set up yet: nothing to record into, and nothing to nag about
      }
      await recorder!.start(code, seat.token);
      setProblem(null);
      if (auto) toast("This session is being recorded to Google Drive.", "ok");
    } catch (e) {
      setProblem((e as Error).name === "NotAllowedError" ? "The microphone is blocked, so this session is not being recorded. Allow it in the browser’s address bar." : (e as Error).message);
    } finally { setBusy(false); }
  }

  useEffect(() => {
    if (!isChair || !active || tried.current || st.live || st.saving) return;
    tried.current = true;
    void begin(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isChair, active, st.live, st.saving]);

  // a new conference day gets its own file in its own Day folder
  useEffect(() => {
    if (day.current === state.day) return;
    day.current = state.day;
    if (recorder?.status.live && recorder.status.code === code) void recorder.stop().then(() => begin(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.day]);

  // the session is over: finish and save
  useEffect(() => {
    if (state.phase === "ended" && mine) void recorder!.stop();
  }, [state.phase, mine]);

  if (!isChair || !active || mine || st.saving || !problem) return null;
  return (
    <button
      type="button"
      className="d-tool d-tool-sm !bg-[var(--d-maroon)] !text-white"
      disabled={busy}
      onClick={() => void begin(false)}
      title={`${problem} Click to start recording.`}
      data-testid="rec-problem"
    >
      <MicOff size={13} />
      <span className="hidden lg:inline">Mic off</span>
    </button>
  );
}
