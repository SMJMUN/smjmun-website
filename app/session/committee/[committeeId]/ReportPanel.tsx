"use client";

import { useEffect, useState } from "react";
import { api, Badge, Card, Empty, SectionTitle, Spinner, Stat, fmtDate, humanize } from "../../_components/ui";
import type { Report } from "../../_components/types";

const fmtSec = (s: number) => (s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`);

export function ReportPanel({ committeeId, version }: { committeeId: string; version: number }) {
  const [r, setR] = useState<Report | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    api<Report>(`/api/session/committees/${committeeId}/report`).then(setR).catch((e) => setErr(e.message));
  }, [committeeId, version]);

  if (err) return <Card><p className="text-sm text-red-300">{err}</p></Card>;
  if (!r) return <div className="flex items-center gap-2 py-10 text-sm text-white/50"><Spinner /> Building report…</div>;
  const t = r.totals;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-white/55">Generated from the committee activity record — attendance, speeches, motions, votes and documents.</p>
        <a className="btn-ds-secondary !rounded-[14px] !px-4 !py-2 !text-sm" href={`/api/session/committees/${committeeId}/report?format=csv`}>⬇ Participation CSV</a>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
        <Stat label="Sessions" value={t.sessions} />
        <Stat label="Speeches" value={t.speeches} sub={fmtSec(t.speakingSec)} />
        <Stat label="Motions" value={t.motions} sub={`${t.motionsPassed} passed · ${t.motionsFailed} failed`} />
        <Stat label="Votes" value={t.votes} />
        <Stat label="Caucuses" value={t.moderatedCaucuses + t.unmoderatedCaucuses} sub={`${t.moderatedCaucuses} mod · ${t.unmoderatedCaucuses} unmod`} />
        <Stat label="Documents" value={t.documents} />
        <Stat label="Open issues" value={t.openIssues} tone={t.openIssues ? "red" : "default"} />
      </div>

      <Card className="overflow-hidden p-0">
        <div className="p-5 pb-0"><SectionTitle label="Participation" title="Delegate record" /></div>
        {r.participation.length === 0 ? (
          <div className="p-5"><Empty title="No delegates" /></div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-sm">
              <thead>
                <tr className="border-b border-white/[0.08] text-left text-[11px] uppercase tracking-[0.12em] text-white/45">
                  <th className="px-5 py-2.5">Country / delegate</th>
                  <th className="px-2 py-2.5">Attendance</th>
                  <th className="px-2 py-2.5 text-right">GSL</th>
                  <th className="px-2 py-2.5 text-right">Caucus</th>
                  <th className="px-2 py-2.5 text-right">Time</th>
                  <th className="px-2 py-2.5 text-right">Motions</th>
                  <th className="px-5 py-2.5 text-right">Docs</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {r.participation.map((p) => (
                  <tr key={p.participantId} className={p.current ? "" : "opacity-60"}>
                    <td className="px-5 py-2.5">
                      <div className="text-white">{p.portfolio ?? "—"} {!p.current && <Badge className="ml-1">Former</Badge>}</div>
                      <div className="text-xs text-white/45">{p.name}{p.institution ? ` · ${p.institution}` : ""}</div>
                    </td>
                    <td className="px-2 py-2.5">
                      <div className="flex gap-1">
                        {p.attendance.map((a, i) => (
                          <span
                            key={i}
                            title={`Session ${i + 1}: ${a ? humanize(a) : "not marked"}`}
                            className={`size-3 rounded-sm ${a === "PRESENT" || a === "PRESENT_AND_VOTING" ? "bg-emerald-400" : a === "ABSENT" ? "bg-red-400" : a === "EXCUSED" ? "bg-white/40" : "bg-white/10"}`}
                          />
                        ))}
                        {p.attendanceRate !== null && <span className="ml-1 text-xs text-white/50">{p.attendanceRate}%</span>}
                      </div>
                    </td>
                    <td className="px-2 py-2.5 text-right">{p.gslSpeeches}</td>
                    <td className="px-2 py-2.5 text-right">{p.caucusSpeeches}</td>
                    <td className="px-2 py-2.5 text-right text-white/70">{fmtSec(p.speakingSec)}</td>
                    <td className="px-2 py-2.5 text-right">{p.motionsProposed}{p.motionsPassed ? <span className="text-emerald-300"> ({p.motionsPassed}✓)</span> : null}</td>
                    <td className="px-5 py-2.5 text-right">{p.documents}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card>
          <SectionTitle label="Decisions" title="Votes" />
          {r.votes.length === 0 ? <p className="text-sm text-white/40">No votes held.</p> : (
            <ul className="divide-y divide-white/[0.05]">
              {r.votes.map((v) => (
                <li key={v.id} className="flex items-center gap-2 py-2 text-sm">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-white">{v.title}</div>
                    <div className="text-xs text-white/40">{humanize(v.type)} · {humanize(v.threshold)} · {fmtDate(v.openedAt)}</div>
                  </div>
                  <span className="text-xs tabular-nums text-white/60">{v.yes}–{v.no}–{v.abstain}</span>
                  <Badge tone={v.status === "CANCELLED" ? "muted" : v.outcome === "PASSED" ? "green" : "red"}>{v.status === "CANCELLED" ? "Cancelled" : v.outcome ?? "Open"}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card>
          <SectionTitle label="Procedure" title="Motions" />
          {r.motions.length === 0 ? <p className="text-sm text-white/40">No motions recorded.</p> : (
            <ul className="max-h-[420px] divide-y divide-white/[0.05] overflow-y-auto">
              {r.motions.map((m) => (
                <li key={m.id} className="flex items-center gap-2 py-2 text-sm">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-white">{m.label}</div>
                    <div className="text-xs text-white/40">{m.proposer} · {fmtDate(m.createdAt)}{m.ruling ? ` · ${m.ruling}` : ""}</div>
                  </div>
                  <Badge tone={m.status === "PASSED" ? "green" : m.status === "FAILED" || m.status === "REJECTED" ? "red" : "muted"}>{humanize(m.status)}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card>
          <SectionTitle label="Sessions" title="Attendance by session" />
          {r.sessions.length === 0 ? <p className="text-sm text-white/40">No sessions yet.</p> : (
            <ul className="divide-y divide-white/[0.05] text-sm">
              {r.sessions.map((s) => (
                <li key={s.number} className="flex flex-wrap items-center gap-2 py-2">
                  <span className="text-white">Session {s.number}{s.title ? ` — ${s.title}` : ""}</span>
                  <span className="text-xs text-white/40">{fmtDate(s.startedAt)}{s.endedAt ? ` → ${fmtDate(s.endedAt)}` : " (in progress)"}</span>
                  <span className="flex-1" />
                  <span className="text-xs text-white/60">{s.present} present · {s.absent} absent · {s.excused} excused</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card>
          <SectionTitle label="Documents" title="Submissions" />
          {r.documents.length === 0 ? <p className="text-sm text-white/40">No documents.</p> : (
            <ul className="divide-y divide-white/[0.05] text-sm">
              {r.documents.map((d) => (
                <li key={d.id} className="flex items-center gap-2 py-2">
                  <div className="min-w-0 flex-1"><div className="truncate text-white">{d.title}</div><div className="text-xs text-white/40">{humanize(d.type)} · {d.submittedBy}</div></div>
                  <Badge>{humanize(d.status)}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
