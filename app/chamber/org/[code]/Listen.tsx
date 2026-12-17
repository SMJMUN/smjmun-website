"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Headphones, Radio, Square, Volume2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { Spinner } from "../../_components/ui";
import { daisFetch, toast, useNow } from "../../_lib/store";

interface Seg {
  id: number;
  mime: string;
  at: number;
  data: string;
}

/** Debug counters the e2e test reads. */
declare global {
  interface Window {
    __smjListen?: { received: number; decoded: number; failed: number; playedSec: number };
  }
}

const MAX_LAG = 9; // seconds queued ahead before we skip to live

/**
 * Organizer listen-in. Polls the room mic's few-second segments and plays them
 * back to back through Web Audio, a few seconds behind the room.
 */
export function Listen({ code, mic, onRequest, requested }: { code: string; mic: { on: boolean; by: string }; onRequest: () => void; requested: boolean }) {
  const [on, setOn] = useState(false);
  const [lag, setLag] = useState<number | null>(null);
  const [level, setLevel] = useState(0);
  const [vol, setVol] = useState(1);
  const [lastAt, setLastAt] = useState(0);
  const ctx = useRef<AudioContext | null>(null);
  const gain = useRef<GainNode | null>(null);
  const an = useRef<AnalyserNode | null>(null);
  const next = useRef(0);
  const after = useRef(0);
  const busy = useRef(false);

  const stop = useCallback(() => {
    setOn(false);
    void ctx.current?.close().catch(() => {});
    ctx.current = null;
    after.current = 0;
    setLag(null);
    setLevel(0);
  }, []);

  async function start() {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const c = new AC();
    await c.resume().catch(() => {});
    const g = c.createGain();
    const a = c.createAnalyser();
    a.fftSize = 256;
    g.connect(a);
    a.connect(c.destination);
    g.gain.value = vol;
    ctx.current = c;
    gain.current = g;
    an.current = a;
    next.current = 0;
    after.current = 0;
    window.__smjListen = { received: 0, decoded: 0, failed: 0, playedSec: 0 };
    setOn(true);
  }

  useEffect(() => {
    if (gain.current) gain.current.gain.value = vol;
  }, [vol]);

  // poll + schedule
  useEffect(() => {
    if (!on) return;
    let dead = false;
    const tick = async () => {
      if (busy.current || !ctx.current) return;
      busy.current = true;
      try {
        const r = await daisFetch<{ on: boolean; segments: Seg[]; now: number }>(`/api/dais/org/rooms/${code}/audio?after=${after.current}`);
        const c = ctx.current;
        if (dead || !c) return;
        for (const s of r.segments) {
          after.current = Math.max(after.current, s.id);
          window.__smjListen!.received++;
          setLastAt(Date.now());
          try {
            const bin = Uint8Array.from(atob(s.data), (ch) => ch.charCodeAt(0));
            const buf = await c.decodeAudioData(bin.buffer.slice(0));
            window.__smjListen!.decoded++;
            const t0 = c.currentTime + 0.12;
            if (next.current < t0) next.current = t0;
            if (next.current - c.currentTime > MAX_LAG) next.current = t0; // fell behind: jump to live
            const src = c.createBufferSource();
            src.buffer = buf;
            src.connect(gain.current!);
            src.start(next.current);
            next.current += buf.duration;
            window.__smjListen!.playedSec += buf.duration;
          } catch {
            window.__smjListen!.failed++;
          }
        }
        setLag(Math.max(0, next.current - c.currentTime));
      } catch (e) {
        if ((e as { status?: number }).status === 403) {
          toast((e as Error).message, "error");
          stop();
        }
      } finally {
        busy.current = false;
      }
    };
    void tick();
    const id = setInterval(() => void tick(), 1200);
    const meter = setInterval(() => {
      const a = an.current;
      if (!a) return;
      const b = new Uint8Array(a.frequencyBinCount);
      a.getByteTimeDomainData(b);
      let peak = 0;
      for (const v of b) peak = Math.max(peak, Math.abs(v - 128));
      setLevel(Math.min(1, peak / 50));
    }, 150);
    return () => {
      dead = true;
      clearInterval(id);
      clearInterval(meter);
    };
  }, [on, code, stop]);

  useEffect(() => () => void ctx.current?.close().catch(() => {}), []);

  const now = useNow();
  const quiet = on && mic.on && !!now && now - lastAt > 12_000;

  return (
    <div className="d-deck !p-4" data-testid="listen">
      <div className="flex items-center gap-2">
        <Headphones size={16} className="text-[var(--d-gold-2)]" />
        <span className="text-sm font-extrabold">Listen in</span>
        {mic.on ? <span className="d-onair ml-auto">On air</span> : <span className="ml-auto rounded-full bg-[var(--d-bg-2)] px-2 py-0.5 text-[10px] font-bold uppercase text-[var(--d-muted)]">Mic off</span>}
      </div>
      {!mic.on ? (
        <>
          <p className="mt-2 text-xs text-[var(--d-muted)]">The room mic is off. Chairs turn it on from their console (Room mic). You can ask them to; they’ll see your request as a banner.</p>
          <button onClick={onRequest} disabled={requested} className="d-btn d-btn-ink d-btn-sm mt-3 w-full" data-testid="mic-ask">
            <Radio size={13} /> {requested ? "Request sent — waiting for the chairs" : "Ask the chairs to turn on the mic"}
          </button>
        </>
      ) : (
        <>
          <p className="mt-1 text-xs text-[var(--d-muted)]">Streaming from {mic.by || "the chair"}’s laptop. Audio arrives a few seconds behind the room.</p>
          <div className="mt-3 flex items-center gap-3 rounded-2xl bg-[var(--d-side)] p-3 text-white">
            {on ? (
              <button onClick={stop} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--d-maroon)]" aria-label="Stop listening" data-testid="listen-stop"><Square size={15} fill="currentColor" /></button>
            ) : (
              <button onClick={() => void start()} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--d-gold)] text-[var(--d-ink)]" aria-label="Start listening" data-testid="listen-start"><Headphones size={18} /></button>
            )}
            <div className="min-w-0 flex-1">
              <div className="flex h-6 items-end gap-[3px]" aria-hidden>
                {Array.from({ length: 22 }, (_, i) => {
                  const h = on ? Math.max(0.12, Math.min(1, level * (0.55 + 0.45 * Math.sin(i * 1.7 + level * 9) ** 2))) : 0.12;
                  return <span key={i} className={cn("w-[3px] rounded-full transition-all duration-150", on ? "bg-[var(--d-gold)]" : "bg-white/20")} style={{ height: `${h * 100}%` }} />;
                })}
              </div>
              <div className="mt-1 text-[10px] text-white/60" data-testid="listen-status">
                {!on ? "Press to listen" : lag == null ? <span className="inline-flex items-center gap-1"><Spinner className="h-3 w-3" /> Connecting…</span> : quiet ? "Waiting for audio from the room…" : `Live · ${lag.toFixed(1)} s buffered`}
              </div>
            </div>
          </div>
          <label className="mt-3 flex items-center gap-2 text-xs text-[var(--d-muted)]">
            <Volume2 size={13} />
            <input type="range" min={0} max={2} step={0.05} value={vol} onChange={(e) => setVol(Number(e.target.value))} className="flex-1 accent-[var(--d-maroon)]" aria-label="Volume" />
          </label>
        </>
      )}
      <p className="mt-3 text-[10px] leading-relaxed text-[var(--d-muted)]">Only the Secretariat General can listen. The room sees an ON AIR badge while the mic is on, and audio isn’t stored: each piece is deleted after about a minute.</p>
    </div>
  );
}
