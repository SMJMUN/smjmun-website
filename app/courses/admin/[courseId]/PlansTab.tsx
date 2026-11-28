"use client";

import { CalendarDays, Eye, EyeOff, Infinity as InfinityIcon, Pencil, Plus, ShieldCheck, Tag, Trash2 } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { formatPrice, planDurationLabel } from "@/lib/courses/format";
import { Field, Input, Modal, useAction, useConfirm } from "@/app/courses/_components/ui";
import { courseApi } from "../../_components/api";
import { Btn, MoreMenu, NUM, Panel, Pill } from "../_studio/ui";
import type { AdminPlan, CourseDetail } from "./types";

const PRESETS: { name: string; days: number | null; price: number; note: string }[] = [
  { name: "1 Week", days: 7, price: 199, note: "Try it out" },
  { name: "1 Month", days: 30, price: 499, note: "Most popular" },
  { name: "3 Months", days: 90, price: 999, note: "Best value" },
  { name: "Lifetime", days: null, price: 1999, note: "Pay once" },
];

export function PlansTab({ data, reload }: { data: CourseDetail; reload: () => Promise<void> }) {
  const { busy, run } = useAction();
  const { confirm, confirmNode } = useConfirm();
  const [editing, setEditing] = useState<AdminPlan | "new" | null>(null);
  const [preset, setPreset] = useState<(typeof PRESETS)[number] | null>(null);

  const toggle = (p: AdminPlan) =>
    run(
      `plan:${p.id}`,
      async () => {
        await courseApi(`/api/courses/admin/plans/${p.id}`, { isActive: !p.isActive }, "PATCH");
        await reload();
      },
      p.isActive ? "Plan hidden from buyers." : "Plan is on sale again."
    );

  const remove = async (p: AdminPlan) => {
    if (!(await confirm(`Delete the plan “${p.name}”?`, true))) return;
    run(
      `plan:${p.id}`,
      async () => {
        await courseApi(`/api/courses/admin/plans/${p.id}`, undefined, "DELETE");
        await reload();
      },
      "Plan deleted."
    );
  };

  const save = (body: { name: string; priceRupees: number; durationDays: number | null }) =>
    run(
      "save",
      async () => {
        if (editing === "new") await courseApi("/api/courses/admin/plans", { courseId: data.course.id, ...body });
        else if (editing) await courseApi(`/api/courses/admin/plans/${editing.id}`, body, "PATCH");
        await reload();
        setEditing(null);
      },
      "Plan saved."
    );

  return (
    <div className="space-y-6">
      <Panel
        icon={Tag}
        title="Pricing"
        description="Each plan is a price and how long access lasts. Offer one plan or several; students pick on the course page."
        actions={
          <Btn
            id="add-plan"
            icon={Plus}
            variant="gold"
            onClick={() => {
              setPreset(null);
              setEditing("new");
            }}
          >
            Add plan
          </Btn>
        }
      >
        {data.plans.length === 0 ? (
          <div>
            <p className="mb-4 text-sm text-ink/70">Start from a suggestion. You can change the price before saving.</p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {PRESETS.map((p) => (
                <button
                  key={p.name}
                  onClick={() => {
                    setPreset(p);
                    setEditing("new");
                  }}
                  className="group rounded-[18px] border border-line bg-ink/[0.015] p-4 text-left transition hover:-translate-y-0.5 hover:border-[#BB8B57]/60"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-ink">{p.name}</span>
                    <span className="text-[10.5px] uppercase tracking-wider text-[#a57541]">{p.note}</span>
                  </div>
                  <div className={cn("mt-3 text-2xl text-ink", NUM)}>₹{p.price}</div>
                  <div className="mt-1 text-[12px] text-ink/60">{planDurationLabel(p.days)}</div>
                  <div className="mt-3 inline-flex items-center gap-1.5 text-[12.5px] font-medium text-ink/76 group-hover:text-ink">
                    <Plus className="size-3.5" /> Use this
                  </div>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {data.plans.map((p) => (
              <div
                key={p.id}
                className={cn(
                  "relative rounded-[20px] border p-5 transition",
                  p.isActive ? "border-line bg-gradient-to-b from-paper to-paper" : "border-dashed border-line opacity-60"
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-[15px] font-semibold text-ink">{p.name}</div>
                    <div className="mt-1 flex items-center gap-1.5 text-[12.5px] text-ink/62">
                      {p.durationDays === null ? <InfinityIcon className="size-3.5" /> : <CalendarDays className="size-3.5" />}
                      {planDurationLabel(p.durationDays)}
                    </div>
                  </div>
                  <Pill tone={p.isActive ? "green" : "muted"} dot>
                    {p.isActive ? "On sale" : "Hidden"}
                  </Pill>
                </div>
                <div className={cn("mt-4 text-4xl text-ink", NUM)}>{formatPrice(p.pricePaise)}</div>
                <div className="mt-1 text-[12px] text-ink/55">
                  {p.orders} order{p.orders === 1 ? "" : "s"} so far
                </div>
                <div className="mt-5 flex flex-wrap gap-2">
                  <Btn icon={Pencil} size="sm" onClick={() => setEditing(p)}>
                    Edit
                  </Btn>
                  <Btn icon={p.isActive ? EyeOff : Eye} size="sm" busy={busy === `plan:${p.id}`} onClick={() => toggle(p)}>
                    {p.isActive ? "Hide" : "Put on sale"}
                  </Btn>
                  <MoreMenu
                    items={[
                      {
                        label: "Delete plan",
                        icon: Trash2,
                        danger: true,
                        disabled: p.orders > 0,
                        disabledReason: "It has orders. Hide it instead.",
                        onClick: () => remove(p),
                      },
                    ]}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>

      <div className="flex items-start gap-3 rounded-[18px] border border-line bg-ink/[0.015] p-4 text-[12.5px] leading-relaxed text-ink/65">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-[#a57541]" />
        <span>
          Changing a plan never affects people who already paid: they keep the price and days they bought. Access always ends at 11:59 PM IST on the last day, and
          renewing early adds the new days on top.
        </span>
      </div>

      <PlanModal
        key={editing === "new" ? `new:${preset?.name ?? ""}` : (editing?.id ?? "none")}
        plan={editing}
        preset={preset}
        busy={busy === "save"}
        onClose={() => setEditing(null)}
        onSave={save}
      />
      {confirmNode}
    </div>
  );
}

function PlanModal({
  plan,
  preset,
  busy,
  onClose,
  onSave,
}: {
  plan: AdminPlan | "new" | null;
  preset: (typeof PRESETS)[number] | null;
  busy: boolean;
  onClose: () => void;
  onSave: (body: { name: string; priceRupees: number; durationDays: number | null }) => void;
}) {
  const existing = plan && plan !== "new" ? plan : null;
  const [name, setName] = useState(existing?.name ?? preset?.name ?? "1 Month");
  const [price, setPrice] = useState(existing ? String(existing.pricePaise / 100) : String(preset?.price ?? 499));
  const [lifetime, setLifetime] = useState(existing ? existing.durationDays === null : preset ? preset.days === null : false);
  const [days, setDays] = useState(existing?.durationDays ? String(existing.durationDays) : String(preset?.days ?? 30));

  return (
    <Modal open={!!plan} onClose={onClose} title={existing ? "Edit plan" : "Add a plan"}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSave({ name: name.trim(), priceRupees: Number(price), durationDays: lifetime ? null : Number(days) });
        }}
        className="space-y-5"
      >
        {!existing && (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {PRESETS.map((p) => (
              <button
                type="button"
                key={p.name}
                onClick={() => {
                  setName(p.name);
                  setLifetime(p.days === null);
                  if (p.days) setDays(String(p.days));
                  setPrice(String(p.price));
                }}
                className={cn(
                  "rounded-[12px] border px-3 py-2 text-left transition",
                  name === p.name ? "border-[#BB8B57] bg-[#BB8B57]/10" : "border-line hover:border-line-2"
                )}
              >
                <div className="text-[12.5px] font-semibold text-ink">{p.name}</div>
                <div className="text-[11px] text-ink/60">₹{p.price}</div>
              </button>
            ))}
          </div>
        )}
        <Field label="Plan name" hint="Shown to buyers, e.g. “1 Month”.">
          <Input required value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
        </Field>
        <Field label="Price" hint={existing && existing.orders > 0 ? "People who already bought keep the price they paid." : "Including any taxes you charge."}>
          <div className="relative">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-ink/60">₹</span>
            <Input required type="number" min={1} step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} className="pl-7" />
          </div>
        </Field>
        <div>
          <span className="mb-1.5 block text-xs font-medium text-ink/76">Access length</span>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setLifetime(false)}
              className={cn("inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[12.5px]", !lifetime ? "border-[#BB8B57] bg-[#BB8B57]/15 text-ink" : "border-line-2 text-ink/70")}
            >
              <CalendarDays className="size-3.5" /> Fixed days
            </button>
            <button
              type="button"
              onClick={() => setLifetime(true)}
              className={cn("inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[12.5px]", lifetime ? "border-[#BB8B57] bg-[#BB8B57]/15 text-ink" : "border-line-2 text-ink/70")}
            >
              <InfinityIcon className="size-3.5" /> Lifetime
            </button>
          </div>
          {!lifetime && (
            <div className="mt-3 flex items-center gap-2">
              <Input required type="number" min={1} max={3650} value={days} onChange={(e) => setDays(e.target.value)} className="w-28" />
              <span className="text-sm text-ink/65">days · ends 11:59 PM IST on the last day</span>
            </div>
          )}
        </div>
        <div className="flex justify-end gap-2 border-t border-line pt-4">
          <Btn variant="ghost" onClick={onClose}>
            Cancel
          </Btn>
          <Btn type="submit" variant="gold" busy={busy}>
            {existing ? "Save plan" : "Add plan"}
          </Btn>
        </div>
      </form>
    </Modal>
  );
}
