"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";
import { Badge, Button, Card, Empty, Field, Modal, Select, SectionTitle, Textarea, fmtDate, humanize } from "../../_components/ui";
import type { Live } from "../../_components/types";
import type { Act } from "./CommitteeWorkspace";

const STATUSES = [
  { id: "PRESENT", label: "Present", short: "P", cls: "bg-emerald-500/20 border-emerald-500/50 text-emerald-200" },
  { id: "PRESENT_AND_VOTING", label: "Present & voting", short: "PV", cls: "bg-sky-500/20 border-sky-500/50 text-sky-200" },
  { id: "ABSENT", label: "Absent", short: "A", cls: "bg-red-500/15 border-red-500/40 text-red-200" },
  { id: "EXCUSED", label: "Excused", short: "E", cls: "bg-white/10 border-white/25 text-white/80" },
] as const;

export function RosterPanel({ s, act, busy }: { s: Live; act: Act; busy: string | null }) {
  const canMark = s.viewer.canControl && !!s.session;
  const [issueFor, setIssueFor] = useState<string | null | undefined>(undefined);
  const a = s.attendanceSummary;
  const isHead = s.viewer.roles.includes("COMMITTEE_HEAD") || s.viewer.roles.includes("ORGANIZER");

  return (
    <div className="space-y-5">
      <Card>
        <SectionTitle
          label={s.session ? `Session ${s.session.number} roll call` : "Committee roster"}
          title={`${s.roster.length} / ${s.committee.capacity} delegates`}
          action={
            canMark && (
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="gold" busy={busy === "allP"} onClick={() => act("allP", { action: "attendanceAll", status: "PRESENT", onlyUnmarked: true })}>
                  Mark unmarked present
                </Button>
                <Button size="sm" variant="ghost" busy={busy === "allA"} onClick={() => act("allA", { action: "attendanceAll", status: "ABSENT", onlyUnmarked: true })}>
                  Mark unmarked absent
                </Button>
              </div>
            )
          }
        />
        {s.session ? (
          <div className="mb-4 flex flex-wrap gap-2 text-xs">
            <Badge tone="green">{a.PRESENT ?? 0} present</Badge>
            <Badge tone="blue">{a.PRESENT_AND_VOTING ?? 0} present &amp; voting</Badge>
            <Badge tone="red">{a.ABSENT ?? 0} absent</Badge>
            <Badge tone="muted">{a.EXCUSED ?? 0} excused</Badge>
            <Badge tone={a.unmarked ? "amber" : "muted"}>{a.unmarked} unmarked</Badge>
          </div>
        ) : (
          <p className="mb-4 text-xs text-white/45">Attendance is taken once a session starts.</p>
        )}

        {s.roster.length === 0 ? (
          <Empty title="No delegates allocated yet">The Organizer allocates delegates from the conference dashboard.</Empty>
        ) : (
          <div className="divide-y divide-white/[0.05] rounded-[14px] border border-white/[0.06]">
            {s.roster.map((r) => (
              <div key={r.participantId} className="flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm text-white">
                    <span className="font-medium">{r.portfolio ?? <span className="text-amber-300">No country</span>}</span>
                    <span className="ml-2 text-white/55">{r.name}</span>
                    {r.category !== "DELEGATE" && <Badge tone="gold" className="ml-2">{humanize(r.category)}</Badge>}
                    {"eligibility" in r && r.eligibility === "REVIEW" && <Badge tone="amber" className="ml-2">Under review</Badge>}
                    {s.committee.vetoPortfolios.some((v) => v.toLowerCase() === r.portfolio?.toLowerCase()) && <Badge tone="red" className="ml-2">Veto</Badge>}
                  </div>
                  {"email" in r && <div className="truncate text-xs text-white/40">{r.institution ?? "—"} · {r.email}</div>}
                  {"syncIssue" in r && r.syncIssue && <div className="text-[11px] text-amber-200/80">{r.syncIssue}</div>}
                </div>
                <div className="flex items-center gap-1">
                  {canMark ? (
                    STATUSES.map((st) => (
                      <button
                        key={st.id}
                        title={st.label}
                        aria-label={`${st.label}: ${r.portfolio ?? r.name}`}
                        aria-pressed={r.attendance === st.id}
                        disabled={busy === `att-${r.participantId}`}
                        onClick={() => act(`att-${r.participantId}`, { action: "attendance", participantId: r.participantId, status: st.id })}
                        className={cn(
                          "h-8 min-w-9 rounded-lg border px-2 text-xs font-semibold transition",
                          r.attendance === st.id ? st.cls : "border-white/10 text-white/40 hover:border-white/30 hover:text-white"
                        )}
                      >
                        {st.short}
                      </button>
                    ))
                  ) : (
                    <span className="text-xs text-white/55">{r.attendance ? STATUSES.find((x) => x.id === r.attendance)?.label : s.session ? "Not marked" : ""}</span>
                  )}
                  {s.viewer.isStaff && (
                    <button onClick={() => setIssueFor(r.participantId)} className="ml-1 rounded-lg px-2 py-1 text-xs text-white/35 hover:bg-white/10 hover:text-[#BB8B57]" title="Flag an issue">
                      ⚑
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
        {canMark && <p className="mt-3 text-[11px] text-white/35">P = present · PV = present &amp; voting (cannot abstain on substantive votes) · A = absent · E = excused</p>}
      </Card>

      {s.viewer.isStaff && (
        <Card>
          <SectionTitle
            label="Supervision"
            title="Roster verification & issues"
            action={<Button size="sm" variant="secondary" onClick={() => setIssueFor(null)}>⚑ Flag issue</Button>}
          />
          <div className="mb-4 flex flex-wrap items-center gap-3 rounded-[14px] border border-white/[0.06] px-4 py-3">
            {s.committee.rosterVerifiedAt ? (
              <span className="text-sm text-emerald-300">✓ Roster &amp; countries verified by {s.committee.rosterVerifiedBy} · {fmtDate(s.committee.rosterVerifiedAt)}</span>
            ) : (
              <span className="text-sm text-white/60">Roster and country assignments not yet verified.</span>
            )}
            <span className="flex-1" />
            {isHead && (
              <Button
                size="sm"
                variant={s.committee.rosterVerifiedAt ? "ghost" : "gold"}
                busy={busy === "verify"}
                onClick={() => act("verify", { action: "verifyRoster", verified: !s.committee.rosterVerifiedAt })}
              >
                {s.committee.rosterVerifiedAt ? "Withdraw verification" : "Mark roster verified"}
              </Button>
            )}
          </div>
          {s.issues.length === 0 ? (
            <p className="text-sm text-white/40">No issues flagged for this committee.</p>
          ) : (
            <ul className="space-y-2">
              {s.issues.map((i) => {
                const who = s.roster.find((r) => r.participantId === i.participantId);
                return (
                  <li key={i.id} className="rounded-[12px] border border-white/[0.06] px-3 py-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-white/45">
                      <Badge tone={i.resolvedAt ? "green" : "amber"}>{i.resolvedAt ? "Resolved" : "Open"}</Badge>
                      {who && <span>{who.portfolio ?? who.name}</span>}
                      <span>· {i.raisedBy} · {fmtDate(i.createdAt)}</span>
                    </div>
                    <div className="mt-1 text-sm text-white">{i.message}</div>
                    {i.resolution && <div className="mt-1 text-xs text-emerald-200/70">Resolution: {i.resolution}</div>}
                  </li>
                );
              })}
            </ul>
          )}
          <p className="mt-3 text-[11px] text-white/35">Issues go to the Organizer, who resolves allocation changes from the conference dashboard.</p>
        </Card>
      )}

      <IssueModal participantId={issueFor} s={s} onClose={() => setIssueFor(undefined)} act={act} busy={busy} />
    </div>
  );
}

function IssueModal({ participantId, s, onClose, act, busy }: { participantId: string | null | undefined; s: Live; onClose: () => void; act: Act; busy: string | null }) {
  const [msg, setMsg] = useState("");
  const [pid, setPid] = useState<string>("");
  if (participantId === undefined) return null;
  const effective = participantId ?? pid;
  return (
    <Modal open onClose={onClose} title="Flag an issue to the Organizer">
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          const ok = await act("issue", { action: "raiseIssue", message: msg, participantId: effective || null });
          if (ok) {
            setMsg("");
            onClose();
          }
        }}
      >
        {participantId === null && (
          <Field label="Delegate (optional)">
            <Select value={pid} onChange={(e) => setPid(e.target.value)}>
              <option value="">— Committee-wide —</option>
              {s.roster.map((r) => <option key={r.participantId} value={r.participantId}>{r.portfolio ?? "No country"} — {r.name}</option>)}
            </Select>
          </Field>
        )}
        {participantId && <p className="text-sm text-white/60">About: {s.roster.find((r) => r.participantId === participantId)?.name}</p>}
        <Field label="Issue"><Textarea required minLength={3} maxLength={1000} value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="e.g. Delegate assigned France but registered for UNHRC; requests change." /></Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" busy={busy === "issue"}>Send to Organizer</Button>
        </div>
      </form>
    </Modal>
  );
}
