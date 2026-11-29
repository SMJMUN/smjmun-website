"use client";

import { useCallback, useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { formatDateTimeIST, formatPrice, planDurationLabel } from "@/lib/courses/format";
import { AlertTriangle, CircleCheck, Clock, IndianRupee, RefreshCw, Undo2, X } from "lucide-react";
import { Badge, Button, Checkbox, Empty, Field, Input, Modal, SectionTitle, Spinner, toast, useAction } from "@/app/courses/_components/ui";
import { courseApi } from "../../_components/api";
import { Btn, StatTile } from "../_studio/ui";

type OrderRow = {
  id: string;
  hdfcOrderId: string;
  email: string;
  name: string | null;
  learnerId: string;
  planName: string;
  amountPaise: number;
  currency: string;
  durationDays: number | null;
  status: "CREATED" | "PENDING" | "PAID" | "FAILED" | "REFUNDED" | "ABANDONED";
  hdfcStatus: string | null;
  paymentId: string | null;
  paidAt: string | null;
  flaggedReason: string | null;
  createdAt: string;
};

const TONE = { CREATED: "muted", PENDING: "amber", PAID: "green", FAILED: "red", REFUNDED: "blue", ABANDONED: "muted" } as const;

export function OrdersTab({ courseId }: { courseId: string }) {
  const [rows, setRows] = useState<OrderRow[] | null>(null);
  const [filter, setFilter] = useState<"all" | "PAID" | "open" | "flagged">("all");
  const [refunding, setRefunding] = useState<OrderRow | null>(null);
  const { busy, run } = useAction();

  const load = useCallback(async () => {
    try {
      setRows((await courseApi<{ orders: OrderRow[] }>(`/api/courses/admin/orders?courseId=${courseId}`)).orders);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not load orders.");
    }
  }, [courseId]);
  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  const act = (key: string, id: string, body: Record<string, unknown>) =>
    run(key, async () => {
      const r = await courseApi<{ message: string }>(`/api/courses/admin/orders/${id}`, body);
      await load();
      return r;
    });

  if (rows === null) return <div className="flex items-center gap-2 text-sm text-ink/62"><Spinner /> Loading…</div>;

  const paid = rows.filter((r) => r.status === "PAID");
  const flagged = rows.filter((r) => r.flaggedReason);
  const shown = rows.filter((r) =>
    filter === "all" ? true : filter === "PAID" ? r.status === "PAID" : filter === "open" ? r.status === "CREATED" || r.status === "PENDING" : !!r.flaggedReason
  );

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile icon={CircleCheck} label="Paid orders" value={paid.length} />
        <StatTile icon={IndianRupee} label="Revenue (all time)" value={formatPrice(paid.reduce((s, r) => s + r.amountPaise, 0))} tone="gold" />
        <StatTile icon={Clock} label="Pending" value={rows.filter((r) => r.status === "PENDING" || r.status === "CREATED").length} />
        <StatTile icon={AlertTriangle} label="Flagged" value={flagged.length} tone={flagged.length ? "red" : undefined} sub={flagged.length ? "Needs review" : "All clear"} />
      </div>

      <SectionTitle
        label="Payments"
        title="Orders"
        action={
          <div className="flex flex-wrap gap-1">
            {(["all", "PAID", "open", "flagged"] as const).map((f) => (
              <Button key={f} size="sm" variant={filter === f ? "gold" : "ghost"} onClick={() => setFilter(f)}>
                {f === "all" ? "All" : f === "PAID" ? "Paid" : f === "open" ? "Pending" : "Flagged"}
              </Button>
            ))}
          </div>
        }
      />

      {shown.length === 0 ? (
        <Empty title="No orders here" />
      ) : (
        <div className="overflow-x-auto rounded-[20px] border border-line bg-paper">
          <table className="w-full min-w-[820px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-[11px] uppercase tracking-[0.12em] text-ink/60">
                <th className="px-4 py-3 font-medium">Order</th>
                <th className="px-4 py-3 font-medium">Learner</th>
                <th className="px-4 py-3 font-medium">Plan</th>
                <th className="px-4 py-3 text-right font-medium">Amount</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((o) => (
                <tr key={o.id} className={cn("border-b border-line align-top last:border-0", o.flaggedReason && "bg-[#83090E]/15")}>
                  <td className="px-4 py-3">
                    <div className="font-mono text-xs text-ink/88">{o.hdfcOrderId}</div>
                    <div className="text-[11px] text-ink/55">{formatDateTimeIST(o.createdAt)}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="text-ink/88">{o.name ?? "—"}</div>
                    <div className="text-[11px] text-ink/60">{o.email}</div>
                  </td>
                  <td className="px-4 py-3 text-ink/76">
                    {o.planName}
                    <div className="text-[11px] text-ink/55">{planDurationLabel(o.durationDays)}</div>
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-ink/88">{formatPrice(o.amountPaise, o.currency)}</td>
                  <td className="px-4 py-3">
                    <Badge tone={TONE[o.status]}>{o.status.toLowerCase()}</Badge>
                    {o.hdfcStatus && <div className="mt-1 text-[10.5px] text-ink/50">Bank: {o.hdfcStatus}</div>}
                    {o.paidAt && <div className="text-[10.5px] text-ink/50">Paid {formatDateTimeIST(o.paidAt)}</div>}
                    {o.flaggedReason && <div className="mt-1 max-w-[220px] text-[11px] text-red-700">⚠ {o.flaggedReason}</div>}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="flex flex-wrap justify-end gap-2">
                      {(o.status === "CREATED" || o.status === "PENDING" || o.status === "FAILED") && !o.flaggedReason && (
                        <Btn icon={RefreshCw} size="sm" busy={busy === `rec:${o.id}`} onClick={() => act(`rec:${o.id}`, o.id, { action: "reconcile" })}>
                          Check with bank
                        </Btn>
                      )}
                      {o.status === "PAID" && !o.flaggedReason && (
                        <Btn icon={Undo2} size="sm" variant="ghost" onClick={() => setRefunding(o)}>
                          Mark refunded
                        </Btn>
                      )}
                      {o.flaggedReason && (
                        <>
                          <Btn icon={CircleCheck} size="sm" variant="gold" busy={busy === `fg:${o.id}`} onClick={() => act(`fg:${o.id}`, o.id, { action: "clearFlag", grant: true })}>
                            {o.status === "PAID" ? "Looks fine" : "Approve & give access"}
                          </Btn>
                          {o.status !== "PAID" ? (
                            <Btn icon={X} size="sm" variant="ghost" busy={busy === `fd:${o.id}`} onClick={() => act(`fd:${o.id}`, o.id, { action: "clearFlag", grant: false })}>
                              Reject
                            </Btn>
                          ) : (
                            <Btn icon={Undo2} size="sm" variant="ghost" onClick={() => setRefunding(o)}>
                              Mark refunded
                            </Btn>
                          )}
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <RefundModal
        key={refunding?.id ?? "none"}
        order={refunding}
        busy={busy === "refund"}
        onClose={() => setRefunding(null)}
        onSave={async (body) => {
          if (!refunding) return;
          const r = await act("refund", refunding.id, { action: "refund", ...body });
          if (r) setRefunding(null);
        }}
      />
    </div>
  );
}

function RefundModal({
  order,
  busy,
  onClose,
  onSave,
}: {
  order: OrderRow | null;
  busy: boolean;
  onClose: () => void;
  onSave: (b: { revoke: boolean; reduceDays?: number; note?: string }) => void;
}) {
  const [revoke, setRevoke] = useState(true);
  const [days, setDays] = useState(order?.durationDays ? String(order.durationDays) : "");
  const [note, setNote] = useState("");
  return (
    <Modal open={!!order} onClose={onClose} title="Mark order refunded">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSave({ revoke, reduceDays: !revoke && days ? Number(days) : undefined, note: note || undefined });
        }}
        className="space-y-4"
      >
        <p className="text-xs leading-relaxed text-ink/65">
          Issue the refund itself in the HDFC dashboard first. This records it here and adjusts the learner&apos;s access.
        </p>
        <Checkbox label="Remove their access to the course" checked={revoke} onChange={(e) => setRevoke(e.target.checked)} />
        {!revoke && (
          <Field label="Or remove this many days" hint="Leave empty to keep their access unchanged.">
            <Input type="number" min={0} max={3650} value={days} onChange={(e) => setDays(e.target.value)} />
          </Field>
        )}
        <Field label="Note (optional)">
          <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" busy={busy}>Mark refunded</Button>
        </div>
      </form>
    </Modal>
  );
}
