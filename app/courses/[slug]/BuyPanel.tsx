"use client";

import Link from "next/link";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { formatPrice, planDurationLabel } from "@/lib/courses/format";
import { Button, Field, Input, Modal } from "@/app/courses/_components/ui";
import { courseApi, CourseApiError, loginHref } from "../_components/api";

type Plan = { id: string; name: string; pricePaise: number; currency: string; durationDays: number | null };
type EnrollmentView = { kind: "active"; until: string | null } | { kind: "expired"; until: string } | { kind: "none" | "revoked" };

export function BuyPanel({
  course,
  plans,
  signedIn,
  hasProfile,
  profile,
  enrollment,
  continueHref,
  hasStarted,
}: {
  course: { id: string; slug: string; status: string };
  plans: Plan[];
  signedIn: boolean;
  hasProfile: boolean;
  profile: { name: string; phone: string };
  enrollment: EnrollmentView;
  continueHref: string | null;
  hasStarted: boolean;
}) {
  const [planId, setPlanId] = useState(plans[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needProfile, setNeedProfile] = useState(false);
  const [name, setName] = useState(profile.name);
  const [phone, setPhone] = useState(profile.phone);
  const [profileOk, setProfileOk] = useState(hasProfile);

  const active = enrollment.kind === "active";
  const lifetime = active && enrollment.until === null;
  const selected = plans.find((p) => p.id === planId);

  async function buy(profileJustSaved = false) {
    if (!signedIn) {
      window.location.href = loginHref(`/courses/${course.slug}`);
      return;
    }
    if (!profileOk && !profileJustSaved) {
      setNeedProfile(true);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const r = await courseApi<{ orderId: string; paymentUrl: string }>("/api/courses/orders", { courseId: course.id, planId });
      window.location.href = r.paymentUrl;
    } catch (e) {
      if (e instanceof CourseApiError && e.code === "PROFILE_REQUIRED") setNeedProfile(true);
      else if (e instanceof CourseApiError && e.status === 401) window.location.href = loginHref(`/courses/${course.slug}`);
      else setError(e instanceof Error ? e.message : "Could not start the payment.");
      setBusy(false);
    }
  }

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await courseApi("/api/courses/auth/me", { name, phone }, "PATCH");
      setProfileOk(true);
      setNeedProfile(false);
      await buy(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save your details.");
      setBusy(false);
    }
  }

  return (
    <div className="rounded-[20px] border border-line bg-paper p-5">
      {active && (
        <div className="mb-5">
          <div className="text-[11px] uppercase tracking-[0.2em] text-emerald-700">You&apos;re enrolled</div>
          <div className="mt-1 text-sm text-ink/76">{lifetime ? "Lifetime access" : `Access until ${enrollment.until}`}</div>
          {continueHref && (
            <Link
              href={continueHref}
              className="mt-4 inline-flex h-12 w-full items-center justify-center rounded-[14px] bg-[#83090E] text-[15px] font-medium text-white transition hover:opacity-90"
            >
              {hasStarted ? "Continue learning" : "Start learning"}
            </Link>
          )}
        </div>
      )}
      {enrollment.kind === "expired" && (
        <div className="mb-5 rounded-[14px] border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-800">
          Your access ended on {enrollment.until}. Renew to continue. Your progress is saved.
        </div>
      )}
      {enrollment.kind === "revoked" && (
        <div className="mb-5 rounded-[14px] border border-[#83090E]/60 bg-[#83090E]/15 p-3 text-sm text-red-700">
          Your access to this course was removed. Please contact support.
        </div>
      )}

      {course.status !== "PUBLISHED" ? (
        <p className="text-sm text-ink/65">This course is no longer available for purchase.</p>
      ) : lifetime ? null : plans.length === 0 ? (
        <p className="text-sm text-ink/65">Plans will be available soon.</p>
      ) : enrollment.kind === "revoked" ? null : (
        <>
          <div className="mb-3 text-[11px] uppercase tracking-[0.2em] text-[#a57541]">
            {active ? "Extend your access" : enrollment.kind === "expired" ? "Renew access" : "Choose a plan"}
          </div>
          <div className="space-y-2" role="radiogroup" aria-label="Plans">
            {plans.map((p) => (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={planId === p.id}
                onClick={() => setPlanId(p.id)}
                className={cn(
                  "flex w-full items-center justify-between gap-3 rounded-[14px] border px-4 py-3 text-left transition",
                  planId === p.id ? "border-[#BB8B57] bg-[#BB8B57]/10" : "border-line hover:border-line-2"
                )}
              >
                <span className="flex items-center gap-3">
                  <span className={cn("flex size-4 items-center justify-center rounded-full border", planId === p.id ? "border-[#BB8B57]" : "border-line-2")}>
                    {planId === p.id && <span className="size-2 rounded-full bg-[#BB8B57]" />}
                  </span>
                  <span>
                    <span className="block text-sm font-medium text-ink">{p.name}</span>
                    <span className="block text-[11px] text-ink/62">{planDurationLabel(p.durationDays)}</span>
                  </span>
                </span>
                <span className="font-[family-name:var(--font-montserrat)] text-xl font-semibold tabular-nums lining-nums tracking-tight text-ink">
                  {formatPrice(p.pricePaise, p.currency)}
                </span>
              </button>
            ))}
          </div>
          {active && selected?.durationDays && (
            <p className="mt-3 text-[11px] text-ink/60">The {selected.durationDays} days are added after your current end date.</p>
          )}
          {error && <p className="mt-3 text-sm text-red-700" role="alert">{error}</p>}
          <Button variant={active ? "secondary" : "primary"} size="lg" className="mt-4 w-full" busy={busy} disabled={!selected} onClick={() => buy()}>
            {!signedIn ? "Sign in to buy" : active ? "Extend access" : enrollment.kind === "expired" ? "Renew" : "Buy"}
            {selected ? ` · ${formatPrice(selected.pricePaise, selected.currency)}` : ""}
          </Button>
          <p className="mt-2 text-center text-[11px] text-ink/55">Secure payment by HDFC SmartGateway</p>
        </>
      )}

      <Modal open={needProfile} onClose={() => setNeedProfile(false)} title="Your details">
        <form onSubmit={saveProfile} className="space-y-4">
          <p className="text-sm text-ink/70">The payment gateway needs your name and mobile number. We use them only for this purchase and your receipt.</p>
          <Field label="Full name">
            <Input required value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
          </Field>
          <Field label="Mobile number" hint="10-digit Indian mobile number">
            <Input required value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" autoComplete="tel" placeholder="98XXXXXXXX" />
          </Field>
          {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
          <Button type="submit" variant="primary" size="lg" className="w-full" busy={busy}>
            Continue to payment
          </Button>
        </form>
      </Modal>
    </div>
  );
}
