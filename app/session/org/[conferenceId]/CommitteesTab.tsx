"use client";

import Link from "next/link";
import { useState } from "react";
import { UN_MEMBER_STATES, UNSC_PERMANENT } from "@/lib/live-command/countries";
import { Badge, Button, Card, Checkbox, Empty, Field, Input, Modal, Select, Textarea, humanize, useAction, useConfirm } from "../../_components/ui";
import type { DashCommittee } from "../../_components/types";
import type { OrgCtx } from "./OrganizerDashboard";

const STATUS_TONE = { SETUP: "muted", READY: "gold", IN_SESSION: "green", ADJOURNED: "blue" } as const;

export function CommitteesTab({ ctx }: { ctx: OrgCtx }) {
  const { data } = ctx;
  const [editing, setEditing] = useState<DashCommittee | "new" | null>(null);
  const { busy, run } = useAction();
  const { confirm, confirmNode } = useConfirm();
  const staffFor = (id: string, role: string) => data.staff.filter((s) => s.committeeId === id && s.role === role);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-white/55">Operational committees for this conference. Published committee information can be prefilled from the website.</p>
        <div className="flex gap-2">
          <Button
            variant="secondary"
            busy={busy === "sync"}
            onClick={() => run("sync", () => ctx.post<{ added: string[] }>({ action: "syncCommittees" }), (r) => (r.added.length ? `Added ${r.added.length} committee(s) from the website` : "All website committees already exist"))}
          >
            Prefill from website
          </Button>
          <Button variant="gold" onClick={() => setEditing("new")}>+ New committee</Button>
        </div>
      </div>

      {data.committees.length === 0 ? (
        <Empty title="No committees yet">Create committees or prefill them from the conference page on the SMJMUN website.</Empty>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data.committees.map((c) => {
            const d = data.demand.find((x) => x.committeeId === c.id)!;
            const chairs = staffFor(c.id, "CHAIRPERSON");
            const heads = staffFor(c.id, "COMMITTEE_HEAD");
            return (
              <Card key={c.id} className="flex flex-col gap-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-[family-name:var(--font-playfair)] text-xl font-bold text-white">{c.name}</div>
                    {c.abbreviation && <div className="text-xs text-[#BB8B57]">{c.abbreviation}</div>}
                  </div>
                  <Badge tone={STATUS_TONE[c.status]}>{humanize(c.status)}</Badge>
                </div>
                {c.agenda && <p className="line-clamp-3 text-xs leading-relaxed text-white/55">{c.agenda}</p>}
                <div className="grid grid-cols-3 gap-2 text-center">
                  <MiniStat label="Allocated" value={`${d.allocated}/${c.capacity}`} />
                  <MiniStat label="Countries" value={`${d.withPortfolio}/${d.allocated}`} />
                  <MiniStat label="Preferred" value={d.preferred} />
                </div>
                <div className="space-y-1 text-xs">
                  <div className="text-white/50">Chair: <span className={chairs.length ? "text-white" : "text-amber-300"}>{chairs.length ? chairs.map((s) => s.name ?? s.email).join(", ") : "Not assigned"}</span></div>
                  <div className="text-white/50">Head: <span className={heads.length ? "text-white" : "text-amber-300"}>{heads.length ? heads.map((s) => s.name ?? s.email).join(", ") : "Not assigned"}</span></div>
                  <div className="text-white/50">
                    Rules: {c.defaultSpeakingTimeSec}s speeches · {c.uniquePortfolios ? "unique countries" : "shared countries allowed"}
                    {c.vetoPortfolios.length > 0 && ` · veto: ${c.vetoPortfolios.join(", ")}`}
                  </div>
                </div>
                <div className="mt-auto flex flex-wrap gap-2 pt-1">
                  <Link href={`/session/committee/${c.id}`} className="btn-ds-secondary !rounded-[14px] !px-3 !py-1.5 !text-xs">Open workspace →</Link>
                  <Button size="sm" variant="ghost" onClick={() => setEditing(c)}>Edit</Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="!text-red-300/80"
                    busy={busy === `del-${c.id}`}
                    onClick={async () => {
                      if (!(await confirm(`Delete ${c.name}? This is only possible while it has no delegates, sessions or documents.`, true))) return;
                      await run(`del-${c.id}`, () => ctx.post({ action: "deleteCommittee", committeeId: c.id }), "Committee deleted");
                    }}
                  >
                    Delete
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}
      {editing && <CommitteeEditor ctx={ctx} committee={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
      {confirmNode}
    </div>
  );
}

function MiniStat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-[12px] bg-white/[0.03] px-2 py-2">
      <div className="text-base font-semibold text-white">{value}</div>
      <div className="text-[10px] uppercase tracking-[0.12em] text-white/40">{label}</div>
    </div>
  );
}

function CommitteeEditor({ ctx, committee, onClose }: { ctx: OrgCtx; committee: DashCommittee | null; onClose: () => void }) {
  const [f, setF] = useState({
    name: committee?.name ?? "",
    abbreviation: committee?.abbreviation ?? "",
    agenda: committee?.agenda ?? "",
    capacity: committee?.capacity ?? 30,
    portfolios: (committee?.portfolios ?? []).join("\n"),
    uniquePortfolios: committee?.uniquePortfolios ?? true,
    vetoPortfolios: (committee?.vetoPortfolios ?? []).join("\n"),
    defaultSpeakingTimeSec: committee?.defaultSpeakingTimeSec ?? 90,
    substantiveAbstain: committee?.substantiveAbstain ?? true,
    status: committee?.status ?? "SETUP",
  });
  const { busy, run } = useAction();
  const lines = (s: string) => s.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  const inSession = committee?.status === "IN_SESSION";

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const r = await run(
      "save",
      () =>
        ctx.post<{ warnings: string[] }>({
          action: "saveCommittee",
          committeeId: committee?.id ?? null,
          committee: {
            name: f.name,
            abbreviation: f.abbreviation || null,
            agenda: f.agenda || null,
            capacity: Number(f.capacity),
            portfolios: lines(f.portfolios),
            uniquePortfolios: f.uniquePortfolios,
            vetoPortfolios: lines(f.vetoPortfolios),
            defaultSpeakingTimeSec: Number(f.defaultSpeakingTimeSec),
            substantiveAbstain: f.substantiveAbstain,
            ...(inSession || !committee ? {} : { status: f.status }),
          },
        }),
      (x) => x.warnings?.[0] ?? (committee ? "Committee saved" : "Committee created")
    );
    if (r) onClose();
  }

  const count = lines(f.portfolios).length;
  return (
    <Modal open onClose={onClose} title={committee ? `Edit ${committee.name}` : "New committee"} wide>
      <form onSubmit={save} className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="space-y-3">
          <Field label="Committee name"><Input required minLength={2} maxLength={120} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Abbreviation"><Input maxLength={20} value={f.abbreviation} onChange={(e) => setF({ ...f, abbreviation: e.target.value })} placeholder="UNSC" /></Field>
            <Field label="Capacity (delegates)"><Input type="number" min={1} max={1000} required value={f.capacity} onChange={(e) => setF({ ...f, capacity: Number(e.target.value) })} /></Field>
          </div>
          <Field label="Agenda"><Textarea maxLength={2000} value={f.agenda} onChange={(e) => setF({ ...f, agenda: e.target.value })} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="GSL speaking time (s)"><Input type="number" min={10} max={1800} required value={f.defaultSpeakingTimeSec} onChange={(e) => setF({ ...f, defaultSpeakingTimeSec: Number(e.target.value) })} /></Field>
            {committee && (
              <Field label="Status" hint={inSession ? "End the live session to change status." : undefined}>
                <Select disabled={inSession} value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as typeof f.status })}>
                  {inSession && <option value="IN_SESSION">In session</option>}
                  <option value="SETUP">Setup</option>
                  <option value="READY">Ready</option>
                  <option value="ADJOURNED">Adjourned</option>
                </Select>
              </Field>
            )}
          </div>
          <div className="space-y-2 rounded-[14px] border border-white/[0.08] p-3">
            <div className="text-xs font-medium text-white/70">Rules of procedure</div>
            <Checkbox label="Each country/portfolio may be held by only one delegate" checked={f.uniquePortfolios} onChange={(e) => setF({ ...f, uniquePortfolios: e.target.checked })} />
            <Checkbox label="Allow abstentions on substantive votes" checked={f.substantiveAbstain} onChange={(e) => setF({ ...f, substantiveAbstain: e.target.checked })} />
            <p className="text-[11px] text-white/40">Procedural votes never allow abstentions. Final RoP thresholds are confirmed by the Founder.</p>
          </div>
        </div>
        <div className="space-y-3">
          <Field label={`Permitted countries / portfolios (${count})`} hint="One per line. Leave empty to allow free-text portfolios.">
            <Textarea className="min-h-[220px] font-mono text-xs" value={f.portfolios} onChange={(e) => setF({ ...f, portfolios: e.target.value })} />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="secondary" onClick={() => setF({ ...f, portfolios: UN_MEMBER_STATES.join("\n") })}>Insert all 193 UN members</Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setF({ ...f, portfolios: "" })}>Clear</Button>
          </div>
          <Field label="Veto holders (substantive votes)" hint="One per line, must be in the permitted list. A NO vote from any of these defeats a substantive vote when veto applies.">
            <Textarea className="min-h-[80px] font-mono text-xs" value={f.vetoPortfolios} onChange={(e) => setF({ ...f, vetoPortfolios: e.target.value })} />
          </Field>
          <Button type="button" size="sm" variant="ghost" onClick={() => setF({ ...f, vetoPortfolios: UNSC_PERMANENT.join("\n") })}>Use UNSC P5</Button>
        </div>
        <div className="flex justify-end gap-2 md:col-span-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" busy={busy === "save"}>{committee ? "Save changes" : "Create committee"}</Button>
        </div>
      </form>
    </Modal>
  );
}
