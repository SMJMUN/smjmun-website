"use client";

import { useState } from "react";
import { api, Button, Field, Input, Label } from "./ui";

export function LoginForm() {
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
      const r = await api<{ message: string; devCode?: string }>("/api/session/auth/request-code", { email });
      setInfo(r.message);
      setDevCode(r.devCode ?? null);
      if (r.devCode) setCode(r.devCode);
      setStep("code");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send code.");
    } finally {
      setBusy(false);
    }
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/api/session/auth/verify", { email, code });
      window.location.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not verify code.");
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto grid max-w-5xl items-center gap-10 py-6 lg:min-h-[70vh] lg:grid-cols-2 lg:py-0">
      <div>
        <Label className="mb-4">SMJMUN · Operations</Label>
        <h1 className="mb-5 text-4xl leading-[1.05] text-white sm:text-5xl lg:text-6xl">
          Every committee.
          <br />
          <span className="italic text-[#BB8B57]">One command.</span>
        </h1>
        <p className="max-w-md text-[15px] leading-relaxed text-white/60">
          Allocations, staffing, roll call, speakers&apos; lists, motions and voting — for Organizers, Committee Heads,
          Chairpersons and Delegates of SMJMUN conferences.
        </p>
        <div className="mt-8 grid max-w-md grid-cols-2 gap-3 text-xs text-white/55">
          {["Organizer dashboard", "Committee supervision", "Live chair console", "Delegate portal"].map((t) => (
            <div key={t} className="flex items-center gap-2">
              <span className="h-px w-5 bg-[#BB8B57]" />
              {t}
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-[24px] border border-white/[0.08] bg-[#111111] p-6 sm:p-8">
        <h2 className="mb-1 text-2xl text-white">Sign in</h2>
        <p className="mb-6 text-sm text-white/55">
          {step === "email"
            ? "Use the email you registered with, or the email the Organizer invited."
            : `Enter the 6-digit code sent to ${email}.`}
        </p>

        {step === "email" ? (
          <form onSubmit={requestCode} className="space-y-4">
            <Field label="Email address">
              <Input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@school.edu" />
            </Field>
            {error && <p className="text-sm text-red-300" role="alert">{error}</p>}
            <Button type="submit" variant="primary" size="lg" className="w-full" busy={busy}>
              Send sign-in code
            </Button>
          </form>
        ) : (
          <form onSubmit={verify} className="space-y-4">
            {info && <p className="rounded-[12px] border border-[#BB8B57]/25 bg-[#BB8B57]/5 p-3 text-xs text-white/70">{info}</p>}
            {devCode && (
              <p className="rounded-[12px] border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
                Development mode (SESSION_AUTH_BYPASS): code <b className="tracking-[0.2em]">{devCode}</b> pre-filled. This never
                appears in production.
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
            {error && <p className="text-sm text-red-300" role="alert">{error}</p>}
            <Button type="submit" variant="primary" size="lg" className="w-full" busy={busy} disabled={code.length !== 6}>
              Verify &amp; continue
            </Button>
            <div className="flex justify-between text-xs">
              <button
                type="button"
                className="text-white/50 hover:text-white"
                onClick={() => {
                  setStep("email");
                  setCode("");
                  setError(null);
                }}
              >
                ← Different email
              </button>
              <button type="button" className="text-[#BB8B57] hover:underline disabled:opacity-40" disabled={busy} onClick={() => requestCode()}>
                Resend code
              </button>
            </div>
          </form>
        )}
        <p className="mt-6 border-t border-white/[0.06] pt-4 text-[11px] leading-relaxed text-white/35">
          Access is limited to registered, confirmed participants and staff invited by the Organizer. Registration and payment
          remain on the SMJMUN website.
        </p>
      </div>
    </div>
  );
}
