"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, Card, Empty, SectionTitle, Spinner, Stat, humanize } from "../../_components/ui";
import type { Report } from "../../_components/types";
import type { OrgCtx } from "./OrganizerDashboard";

type Summary = { committees: (Report["committee"] & { totals: Report["totals"]; sessions: number })[] };

export function ReportsTab({ ctx }: { ctx: OrgCtx }) {
  const { data, conferenceId } = ctx;
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<Summary>(`/api/session/conferences/${conferenceId}/export?type=summary`).then(setSummary).catch((e) => setError(e.message));
  }, [conferenceId]);
  const s = data.summary;
  const totals = summary?.committees.reduce(
    (a, c) => ({
      sessions: a.sessions + c.totals.sessions,
      speeches: a.speeches + c.totals.speeches,
      motions: a.motions + c.totals.motions,
      votes: a.votes + c.totals.votes,
      documents: a.documents + c.totals.documents,
    }),
    { sessions: 0, speeches: 0, motions: 0, votes: 0, documents: 0 }
  );

  return (
    <div className="space-y-6">
      <Card>
        <SectionTitle label="Conference report" title="Allocation & readiness" />
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Participants" value={s.total} sub={`${s.imported} imported · ${s.vip + s.complimentary + s.press} manual`} />
          <Stat label="Allocated" value={`${s.allocated}`} sub={`of ${s.eligible} eligible`} tone="gold" />
          <Stat label="Unassigned" value={s.unassigned} tone={s.unassigned ? "red" : "default"} />
          <Stat label="Staffing gaps" value={s.committeesWithoutChair + s.committeesWithoutHead} sub={`${s.committeesWithoutChair} chair · ${s.committeesWithoutHead} head`} />
        </div>
        <div className="mt-5 flex flex-wrap gap-2">
          <a className="btn-ds-secondary !rounded-[14px] !px-4 !py-2 !text-sm" href={`/api/session/conferences/${conferenceId}/export?type=allocations`}>
            ⬇ Allocations (CSV)
          </a>
          <a className="btn-ds-secondary !rounded-[14px] !px-4 !py-2 !text-sm" href={`/api/session/conferences/${conferenceId}/export?type=participation`}>
            ⬇ Participation — all committees (CSV)
          </a>
        </div>
      </Card>

      <Card>
        <SectionTitle label="Proceedings" title="Committee activity" />
        {error && <p className="text-sm text-red-300">{error}</p>}
        {!summary && !error && <div className="flex items-center gap-2 text-sm text-white/50"><Spinner /> Loading…</div>}
        {summary && summary.committees.length === 0 && <Empty title="No committees yet" />}
        {summary && totals && summary.committees.length > 0 && (
          <>
            <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-5">
              <Stat label="Sessions" value={totals.sessions} />
              <Stat label="Speeches" value={totals.speeches} />
              <Stat label="Motions" value={totals.motions} />
              <Stat label="Votes" value={totals.votes} />
              <Stat label="Documents" value={totals.documents} />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-sm">
                <thead>
                  <tr className="border-b border-white/[0.08] text-left text-[11px] uppercase tracking-[0.12em] text-white/45">
                    <th className="py-2 pr-3">Committee</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 pr-3 text-right">Delegates</th>
                    <th className="py-2 pr-3 text-right">Sessions</th>
                    <th className="py-2 pr-3 text-right">Speeches</th>
                    <th className="py-2 pr-3 text-right">Motions (passed)</th>
                    <th className="py-2 pr-3 text-right">Votes</th>
                    <th className="py-2 pr-3 text-right">Docs</th>
                    <th className="py-2"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05]">
                  {summary.committees.map((c) => (
                    <tr key={c.id}>
                      <td className="py-2.5 pr-3 text-white">{c.name}</td>
                      <td className="py-2.5 pr-3 text-white/60">{humanize(c.status)}</td>
                      <td className="py-2.5 pr-3 text-right">{c.totals.delegates}/{c.capacity}</td>
                      <td className="py-2.5 pr-3 text-right">{c.totals.sessions}</td>
                      <td className="py-2.5 pr-3 text-right">{c.totals.speeches}</td>
                      <td className="py-2.5 pr-3 text-right">{c.totals.motions} ({c.totals.motionsPassed})</td>
                      <td className="py-2.5 pr-3 text-right">{c.totals.votes}</td>
                      <td className="py-2.5 pr-3 text-right">{c.totals.documents}</td>
                      <td className="py-2.5 text-right">
                        <Link className="text-xs text-[#BB8B57] hover:underline" href={`/session/committee/${c.id}#report`}>Full report →</Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
