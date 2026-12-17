"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Circle, CloudUpload, Square, FileText } from "lucide-react";
import { cn } from "@/lib/utils";
import { Modal } from "../ui";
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

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

export function RecordButton() {
  const { code, seat, state, actor } = useR();
  const st = useRecStatus();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  if (actor.kind !== "chair") return null;
  const here = st.live && st.code === code;

  async function begin() {
    setBusy(true);
    try {
      await recorder!.start(code, seat.token);
      setOpen(false);
    } catch (e) {
      const msg = (e as Error).name === "NotAllowedError" ? "Microphone permission was blocked. Allow it in the browser's address bar and try again." : (e as Error).message;
      toast(msg, "error");
    } finally { setBusy(false); }
  }
  async function papers() {
    setBusy(true);
    try {
      const r = await fetch(`/api/dais/r/${code}/drive`, { method: "POST", headers: { "x-dais-token": seat.token } });
      const j = (await r.json()) as { error?: string; saved?: number; already?: number; failed?: string[] };
      if (!r.ok) throw new Error(j.error ?? "Could not save papers.");
      toast(j.failed?.length ? `Saved ${j.saved}, ${j.failed.length} failed` : j.saved ? `${j.saved} paper${j.saved === 1 ? "" : "s"} saved to Drive` : "All papers were already in Drive", j.failed?.length ? "error" : "ok");
    } catch (e) { toast((e as Error).message, "error"); } finally { setBusy(false); }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn("d-tool d-tool-sm", (here || st.saving) && "!bg-[var(--d-maroon)] !text-white")}
        title={here ? "Recording this session to Google Drive" : "Record this session to Google Drive"}
        data-testid="rec-button"
      >
        {here ? <Circle size={12} className="animate-pulse fill-current" /> : <CloudUpload size={14} />}
        <span className="hidden lg:inline">{here ? `REC ${mmss(st.secs)}` : st.saving ? "Saving…" : "Record"}</span>
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="Record to Google Drive" className="max-w-md">
        <div className="space-y-3 p-5 text-sm" data-testid="rec-dialog">
          {here ? (
            <>
              <div className="flex items-center gap-2 rounded-xl bg-[var(--d-bg-2)] p-3 text-xs">
                <span className="d-onair">REC</span>
                <span>{mmss(st.secs)} · {st.sent} part{st.sent === 1 ? "" : "s"} uploaded</span>
              </div>
              {st.error && <p className="text-xs font-semibold text-[var(--d-maroon)]">{st.error}</p>}
              <button className="d-btn d-btn-maroon w-full" data-testid="rec-stop" onClick={() => { setOpen(false); void recorder!.stop(); }}>
                <Square size={14} /> Stop and save to Drive
              </button>
            </>
          ) : (
            <>
              <p>Records this committee room’s audio for <b>Day {state.day}</b> and files it in Google Drive:</p>
              <p className="rounded-xl bg-[var(--d-bg-2)] p-3 font-mono text-xs">smjmun / {state.event || "conference"} / {state.committee.short} / Day {state.day}</p>
              <ul className="list-disc space-y-1 pl-5 text-xs text-[var(--d-muted)]">
                <li>Everyone in the room should know the session is being recorded.</li>
                <li>The recording is saved to Drive when you stop. Keep this tab open until then.</li>
                <li>If you forget to stop it, it closes and saves by itself after 4 hours.</li>
                <li>Only the Secretariat General’s Drive holds the files.</li>
              </ul>
              {st.saved && <p className="text-xs font-semibold text-emerald-700">{st.saved}</p>}
              {st.error && <p className="text-xs font-semibold text-[var(--d-maroon)]">{st.error}</p>}
              <button className="d-btn d-btn-maroon w-full" data-testid="rec-start" disabled={busy || st.saving} onClick={() => void begin()}>
                <Circle size={14} className="fill-current" /> Start recording
              </button>
              <button className="d-btn d-btn-ghost w-full" data-testid="rec-papers" disabled={busy} onClick={() => void papers()}>
                <FileText size={14} /> Save papers to Drive (Day {state.day})
              </button>
            </>
          )}
        </div>
      </Modal>
    </>
  );
}
