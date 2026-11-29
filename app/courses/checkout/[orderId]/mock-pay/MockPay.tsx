"use client";

import { useState } from "react";
import { Button } from "@/app/courses/_components/ui";
import { courseApi } from "../../../_components/api";

export function MockPay({ orderId }: { orderId: string }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function pay(outcome: "success" | "failure" | "wrong-amount") {
    setBusy(outcome);
    try {
      const r = await courseApi<{ redirect: string }>(`/api/courses/orders/${orderId}/mock-pay`, { outcome });
      window.location.href = r.redirect;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
      setBusy(null);
    }
  }
  return (
    <div className="mx-auto max-w-md py-10">
      <div className="rounded-[24px] border border-amber-500/30 bg-paper p-6">
        <div className="text-[11px] uppercase tracking-[0.2em] text-amber-800">Development only</div>
        <h1 className="mt-2 text-2xl text-ink">Mock payment page</h1>
        <p className="mt-2 text-sm text-ink/70">COURSE_PAYMENT_PROVIDER=mock. Choose what the &quot;bank&quot; does with this order.</p>
        <div className="mt-6 grid gap-2">
          <Button variant="primary" busy={busy === "success"} onClick={() => pay("success")}>Pay successfully</Button>
          <Button variant="secondary" busy={busy === "failure"} onClick={() => pay("failure")}>Payment fails</Button>
          <Button variant="ghost" busy={busy === "wrong-amount"} onClick={() => pay("wrong-amount")}>Charged a different amount (tamper test)</Button>
          <a href={`/courses/checkout/${orderId}`} className="mt-2 text-center text-xs text-ink/62 hover:text-ink">Close the tab without paying (stays pending)</a>
        </div>
        {error && <p className="mt-3 text-sm text-red-700">{error}</p>}
      </div>
    </div>
  );
}
