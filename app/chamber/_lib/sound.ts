"use client";

/** Synthesised wooden gavel knock (no audio files to download). */
let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  if (typeof window === "undefined") return null;
  try {
    ctx ??= new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

/** Browsers only allow audio after a user gesture: call once on first click. */
export function unlockAudio() {
  audio();
}

function knockAt(c: AudioContext, t: number, gain = 0.9) {
  // body: short low sine thump
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = "sine";
  o.frequency.setValueAtTime(180, t);
  o.frequency.exponentialRampToValueAtTime(70, t + 0.12);
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
  o.connect(g).connect(c.destination);
  o.start(t);
  o.stop(t + 0.18);
  // attack: filtered noise click
  const len = Math.floor(c.sampleRate * 0.03);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3;
  const n = c.createBufferSource();
  n.buffer = buf;
  const f = c.createBiquadFilter();
  f.type = "bandpass";
  f.frequency.value = 1400;
  f.Q.value = 0.8;
  const ng = c.createGain();
  ng.gain.value = gain * 0.8;
  n.connect(f).connect(ng).connect(c.destination);
  n.start(t);
}

export function knock(times = 1) {
  const c = audio();
  if (!c) return;
  const t = c.currentTime + 0.02;
  for (let i = 0; i < times; i++) knockAt(c, t + i * 0.22, i === times - 1 ? 1 : 0.8);
}
