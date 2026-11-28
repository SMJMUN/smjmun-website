"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api, Badge, Button, Card, Empty, fmtDate, humanize, SectionTitle, Spinner, Stat, Tabs, Textarea, Modal, useAction } from "../../_components/ui";
import type { Dash } from "../../_components/types";
import { ParticipantsTab } from "./ParticipantsTab";
import { CommitteesTab } from "./CommitteesTab";
import { AllocationTab } from "./AllocationTab";
import { StaffTab } from "./StaffTab";
import { ReportsTab } from "./ReportsTab";

type TabId = "overview" | "participants" | "committees" | "allocation" | "staff" | "reports" | "activity";

export type OrgCtx = {
  conferenceId: string;
  data: Dash;
  me: string;
  reload: () => Promise<void>;
  post: <T = Record<string, unknown>>(body: Record<string, unknown>) => Promise<T>;
};

export function OrganizerDashboard({ conferenceId, me }: { conferenceId: string; isAdmin: boolean; me: string }) {
  const [data, setData] = useState<Dash | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<TabId>("overview");

  const reload = useCallback(async () => {
    try {
      setData(await api<Dash>(`/api/session/conferences/${conferenceId}`));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load");
    }
  }, [conferenceId]);

  useEffect(() => {
    // Initial data load + restore the tab from the URL hash (client-only state).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    reload();
    const saved = window.location.hash.slice(1);
    if (["overview", "participants", "committees", "allocation", "staff", "reports", "activity"].includes(saved)) setTab(saved as TabId);
  }, [reload]);

  const changeTab = (t: TabId) => {
    setTab(t);
    try {
      history.replaceState(null, "", `#${t}`);
    } catch {
      /* ignore */
    }
  };

  const post = useCallback(
    async <T,>(body: Record<string, unknown>) => {
      const r = await api<T>(`/api/session/conferences/${conferenceId}`, body);
      await reload();
      return r;
    },
    [conferenceId, reload]
  );

  if (error && !data) return <div className="rounded-[20px] border border-[#83090E]/50 bg-[#83090E]/10 p-6 text-sm text-red-200">{error}</div>;
  if (!data) {
    return (
      <div className="flex items-center gap-2 py-20 text-white/50">
        <Spinner /> Loading conference workspace…
      </div>
    );
  }

  const ctx: OrgCtx = { conferenceId, data, me, reload, post };
  const s = data.summary;

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <Link href="/session" className="text-xs text-white/45 hover:text-white">← Workspaces</Link>
          <span className="section-label mb-2 mt-3 block">Organizer dashboard</span>
          <h1 className="text-3xl text-white sm:text-4xl">{data.conference.title}</h1>
          <p className="mt-1.5 text-xs text-white/50">
            {data.conference.date ? fmtDate(data.conference.date, false) : "Date TBA"}
            {data.conference.venue ? ` · ${data.conference.venue}` : ""} · Last import: {data.conference.lastImportedAt ? fmtDate(data.conference.lastImportedAt) : "never"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/chamber/org" className="rounded-full border border-white/15 px-4 py-2 text-xs font-semibold text-white/80 hover:border-white/40 hover:text-white">
            Live committees · reports · awards →
          </Link>
          <ImportButton ctx={ctx} />
        </div>
      </div>

      <Tabs<TabId>
        value={tab}
        onChange={changeTab}
        tabs={[
          { id: "overview", label: "Overview", count: s.openIssues + s.review || undefined, alert: s.openIssues + s.review > 0 },
          { id: "participants", label: "Participants", count: s.total },
          { id: "committees", label: "Committees", count: s.committees },
          { id: "allocation", label: "Allocation queue", count: s.unassigned, alert: s.unassigned > 0 },
          { id: "staff", label: "Staff", count: data.staff.length },
          { id: "reports", label: "Reports" },
          { id: "activity", label: "Activity" },
        ]}
      />

      <div className="mt-6">
        {tab === "overview" && <Overview ctx={ctx} go={changeTab} />}
        {tab === "participants" && <ParticipantsTab ctx={ctx} />}
        {tab === "committees" && <CommitteesTab ctx={ctx} />}
        {tab === "allocation" && <AllocationTab ctx={ctx} />}
        {tab === "staff" && <StaffTab ctx={ctx} />}
        {tab === "reports" && <ReportsTab ctx={ctx} />}
        {tab === "activity" && <ActivityList items={data.activity} />}
      </div>
    </div>
  );
}

function ImportButton({ ctx }: { ctx: OrgCtx }) {
  const { busy, run } = useAction();
  const [result, setResult] = useState<null | {
    totalRegistrations: number; created: number; updated: number; unchanged: number; flagged: number; restored: number;
    heldByStatus: Record<string, number>; duplicateEmails: number;
  }>(null);
  return (
    <>
      <Button
        variant="primary"
        busy={busy === "import"}
        onClick={async () => {
          const r = await run("import", () => ctx.post<{ summary: NonNullable<typeof result> }>({ action: "import" }));
          if (r) setResult(r.summary);
        }}
      >
        ⟳ Import registrations
      </Button>
      <Modal open={!!result} onClose={() => setResult(null)} title="Import complete">
        {result && (
          <div className="space-y-4 text-sm">
            <p className="text-white/60">{result.totalRegistrations} registration record(s) found for this conference on the SMJMUN website.</p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <Stat label="New" value={result.created} tone="gold" />
              <Stat label="Updated" value={result.updated} />
              <Stat label="Unchanged" value={result.unchanged} />
              <Stat label="Flagged" value={result.flagged} tone={result.flagged ? "red" : "default"} />
              <Stat label="Restored" value={result.restored} />
              <Stat label="Held (not paid)" value={Object.values(result.heldByStatus).reduce((a, b) => a + b, 0)} />
            </div>
            {Object.keys(result.heldByStatus).length > 0 && (
              <p className="text-xs text-white/50">
                Held / excluded: {Object.entries(result.heldByStatus).map(([k, v]) => `${humanize(k)} ${v}`).join(" · ")}. Only verified PAID
                registrations become delegates.
              </p>
            )}
            {result.flagged > 0 && (
              <p className="rounded-[12px] border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
                {result.flagged} participant(s) need review (status change, missing record or duplicate email). They were not removed from any committee.
              </p>
            )}
            <div className="flex justify-end">
              <Button variant="gold" onClick={() => setResult(null)}>Done</Button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}

function Overview({ ctx, go }: { ctx: OrgCtx; go: (t: TabId) => void }) {
  const { data } = ctx;
  const s = data.summary;
  const review = data.participants.filter((p) => p.eligibility === "REVIEW");
  const openIssues = data.issues.filter((i) => !i.resolvedAt);
  const committeeName = (id: string | null) => data.committees.find((c) => c.id === id)?.name ?? "—";
  const held = Object.entries(s.registrationsByStatus).filter(([k]) => k !== "PAID");

  const readiness = [
    { ok: data.conference.lastImportedAt !== null, text: "Registrations imported", tab: "participants" as TabId },
    { ok: s.committees > 0, text: `${s.committees} committee(s) configured`, tab: "committees" as TabId },
    { ok: s.unassigned === 0 && s.eligible > 0, text: s.unassigned ? `${s.unassigned} eligible participant(s) not yet allocated` : "All eligible participants allocated", tab: "allocation" as TabId },
    { ok: s.missingPortfolio === 0, text: s.missingPortfolio ? `${s.missingPortfolio} delegate(s) without a country/portfolio` : "Every allocated delegate has a country/portfolio", tab: "allocation" as TabId },
    { ok: s.committees > 0 && s.committeesWithoutChair === 0, text: s.committeesWithoutChair ? `${s.committeesWithoutChair} committee(s) without a Chairperson` : "Every committee has a Chairperson", tab: "staff" as TabId },
    { ok: s.committees > 0 && s.committeesWithoutHead === 0, text: s.committeesWithoutHead ? `${s.committeesWithoutHead} committee(s) without a Committee Head` : "Every committee has a Committee Head", tab: "staff" as TabId },
    { ok: s.review === 0, text: s.review ? `${s.review} participant(s) awaiting review` : "No participants awaiting review", tab: "participants" as TabId },
    { ok: s.openIssues === 0, text: s.openIssues ? `${s.openIssues} open issue(s) from committee staff` : "No open committee issues", tab: "overview" as TabId },
  ];

  return (
    <div className="space-y-8">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
        <Stat label="Imported" value={s.imported} sub="from paid registrations" />
        <Stat label="Eligible" value={s.eligible} tone="gold" />
        <Stat label="Allocated" value={s.allocated} sub={`${s.capacity} seats configured`} />
        <Stat label="Unassigned" value={s.unassigned} tone={s.unassigned ? "red" : "default"} sub="in allocation queue" />
        <Stat label="Under review" value={s.review} tone={s.review ? "red" : "default"} sub={`${s.excluded} excluded`} />
        <Stat label="VIP / Comp. / Press" value={`${s.vip}/${s.complimentary}/${s.press}`} sub="manual entries" />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-2">
          <SectionTitle label="Readiness" title="Outstanding work" />
          <ul className="space-y-2">
            {readiness.map((r) => (
              <li key={r.text}>
                <button onClick={() => go(r.tab)} className="flex w-full items-center gap-3 rounded-[12px] px-2 py-1.5 text-left text-sm hover:bg-white/[0.03]">
                  <span className={r.ok ? "text-emerald-400" : "text-[#BB8B57]"}>{r.ok ? "✓" : "●"}</span>
                  <span className={r.ok ? "text-white/55" : "text-white"}>{r.text}</span>
                </button>
              </li>
            ))}
          </ul>
          {held.length > 0 && (
            <p className="mt-4 border-t border-white/[0.06] pt-3 text-xs text-white/45">
              Website registrations not eligible for import: {held.map(([k, v]) => `${humanize(k)} ${v}`).join(" · ")}
            </p>
          )}
        </Card>

        <Card className="lg:col-span-3">
          <SectionTitle label="Demand management" title="Preference vs capacity" />
          {data.demand.length === 0 ? (
            <Empty title="No committees yet">Create committees to compare demand with capacity.</Empty>
          ) : (
            <div className="space-y-3">
              {data.demand.map((d) => {
                const pct = Math.min(100, d.capacity ? (d.allocated / d.capacity) * 100 : 0);
                const prefPct = Math.min(100, d.capacity ? (d.preferred / d.capacity) * 100 : 0);
                return (
                  <div key={d.committeeId}>
                    <div className="mb-1 flex items-center justify-between gap-2 text-sm">
                      <span className="truncate text-white">{d.name}</span>
                      <span className="flex shrink-0 items-center gap-2 text-xs text-white/55">
                        {d.preferred} preferred · {d.allocated}/{d.capacity} allocated
                        <Badge tone={d.state === "OVERSUBSCRIBED" ? "red" : d.state === "UNDERFILLED" ? "amber" : "green"}>{humanize(d.state)}</Badge>
                      </span>
                    </div>
                    <div className="relative h-2 overflow-hidden rounded-full bg-white/[0.06]" title={`Allocated ${d.allocated} of ${d.capacity}`}>
                      <div className="absolute inset-y-0 left-0 rounded-full bg-[#BB8B57]/25" style={{ width: `${prefPct}%` }} />
                      <div className="absolute inset-y-0 left-0 rounded-full bg-[#BB8B57]" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
              <p className="pt-1 text-[11px] text-white/40">
                Solid bar = allocated · faded bar = stated preference. {s.noPreference} participant(s) gave no preference.
                {s.unmatchedPreferences.length > 0 &&
                  ` Unmatched preferences: ${s.unmatchedPreferences.map((u) => `“${u.preference}” (${u.count})`).join(", ")}.`}
              </p>
            </div>
          )}
        </Card>
      </div>

      {(review.length > 0 || openIssues.length > 0) && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {review.length > 0 && (
            <Card>
              <SectionTitle label="Needs review" title={`${review.length} participant(s)`} action={<Button size="sm" variant="ghost" onClick={() => go("participants")}>Open list →</Button>} />
              <ul className="space-y-2 text-sm">
                {review.slice(0, 8).map((p) => (
                  <li key={p.id} className="rounded-[12px] border border-amber-500/20 bg-amber-500/[0.04] px-3 py-2">
                    <div className="text-white">{p.firstName} {p.lastName} <span className="text-white/45">· {committeeName(p.committeeId)}{p.portfolio ? `, ${p.portfolio}` : ""}</span></div>
                    <div className="text-xs text-amber-200/80">{p.syncIssue}</div>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {openIssues.length > 0 && <IssuesCard ctx={ctx} />}
        </div>
      )}
    </div>
  );
}

function IssuesCard({ ctx }: { ctx: OrgCtx }) {
  const { data } = ctx;
  const { busy, run } = useAction();
  const [resolving, setResolving] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const open = data.issues.filter((i) => !i.resolvedAt);
  const cname = (id: string) => data.committees.find((c) => c.id === id)?.name ?? "Committee";
  const pname = (id: string | null) => {
    const p = data.participants.find((x) => x.id === id);
    return p ? `${p.firstName} ${p.lastName}${p.portfolio ? ` (${p.portfolio})` : ""}` : null;
  };
  return (
    <Card>
      <SectionTitle label="Flagged by committee staff" title={`${open.length} open issue(s)`} />
      <ul className="space-y-2">
        {open.map((i) => (
          <li key={i.id} className="rounded-[12px] border border-white/[0.08] px-3 py-2.5">
            <div className="flex flex-wrap items-center gap-2 text-xs text-white/45">
              <Badge tone="gold">{cname(i.committeeId)}</Badge>
              {pname(i.participantId) && <span>{pname(i.participantId)}</span>}
              <span>· {i.raisedBy} · {fmtDate(i.createdAt)}</span>
            </div>
            <p className="mt-1 text-sm text-white">{i.message}</p>
            <div className="mt-2">
              <Button size="sm" variant="secondary" onClick={() => { setResolving(i.id); setNote(""); }}>Resolve</Button>
            </div>
          </li>
        ))}
      </ul>
      <Modal open={!!resolving} onClose={() => setResolving(null)} title="Resolve issue">
        <Textarea placeholder="Resolution note (optional)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setResolving(null)}>Cancel</Button>
          <Button
            variant="gold"
            busy={busy === "resolve"}
            onClick={async () => {
              const r = await run("resolve", () => ctx.post({ action: "resolveIssue", issueId: resolving, resolution: note || null }), "Issue resolved");
              if (r) setResolving(null);
            }}
          >
            Mark resolved
          </Button>
        </div>
      </Modal>
    </Card>
  );
}

export function ActivityList({ items }: { items: { id: string; actor: string; type: string; message: string; createdAt: string }[] }) {
  const [q, setQ] = useState("");
  const list = items.filter((i) => !q || `${i.message} ${i.actor}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <Card>
      <SectionTitle
        label="Audit trail"
        title="Recent activity"
        action={<input placeholder="Filter…" value={q} onChange={(e) => setQ(e.target.value)} className="h-9 rounded-[12px] border border-white/10 bg-[#0A0A0A] px-3 text-sm text-white outline-none focus:border-[#BB8B57]/60" />}
      />
      {list.length === 0 ? (
        <Empty title="No activity yet" />
      ) : (
        <ol className="divide-y divide-white/[0.05]">
          {list.map((a) => (
            <li key={a.id} className="flex flex-col gap-0.5 py-2.5 sm:flex-row sm:items-baseline sm:gap-4">
              <span className="shrink-0 text-[11px] tabular-nums text-white/40 sm:w-28">{fmtDate(a.createdAt)}</span>
              <span className="min-w-0 flex-1 text-sm text-white/85">{a.message}</span>
              <span className="shrink-0 truncate text-[11px] text-white/35 sm:max-w-[200px]">{a.actor}</span>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}
