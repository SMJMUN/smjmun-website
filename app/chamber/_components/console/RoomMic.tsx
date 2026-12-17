"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Mic, MicOff, Radio } from "lucide-react";
import { cn } from "@/lib/utils";
import { Modal } from "../ui";
import { useR } from "../ctx";
import { toast } from "../../_lib/store";

/**
 * Room mic for organizer listen-in.
 *
 * The chair's laptop records the committee room in short, self-contained
 * segments (a fresh MediaRecorder every few seconds, overlapping by a moment
 * so nothing is lost) and uploads each one. Organizers poll the segments and
 * play them back to back. Plain HTTP, so it works on Vercel without a media
 * server; delay is a few seconds.
 *
 * It is never hidden: a chair turns it on, the console shows ON AIR, and the
 * delegates' screens show it too.
 */

const SEGMENT_MS = 3000;

function pickMime(): string {
  if (typeof MediaRecorder === "undefined") return "";
  for (const m of ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4", "audio/webm"]) {
    if (MediaRecorder.isTypeSupported(m)) return m;
  }
  return "";
}

type MicStatus = { code: string | null; live: boolean; level: number; sent: number; error: string | null };

/** One streamer per browser tab. */
class Streamer {
  status: MicStatus = { code: null, live: false, level: 0, sent: 0, error: null };
  private listeners = new Set<() => void>();
  private stream: MediaStream | null = null;
  private rec: MediaRecorder | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private meter: ReturnType<typeof setInterval> | null = null;
  private ctx: AudioContext | null = null;
  private token = "";
  private mime = "";

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  get = () => this.status;
  private set(p: Partial<MicStatus>) {
    this.status = { ...this.status, ...p };
    this.listeners.forEach((f) => f());
  }

  async start(code: string, token: string) {
    if (this.status.live) return;
    this.mime = pickMime();
    if (!this.mime || !navigator.mediaDevices?.getUserMedia) throw new Error("This browser cannot record audio. Use Chrome, Edge or Safari on the chair's laptop.");
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    this.token = token;
    this.set({ code, live: true, sent: 0, error: null });
    // level meter so the chair can see the mic is picking up the room
    try {
      this.ctx = new AudioContext();
      const an = this.ctx.createAnalyser();
      an.fftSize = 256;
      this.ctx.createMediaStreamSource(this.stream).connect(an);
      const buf = new Uint8Array(an.frequencyBinCount);
      this.meter = setInterval(() => {
        an.getByteTimeDomainData(buf);
        let peak = 0;
        for (const v of buf) peak = Math.max(peak, Math.abs(v - 128));
        this.set({ level: Math.min(1, peak / 64) });
      }, 200);
    } catch {
      /* meter is optional */
    }
    this.next();
    this.timer = setInterval(() => this.next(), SEGMENT_MS);
  }

  /** Start the next segment's recorder, then close the previous one. */
  private next() {
    if (!this.stream) return;
    const prev = this.rec;
    const rec = new MediaRecorder(this.stream, { mimeType: this.mime, audioBitsPerSecond: 32000 });
    const parts: Blob[] = [];
    rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
    rec.onstop = () => {
      const blob = new Blob(parts, { type: this.mime.split(";")[0] });
      if (blob.size > 200) void this.upload(blob);
    };
    rec.start();
    this.rec = rec;
    if (prev && prev.state !== "inactive") prev.stop();
  }

  private async upload(blob: Blob) {
    const code = this.status.code;
    if (!code) return;
    try {
      const r = await fetch(`/api/dais/r/${code}/audio`, { method: "POST", headers: { "content-type": blob.type, "x-dais-token": this.token }, body: blob });
      if (r.ok) this.set({ sent: this.status.sent + 1, error: null });
      else {
        const j = (await r.json().catch(() => ({}))) as { error?: string };
        if (r.status === 400 && /mic is off/i.test(j.error ?? "")) this.stop();
        else this.set({ error: j.error ?? `Upload failed (${r.status})` });
      }
    } catch {
      this.set({ error: "Connection lost — retrying" });
    }
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    if (this.meter) clearInterval(this.meter);
    this.timer = this.meter = null;
    try {
      if (this.rec && this.rec.state !== "inactive") this.rec.stop();
    } catch {
      /* ignore */
    }
    this.stream?.getTracks().forEach((t) => t.stop());
    void this.ctx?.close().catch(() => {});
    this.stream = null;
    this.rec = null;
    this.ctx = null;
    this.set({ live: false, level: 0, code: null });
  }
}

const streamer = typeof window !== "undefined" ? new Streamer() : null;
const SERVER: MicStatus = { code: null, live: false, level: 0, sent: 0, error: null };

export function useMicStatus(): MicStatus {
  return useSyncExternalStore(streamer?.subscribe ?? (() => () => {}), streamer?.get ?? (() => SERVER), () => SERVER);
}

/** Keeps the local recorder in step with the room: stops when anyone turns the mic off. */
export function MicSync() {
  const { state, code } = useR();
  const st = useMicStatus();
  // Only react to the room mic going from on → off (another chair or an
  // organizer turned it off). While this laptop is still starting up, the room
  // has not been told yet, so "local on, room off" is expected for a moment.
  const wasOn = useRef(state.mic.on);
  useEffect(() => {
    if (wasOn.current && !state.mic.on && st.live && st.code === code) streamer?.stop();
    wasOn.current = state.mic.on;
  }, [state.mic.on, st.live, st.code, code]);
  useEffect(() => () => {
    // leaving the console: stop recording and tell the room
    if (streamer?.status.live) streamer.stop();
  }, []);
  return null;
}

async function turnOn(code: string, token: string, dispatch: (a: { type: string }) => boolean) {
  try {
    await streamer!.start(code, token);
    if (!dispatch({ type: "mic.on" })) streamer!.stop();
  } catch (e) {
    const msg = (e as Error).name === "NotAllowedError" ? "Microphone permission was blocked. Allow it in the browser's address bar and try again." : (e as Error).message;
    toast(msg, "error");
  }
}

/** Header button: shows ON AIR while streaming, opens the consent dialog otherwise. */
export function MicButton() {
  const { state, code, seat, dispatch, actor } = useR();
  const st = useMicStatus();
  const [ask, setAsk] = useState(false);
  if (actor.kind !== "chair") return null;
  const here = st.live && st.code === code;
  const elsewhere = state.mic.on && !here;
  return (
    <>
      <button
        type="button"
        onClick={() => setAsk(true)}
        className={cn("d-tool d-tool-sm", (here || elsewhere) && "!bg-[var(--d-maroon)] !text-white")}
        aria-label={here ? "Room mic is on air" : "Room mic"}
        title={here ? "Room mic is on air for the Secretariat General" : elsewhere ? `Room mic is on from ${state.mic.by}'s device` : "Share the room's audio with the Secretariat General"}
        data-testid="mic-button"
      >
        {here || elsewhere ? <Radio size={14} /> : <Mic size={14} />}
        <span className="hidden lg:inline">{here || elsewhere ? "On air" : "Room mic"}</span>
        {here && <Level v={st.level} />}
      </button>
      <Modal open={ask} onClose={() => setAsk(false)} title="Room mic" className="max-w-md">
        <div className="space-y-3 p-5 text-sm" data-testid="mic-dialog">
          {here ? (
            <>
              <p>This laptop is sharing the committee room’s audio with the Secretariat General.</p>
              <div className="flex items-center gap-2 rounded-xl bg-[var(--d-bg-2)] p-3 text-xs">
                <span className="d-onair">On air</span>
                <span>{st.sent} segment{st.sent === 1 ? "" : "s"} sent</span>
                <Level v={st.level} wide />
              </div>
              {st.error && <p className="text-xs font-semibold text-[var(--d-maroon)]">{st.error}</p>}
              <button className="d-btn d-btn-maroon w-full" data-testid="mic-off" onClick={() => { streamer?.stop(); dispatch({ type: "mic.off" }); setAsk(false); }}>
                <MicOff size={14} /> Turn the room mic off
              </button>
            </>
          ) : elsewhere ? (
            <>
              <p>The room mic is on from <b>{state.mic.by}</b>’s device.</p>
              <div className="grid grid-cols-2 gap-2">
                <button className="d-btn d-btn-ghost" onClick={() => { dispatch({ type: "mic.off" }); setAsk(false); }}><MicOff size={14} /> Turn it off</button>
                <button className="d-btn d-btn-ink" onClick={() => { void turnOn(code, seat.token, dispatch); setAsk(false); }}><Mic size={14} /> Use this laptop</button>
              </div>
            </>
          ) : (
            <>
              <p>Share this committee room’s audio with the <b>Secretariat General</b> so they can listen in from the Secretariat General desk.</p>
              <ul className="list-disc space-y-1 pl-5 text-xs text-[var(--d-muted)]">
                <li>Only the Secretariat General can listen. Delegates and other committees cannot.</li>
                <li>Everyone in the room sees an <b>ON AIR</b> badge on the console and on their devices while it’s on.</li>
                <li>Audio is not recorded: each few-second piece is deleted after about a minute.</li>
                <li>Keep this tab open. Closing it or turning the mic off stops sharing at once.</li>
              </ul>
              <button className="d-btn d-btn-maroon w-full" data-testid="mic-on" onClick={() => { void turnOn(code, seat.token, dispatch); setAsk(false); }}>
                <Mic size={14} /> Turn on the room mic
              </button>
            </>
          )}
        </div>
      </Modal>
    </>
  );
}

function Level({ v, wide }: { v: number; wide?: boolean }) {
  const bars = wide ? 10 : 4;
  return (
    <span className="ml-auto inline-flex items-end gap-[2px]" aria-hidden>
      {Array.from({ length: bars }, (_, i) => (
        <span key={i} className={cn("w-[3px] rounded-full transition-all", v * bars > i ? "bg-current" : "bg-current/25")} style={{ height: 4 + i * (wide ? 1.2 : 2), opacity: v * bars > i ? 1 : 0.3 }} />
      ))}
    </span>
  );
}

/** Banner on the chairs' console when an organizer asks to listen. */
export function MicRequestBanner() {
  const { state, code, seat, dispatch, actor } = useR();
  const req = state.mic.req;
  if (actor.kind !== "chair" || !req || state.mic.on) return null;
  return (
    <div className="relative z-10 flex flex-wrap items-center justify-center gap-2 bg-[var(--d-ink)] px-4 py-2 text-xs text-white" data-testid="mic-request">
      <Radio size={14} className="text-[var(--d-gold)]" />
      <span>{req.by && req.by !== "Secretariat General" ? <><b>{req.by}</b> (Secretariat General)</> : <b>The Secretariat General</b>} asked to listen to this committee.</span>
      <button className="d-btn d-btn-maroon d-btn-sm" onClick={() => void turnOn(code, seat.token, dispatch)} data-testid="mic-accept"><Mic size={12} /> Turn on room mic</button>
      <button className="d-btn d-btn-sm border border-white/20 text-white/80" onClick={() => dispatch({ type: "mic.decline" })}>Not now</button>
    </div>
  );
}

/** Small badge for delegates' devices and the projector view. */
export function OnAirBadge({ className }: { className?: string }) {
  const { state } = useR();
  if (!state.mic.on) return null;
  return <span className={cn("d-onair", className)} title="The room’s audio is shared with the Secretariat General">On air</span>;
}
