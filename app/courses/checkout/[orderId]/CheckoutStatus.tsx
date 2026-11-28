"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { formatDateIST, formatPrice } from "@/lib/courses/format";
import { Button, Spinner } from "@/app/courses/_components/ui";
import { courseApi } from "../../_components/api";

type VerifyResponse = {
  outcome: "paid" | "pending" | "failed" | "flagged" | "refunded" | "abandoned";
  order: { id: string; hdfcOrderId: string; amountPaise: number; currency: string; planName: string; status: string; paymentUrl: string | null };
  course: { slug: string; title: string } | null;
  accessUntil: string | null;
  lifetime: boolean;
};

/** Polls verify after the HDFC redirect: Paid / Pending / Failed + retry (T13). */
export function CheckoutStatus({ orderId }: { orderId: string }) {
  const [data, setData] = useState<VerifyResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const attempts = useRef(0);

  async function check() {
    setChecking(true);
    try {
      const r = await courseApi<VerifyResponse>(`/api/courses/orders/${orderId}/verify`, {});
      setData(r);
      setError(null);
      return r.outcome;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not check the payment.");
      return null;
    } finally {
      setChecking(false);
    }
  }

  useEffect(() => {
    let stop = false;
    let t: ReturnType<typeof setTimeout>;
    const loop = async () => {
      const outcome = await check();
      attempts.current += 1;
      // Poll quickly at first, then back off; stop after ~5 minutes.
      if (!stop && (outcome === "pending" || outcome === null) && attempts.current < 40) {
        t = setTimeout(loop, attempts.current < 6 ? 3000 : 8000);
      }
    };
    loop();
    return () => {
      stop = true;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId]);

  const o = data?.order;
  return (
    <div className="mx-auto max-w-lg py-10">
      <div className="rounded-[24px] border border-line bg-paper p-6 text-center sm:p-8">
        {!data && !error && (
          <div className="flex flex-col items-center gap-3 py-6 text-sm text-ink/70">
            <Spinner className="size-6" />
            Confirming your payment with the bank…
          </div>
        )}

        {data?.outcome === "paid" && (
          <>
            <div className="mx-auto mb-4 flex size-14 items-center justify-center rounded-full border border-emerald-500/40 bg-emerald-500/10 text-2xl text-emerald-700">✓</div>
            <h1 className="text-3xl text-ink">Payment successful</h1>
            <p className="mt-2 text-sm text-ink/70">
              You&apos;re enrolled in <b className="text-ink">{data.course?.title}</b>
              {data.lifetime ? " with lifetime access." : data.accessUntil ? ` until ${formatDateIST(data.accessUntil)} (11:59 PM IST).` : "."}
            </p>
            {data.course && (
              <Link href={`/courses/${data.course.slug}`} className="mt-6 inline-flex h-12 w-full items-center justify-center rounded-[14px] bg-[#83090E] text-[15px] font-medium text-white hover:opacity-90">
                Start learning
              </Link>
            )}
            <p className="mt-3 text-xs text-ink/55">A receipt has been emailed to you.</p>
          </>
        )}

        {(data?.outcome === "pending" || data?.outcome === "abandoned") && (
          <>
            <h1 className="text-3xl text-ink">{data.outcome === "pending" ? "Payment pending" : "Payment not completed"}</h1>
            <p className="mt-2 text-sm text-ink/70">
              {data.outcome === "pending"
                ? "Your bank hasn't confirmed the payment yet. This page checks automatically. If money was deducted, access is granted as soon as the bank confirms, even if you close this page."
                : "We didn't receive a payment for this order."}
            </p>
            <div className="mt-6 flex flex-col gap-2">
              <Button variant="gold" busy={checking} onClick={check}>Check again</Button>
              {data.order.paymentUrl && data.outcome === "pending" && (
                <a href={data.order.paymentUrl} className="text-xs text-[#a57541] hover:underline">Return to the payment page</a>
              )}
              {data.course && <Link href={`/courses/${data.course.slug}`} className="text-xs text-ink/62 hover:text-ink">Back to course</Link>}
            </div>
          </>
        )}

        {data?.outcome === "failed" && (
          <>
            <h1 className="text-3xl text-ink">Payment failed</h1>
            <p className="mt-2 text-sm text-ink/70">The payment didn&apos;t go through and you haven&apos;t been charged. You can try again.</p>
            {data.course && (
              <Link href={`/courses/${data.course.slug}`} className="mt-6 inline-flex h-12 w-full items-center justify-center rounded-[14px] bg-[#83090E] text-[15px] font-medium text-white hover:opacity-90">
                Try again
              </Link>
            )}
          </>
        )}

        {data?.outcome === "flagged" && (
          <>
            <h1 className="text-3xl text-ink">We&apos;re checking your payment</h1>
            <p className="mt-2 text-sm text-ink/70">
              Something about this payment needs a manual check by our team. We&apos;ll email you within one working day. Quote order <b className="text-ink">{data.order.hdfcOrderId}</b> if you contact us.
            </p>
          </>
        )}

        {data?.outcome === "refunded" && (
          <>
            <h1 className="text-3xl text-ink">Order refunded</h1>
            <p className="mt-2 text-sm text-ink/70">This order was refunded.</p>
          </>
        )}

        {error && (
          <>
            <h1 className="text-2xl text-ink">Couldn&apos;t check the payment</h1>
            <p className="mt-2 text-sm text-red-700">{error}</p>
            <Button variant="gold" className="mt-5" busy={checking} onClick={check}>Retry</Button>
          </>
        )}

        {o && (
          <dl className="mt-8 grid grid-cols-2 gap-y-2 border-t border-line pt-5 text-left text-xs">
            <dt className="text-ink/60">Plan</dt>
            <dd className="text-right text-ink/84">{o.planName}</dd>
            <dt className="text-ink/60">Amount</dt>
            <dd className="text-right text-ink/84">{formatPrice(o.amountPaise, o.currency)}</dd>
            <dt className="text-ink/60">Order ID</dt>
            <dd className="text-right font-mono text-ink/84">{o.hdfcOrderId}</dd>
          </dl>
        )}
      </div>
    </div>
  );
}
