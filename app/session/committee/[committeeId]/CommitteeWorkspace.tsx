"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api, Badge, Spinner, Tabs, toast } from "../../_components/ui";
import { ChairConsole } from "./ChairConsole";
import { DelegatePortal } from "./DelegatePortal";
import { DocumentsPanel } from "./DocumentsPanel";
import { LiveDisplay, MODE_LABEL } from "./LiveDisplay";
import { MotionsPanel } from "./MotionsPanel";
import { ReportPanel } from "./ReportPanel";
import { RosterPanel } from "./RosterPanel";
import { useLive } from "./useLive";
import type { Live } from "../../_components/types";

/** Perform a committee action; resolves true on success. */
export type Act = (key: string, body: Record<string, unknown>, success?: string | ((r: unknown) => string | undefined)) => Promise<boolean>;

type TabId = "live" | "roster" | "motions" | "documents" | "report";

export function CommitteeWorkspace({ committeeId }: { committeeId: string }) {
  const { state: s, offline, fatal, refresh, serverNow, apply } = useLive(committeeId);
  const [busy, setBusy] = useState<string | null>(null);
  const [tab, setTab] = useState<TabId>("live");
  const [view, setView] = useState<"staff" | "delegate">("staff");

  useEffect(() => {
    // Restore the tab from the URL hash (client-only; unavailable during SSR).
    const h = window.location.hash.slice(1);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (["live", "roster", "motions", "documents", "report"].includes(h)) setTab(h as TabId);
  }, []);

  const act: Act = useCallback(
    async (key, body, success) => {
      setBusy(key);
      try {
        const r = await api<{ message?: string; state?: Live }>(`/api/session/committees/${committeeId}`, body);
        const msg = typeof success === "function" ? success(r) : success ?? r?.message;
        if (msg) toast.ok(msg);
        if (r?.state) apply(r.state);
        else await refresh();
        return true;
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Action failed");
        await refresh();
        return false;
      } finally {
        setBusy(null);
      }
    },
    [committeeId, refresh, apply]
  );

  if (fatal) {
    return (
      <div className="mx-auto max-w-lg rounded-[20px] border border-white/10 bg-[#111] p-8 text-center">
        <h1 className="mb-2 text-2xl text-white">Committee unavailable</h1>
        <p className="mb-6 text-sm text-white/60">{fatal} Your allocation or role may have changed.</p>
        <Link href="/session" className="btn-ds-secondary">← Back to workspaces</Link>
      </div>
    );
  }
  if (!s) return <div className="flex items-center gap-2 py-20 text-white/50"><Spinner /> Connecting to committee…</div>;

  const isStaff = s.viewer.isStaff;
  const isDelegate = !!s.viewer.delegate;
  const showDelegate = isDelegate && (!isStaff || view === "delegate");
  const canReport = s.viewer.roles.includes("ORGANIZER") || s.viewer.roles.includes("COMMITTEE_HEAD");
  const roleLabel = s.viewer.roles
    .map((r) => ({ ORGANIZER: "Organizer", COMMITTEE_HEAD: "Committee Head", CHAIRPERSON: "Chairperson", DELEGATE: "Delegate" })[r])
    .join(" · ");
  const pendingReq = (s.gsl.requests.length + (s.caucus?.requests.length ?? 0));
  const pendingMotions = s.motions.open.filter((m) => m.status === "SUBMITTED").length;
  const pendingDocs = s.documents.filter((d) => d.status === "SUBMITTED").length;

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-white/45">
            <Link href="/session" className="hover:text-white">← Workspaces</Link>
            {s.viewer.roles.includes("ORGANIZER") && (
              <Link href={`/session/org/${s.committee.conferenceId}`} className="hover:text-white">· Organizer dashboard</Link>
            )}
          </div>
          <span className="section-label mb-1.5 mt-3 block">{s.committee.conferenceTitle}</span>
          <h1 className="text-3xl text-white sm:text-4xl">{s.committee.name}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Badge tone="gold">{roleLabel}</Badge>
            <Badge tone={s.session ? "green" : "muted"}>{MODE_LABEL[s.committee.liveMode]}</Badge>
            {offline && <Badge tone="red">Reconnecting…</Badge>}
          </div>
        </div>
        {isStaff && isDelegate && (
          <div className="flex rounded-[14px] border border-white/10 p-1 text-xs">
            {(["staff", "delegate"] as const).map((v) => (
              <button key={v} onClick={() => setView(v)} className={`rounded-[10px] px-3 py-1.5 ${view === v ? "bg-[#BB8B57] text-[#0A0A0A]" : "text-white/60"}`}>
                {v === "staff" ? "Staff view" : "Delegate view"}
              </button>
            ))}
          </div>
        )}
      </div>

      {showDelegate ? (
        <DelegatePortal s={s} act={act} busy={busy} serverNow={serverNow} refresh={refresh} />
      ) : (
        <>
          <div className="mb-6">
            <LiveDisplay
              s={s}
              serverNow={serverNow}
              busy={busy}
              onTimer={
                s.viewer.canControl && s.session
                  ? (kind, op) => act(`t-${kind}-${op}`, { action: "timer", kind, op, ...(op === "add" ? { seconds: 30 } : {}) })
                  : undefined
              }
            />
          </div>
          <Tabs<TabId>
            value={tab}
            onChange={(t) => {
              setTab(t);
              try { history.replaceState(null, "", `#${t}`); } catch { /* ignore */ }
            }}
            tabs={[
              { id: "live", label: s.viewer.canControl ? "Chair console" : "Proceedings", count: pendingReq || undefined, alert: pendingReq > 0 },
              { id: "roster", label: s.session ? "Roll call & roster" : "Roster", count: s.roster.length },
              { id: "motions", label: "Motions & voting", count: pendingMotions || undefined, alert: pendingMotions > 0 },
              { id: "documents", label: "Documents", count: pendingDocs || s.documents.length, alert: pendingDocs > 0 },
              ...(canReport ? [{ id: "report" as TabId, label: "Report" }] : []),
            ]}
          />
          <div className="mt-6">
            {tab === "live" &&
              (s.viewer.canControl ? (
                <ChairConsole s={s} act={act} busy={busy} />
              ) : (
                <HeadOverview s={s} />
              ))}
            {tab === "roster" && <RosterPanel s={s} act={act} busy={busy} />}
            {tab === "motions" && <MotionsPanel s={s} act={act} busy={busy} />}
            {tab === "documents" && <DocumentsPanel s={s} act={act} busy={busy} refresh={refresh} />}
            {tab === "report" && canReport && <ReportPanel committeeId={committeeId} version={s.version} />}
          </div>
        </>
      )}
    </div>
  );
}

/** Committee Head (no live control): supervision summary. */
function HeadOverview({ s }: { s: NonNullable<ReturnType<typeof useLive>["state"]> }) {
  const chairs = s.staff.filter((x) => x.role === "CHAIRPERSON");
  const noCountry = s.roster.filter((r) => !r.portfolio).length;
  const review = s.roster.filter((r) => "eligibility" in r && r.eligibility === "REVIEW").length;
  const items = [
    { ok: chairs.length > 0, text: chairs.length ? `Chairperson: ${chairs.map((c) => ("email" in c ? c.name ?? c.email : c.name) ?? "assigned").join(", ")}` : "No Chairperson assigned — contact the Organizer" },
    { ok: s.roster.length > 0, text: `${s.roster.length} of ${s.committee.capacity} seats allocated` },
    { ok: noCountry === 0, text: noCountry ? `${noCountry} delegate(s) without a country` : "All delegates have a country" },
    { ok: review === 0, text: review ? `${review} delegate(s) under registration review` : "No registration issues" },
    { ok: !!s.committee.rosterVerifiedAt, text: s.committee.rosterVerifiedAt ? "Roster verified" : "Roster not yet verified (Roster tab)" },
    { ok: s.issues.every((i) => i.resolvedAt), text: `${s.issues.filter((i) => !i.resolvedAt).length} open issue(s) with the Organizer` },
  ];
  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
      <div className="rounded-[20px] border border-white/[0.08] bg-[#111] p-5">
        <span className="section-label mb-1 block">Committee Head</span>
        <h2 className="mb-4 text-2xl text-white">Readiness</h2>
        <ul className="space-y-2 text-sm">
          {items.map((i) => (
            <li key={i.text} className="flex gap-3">
              <span className={i.ok ? "text-emerald-400" : "text-[#BB8B57]"}>{i.ok ? "✓" : "●"}</span>
              <span className={i.ok ? "text-white/60" : "text-white"}>{i.text}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="rounded-[20px] border border-white/[0.08] bg-[#111] p-5 text-sm text-white/60">
        <span className="section-label mb-1 block">Proceedings</span>
        <h2 className="mb-3 text-2xl text-white">Live view</h2>
        <p>The Chairperson operates roll call, speakers, motions and voting. You can follow proceedings above, review documents, verify the roster and flag issues to the Organizer.</p>
        <p className="mt-3">Speakers queued: {s.gsl.queue.length} · Requests pending: {s.gsl.requests.length} · Open motions: {s.motions.open.length}</p>
      </div>
    </div>
  );
}
