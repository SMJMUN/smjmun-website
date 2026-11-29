"use client";

import { useMemo, useState } from "react";
import { Badge, Button, Card, Empty, Input, Select, SectionTitle, useAction, useConfirm } from "../../_components/ui";
import { CATEGORY_LABEL, type DashParticipant } from "../../_components/types";
import type { OrgCtx } from "./OrganizerDashboard";

export function AllocationTab({ ctx }: { ctx: OrgCtx }) {
  const { data } = ctx;
  const [committeeId, setCommitteeId] = useState<string>(data.committees[0]?.id ?? "");
  const { busy, run } = useAction();
  const { confirm, confirmNode } = useConfirm();

  return (
    <div className="space-y-6">
      <Queue ctx={ctx} />

      <Card>
        <SectionTitle
          label="Country allocation"
          title="Committee rosters"
          action={
            data.committees.length > 0 && (
              <div className="flex flex-wrap gap-2">
                <Select value={committeeId} onChange={(e) => setCommitteeId(e.target.value)} className="!w-auto min-w-[220px]">
                  {data.demand.map((d) => (
                    <option key={d.committeeId} value={d.committeeId}>{d.name} — {d.allocated}/{d.capacity}</option>
                  ))}
                </Select>
                <Button
                  variant="secondary"
                  disabled={!committeeId}
                  busy={busy === "autoP"}
                  onClick={async () => {
                    if (!(await confirm("Fill every delegate without a country using unused countries from this committee's permitted list?"))) return;
                    await run("autoP", () => ctx.post<{ assigned: number; unassigned: number }>({ action: "autoPortfolios", committeeId }), (r) =>
                      `${r.assigned} assigned${r.unassigned > 0 ? ` · ${r.unassigned} still without a country (list exhausted)` : ""}`
                    );
                  }}
                >
                  Auto-fill countries
                </Button>
              </div>
            )
          }
        />
        {data.committees.length === 0 ? (
          <Empty title="No committees">Create committees first.</Empty>
        ) : (
          committeeId && <Roster ctx={ctx} committeeId={committeeId} />
        )}
      </Card>
      {confirmNode}
    </div>
  );
}

function Queue({ ctx }: { ctx: OrgCtx }) {
  const { data } = ctx;
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [target, setTarget] = useState("");
  const [filter, setFilter] = useState("ALL");
  const [q, setQ] = useState("");
  const { busy, run } = useAction();
  const { confirm, confirmNode } = useConfirm();

  const queue = data.participants.filter((p) => !p.committeeId && p.eligibility === "ELIGIBLE");
  const review = data.participants.filter((p) => !p.committeeId && p.eligibility === "REVIEW");
  const prefs = useMemo(() => [...new Set(queue.map((p) => p.committeePreference?.trim() || "No preference"))].sort(), [queue]);
  const list = queue.filter(
    (p) =>
      (filter === "ALL" || (p.committeePreference?.trim() || "No preference") === filter) &&
      (!q || `${p.firstName} ${p.lastName} ${p.institution} ${p.email}`.toLowerCase().includes(q.toLowerCase()))
  );

  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <Card>
      <SectionTitle
        label="Waiting & allocation queue"
        title={`${queue.length} eligible participant(s) unassigned`}
        action={
          <Button
            variant="gold"
            disabled={!queue.length || !data.committees.length}
            busy={busy === "auto"}
            onClick={async () => {
              if (!(await confirm("Allocate queued participants to the committee matching their stated preference, in registration order, until each committee is full?"))) return;
              await run("auto", () => ctx.post<{ allocated: number; noMatch: number; full: number; remaining: number }>({ action: "autoAllocate" }), (r) =>
                `${r.allocated} allocated · ${r.full} skipped (committee full) · ${r.noMatch} without a matching preference`
              );
            }}
          >
            Auto-allocate by preference
          </Button>
        }
      />
      <p className="-mt-2 mb-4 text-xs text-white/45">Internal queue of confirmed participants awaiting a committee. Preferences are a guide, not a guarantee.</p>
      {review.length > 0 && (
        <p className="mb-4 rounded-[12px] border border-amber-500/25 bg-amber-500/[0.06] px-3 py-2 text-xs text-amber-200">
          {review.length} unassigned participant(s) are under review and cannot be allocated until resolved in Participants.
        </p>
      )}
      {queue.length === 0 ? (
        <Empty title="Queue is clear">Every eligible participant has a committee.</Empty>
      ) : (
        <>
          <div className="mb-3 flex flex-wrap gap-2">
            <Input placeholder="Search queue…" value={q} onChange={(e) => setQ(e.target.value)} className="!w-auto min-w-[200px] flex-1" />
            <Select value={filter} onChange={(e) => setFilter(e.target.value)} className="!w-auto">
              <option value="ALL">All preferences</option>
              {prefs.map((p) => <option key={p} value={p}>{p}</option>)}
            </Select>
          </div>
          <div className="max-h-[420px] overflow-y-auto rounded-[14px] border border-white/[0.06]">
            {list.map((p) => (
              <label key={p.id} className="flex cursor-pointer items-center gap-3 border-b border-white/[0.04] px-3 py-2.5 last:border-0 hover:bg-white/[0.02]">
                <input type="checkbox" className="accent-[#BB8B57]" checked={selected.has(p.id)} onChange={() => toggle(p.id)} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm text-white">{p.firstName} {p.lastName} {p.category !== "DELEGATE" && <Badge tone="gold" className="ml-1">{CATEGORY_LABEL[p.category]}</Badge>}</div>
                  <div className="truncate text-xs text-white/45">{p.institution ?? "—"}</div>
                </div>
                <span className="shrink-0 text-xs text-[#BB8B57]">{p.committeePreference || "No preference"}</span>
              </label>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button size="sm" variant="ghost" onClick={() => setSelected(new Set(list.map((p) => p.id)))}>Select shown ({list.length})</Button>
            <span className="text-xs text-white/50">{selected.size} selected</span>
            <Select value={target} onChange={(e) => setTarget(e.target.value)} className="!h-9 !w-auto min-w-[240px]">
              <option value="">Allocate to…</option>
              {data.demand.map((d) => (
                <option key={d.committeeId} value={d.committeeId} disabled={d.allocated >= d.capacity}>
                  {d.name} ({d.capacity - d.allocated} left)
                </option>
              ))}
            </Select>
            <Button
              size="sm"
              variant="primary"
              disabled={!target || !selected.size}
              busy={busy === "alloc"}
              onClick={async () => {
                const r = await run("alloc", () => ctx.post<{ changed: number }>({ action: "allocate", participantIds: [...selected], committeeId: target }), (x) => `${x.changed} allocated`);
                if (r) setSelected(new Set());
              }}
            >
              Allocate
            </Button>
          </div>
        </>
      )}
      {confirmNode}
    </Card>
  );
}

function Roster({ ctx, committeeId }: { ctx: OrgCtx; committeeId: string }) {
  const { data } = ctx;
  const committee = data.committees.find((c) => c.id === committeeId);
  const members = data.participants
    .filter((p) => p.committeeId === committeeId)
    .sort((a, b) => (a.portfolio ?? "~").localeCompare(b.portfolio ?? "~") || a.lastName.localeCompare(b.lastName));
  const { busy, run } = useAction();
  if (!committee) return null;

  const used = new Set(members.map((m) => m.portfolio?.toLowerCase()).filter(Boolean));
  const permitted = new Set(committee.portfolios.map((p) => p.toLowerCase()));
  const free = committee.portfolios.filter((p) => !committee.uniquePortfolios || !used.has(p.toLowerCase()));

  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-white/55">
        <span>{members.length}/{committee.capacity} seats</span>
        <span>{members.filter((m) => m.portfolio).length} with country</span>
        {committee.portfolios.length > 0 && <span>{free.length} {committee.uniquePortfolios ? "countries unallocated" : "countries available"}</span>}
        {committee.portfolios.length === 0 && <span className="text-amber-300">No permitted list — enter portfolios freely</span>}
      </div>
      {members.length === 0 ? (
        <Empty title="No delegates allocated">Allocate from the queue above.</Empty>
      ) : (
        <div className="divide-y divide-white/[0.05] rounded-[14px] border border-white/[0.06]">
          {members.map((m) => (
            <RosterRow
              key={`${m.id}:${m.portfolio ?? ""}`}
              m={m}
              options={committee.portfolios.length ? [...(m.portfolio ? [m.portfolio] : []), ...free.filter((f) => f.toLowerCase() !== m.portfolio?.toLowerCase())] : null}
              orphan={!!m.portfolio && committee.portfolios.length > 0 && !permitted.has(m.portfolio.toLowerCase())}
              busy={busy}
              onAssign={(portfolio) => run(`p-${m.id}`, () => ctx.post({ action: "portfolio", participantId: m.id, portfolio }))}
              onUnassign={() => run(`u-${m.id}`, () => ctx.post({ action: "allocate", participantIds: [m.id], committeeId: null }), `${m.firstName} returned to the queue`)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function RosterRow({
  m, options, orphan, busy, onAssign, onUnassign,
}: {
  m: DashParticipant;
  options: string[] | null;
  orphan: boolean;
  busy: string | null;
  onAssign: (p: string | null) => void;
  onUnassign: () => void;
}) {
  const [text, setText] = useState(m.portfolio ?? "");
  return (
    <div className="flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm text-white">
          {m.firstName} {m.lastName}
          {m.eligibility === "REVIEW" && <Badge tone="amber" className="ml-2">Review</Badge>}
          {orphan && <Badge tone="red" className="ml-2">Not in list</Badge>}
        </div>
        <div className="truncate text-xs text-white/45">{m.institution ?? m.email} · prefers {m.committeePreference || "—"}</div>
      </div>
      <div className="flex items-center gap-2">
        {options ? (
          <Select
            value={m.portfolio ?? ""}
            disabled={busy === `p-${m.id}`}
            onChange={(e) => onAssign(e.target.value || null)}
            className="!h-9 !w-[220px]"
            aria-label={`Country for ${m.firstName}`}
          >
            <option value="">— No country —</option>
            {options.map((o) => <option key={o} value={o}>{o}</option>)}
          </Select>
        ) : (
          <form
            className="flex gap-1"
            onSubmit={(e) => {
              e.preventDefault();
              onAssign(text.trim() || null);
            }}
          >
            <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Portfolio" className="!h-9 !w-[170px]" maxLength={120} />
            <Button size="sm" variant="secondary" type="submit" busy={busy === `p-${m.id}`}>Save</Button>
          </form>
        )}
        <Button size="sm" variant="ghost" busy={busy === `u-${m.id}`} onClick={onUnassign} title="Return this participant to the allocation queue">
          Unassign
        </Button>
      </div>
    </div>
  );
}
