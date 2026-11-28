"use client";

import { useState } from "react";
import { Button, Field, Input, Label } from "@/app/courses/_components/ui";
import { courseApi } from "../_components/api";

const REASONS: Record<string, string> = {
  elsewhere: "Your account was signed in on another device, so this one was signed out.",
  signedout: "You were signed out. Please sign in again.",
  "google-failed": "Google sign-in didn't go through. Please try again, or use an email code.",
  "google-cancelled": "Google sign-in was cancelled.",
  "google-off": "Google sign-in isn't available right now. Use an email code instead.",
  locked: "This account is temporarily locked because it was signed in on too many devices. Contact support if this is a mistake.",
};

function GoogleIcon() {
  return (
    <svg viewBox="0 0 48 48" className="size-5" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.2-.1-2.3-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.2-.1-2.3-.4-3.5z" />
    </svg>
  );
}

export function CoursesLogin({ next, reason, google }: { next: string; reason: string | null; google: boolean }) {
  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [devCode, setDevCode] = useState<string | null>(null);

  async function requestCode(e?: React.FormEvent) {
    e?.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await courseApi<{ message: string; devCode?: string }>("/api/courses/auth/request-code", { email });
      setInfo(r.message);
      setDevCode(r.devCode ?? null);
      if (r.devCode) setCode(r.devCode);
      setStep("code");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send the code.");
    } finally {
      setBusy(false);
    }
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await courseApi("/api/courses/auth/verify", { email, code });
      window.location.href = next;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not verify the code.");
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto grid max-w-5xl items-center gap-10 py-6 lg:min-h-[70vh] lg:grid-cols-2 lg:py-0">
      <div>
        <Label className="mb-4">SMJMUN · Courses</Label>
        <h1 className="mb-5 text-4xl leading-[1.05] text-ink sm:text-5xl lg:text-6xl">
          Pick up where
          <br />
          <span className="bg-gradient-to-r from-[#a57541] via-[#a57541] to-[#83090E] bg-clip-text italic text-transparent">you left off.</span>
        </h1>
        <p className="max-w-md text-[15px] leading-relaxed text-ink/70">
          Continue with Google, or sign in with your email and a 6-digit code. No password needed. New here? Signing in creates
          your account.
        </p>
      </div>

      <div className="rounded-[26px] border border-line bg-paper/90 p-6 shadow-[0_40px_90px_-50px_rgba(187,139,87,0.6)] backdrop-blur sm:p-8">
        <h2 className="mb-1 text-2xl text-ink">Sign in</h2>
        <p className="mb-5 text-sm text-ink/65">
          {step === "email" ? "Use the email you want your courses linked to." : `Enter the 6-digit code sent to ${email}.`}
        </p>

        {reason && REASONS[reason] && (
          <p className="mb-4 rounded-[12px] border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800">{REASONS[reason]}</p>
        )}
        <p className="mb-5 rounded-[12px] border border-[#BB8B57]/25 bg-[#BB8B57]/5 p-3 text-xs leading-relaxed text-ink/76">
          Your account works on one device at a time. Signing in here will sign you out on your other device.
        </p>

        {step === "email" && google && (
          <>
            <a
              href={`/api/courses/auth/google?next=${encodeURIComponent(next)}`}
              className="flex h-12 w-full items-center justify-center gap-3 rounded-[14px] border border-line-2 bg-white text-[15px] font-medium text-[#1f1f1f] transition hover:bg-[#fbf7f1]"
            >
              <GoogleIcon /> Continue with Google
            </a>
            <div className="my-5 flex items-center gap-3 text-[11px] uppercase tracking-[0.2em] text-ink/45">
              <span className="h-px flex-1 bg-ink/[0.07]" /> or use an email code <span className="h-px flex-1 bg-ink/[0.07]" />
            </div>
          </>
        )}
        {step === "email" ? (
          <form onSubmit={requestCode} className="space-y-4">
            <Field label="Email address">
              <Input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
            </Field>
            {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
            <Button type="submit" variant="primary" size="lg" className="w-full" busy={busy}>
              Send sign-in code
            </Button>
          </form>
        ) : (
          <form onSubmit={verify} className="space-y-4">
            {info && <p className="text-xs text-ink/70">{info}</p>}
            {devCode && (
              <p className="rounded-[12px] border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800">
                Development mode (SESSION_AUTH_BYPASS): code <b className="tracking-[0.2em]">{devCode}</b> pre-filled. This never appears in production.
              </p>
            )}
            <Field label="Sign-in code">
              <Input
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="\d{6}"
                maxLength={6}
                required
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                className="text-center text-xl tracking-[0.5em]"
                placeholder="••••••"
              />
            </Field>
            {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
            <Button type="submit" variant="primary" size="lg" className="w-full" busy={busy} disabled={code.length !== 6}>
              Verify &amp; continue
            </Button>
            <div className="flex justify-between text-xs">
              <button type="button" className="text-ink/62 hover:text-ink" onClick={() => { setStep("email"); setCode(""); setError(null); }}>
                ← Different email
              </button>
              <button type="button" className="text-[#a57541] hover:underline disabled:opacity-40" disabled={busy} onClick={() => requestCode()}>
                Resend code
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
