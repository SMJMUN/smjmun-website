"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";
import { Badge, Button, Card, Checkbox, Empty, Field, Input, Modal, Select, SectionTitle, Textarea, fmtDate, humanize, useConfirm } from "../../_components/ui";
import type { Live } from "../../_components/types";
import type { Act } from "./CommitteeWorkspace";
import { CaucusModal } from "./ChairConsole";

export const MOTION_TYPES: { id: string; label: string; total?: boolean; speaking?: boolean }[] = [
  { id: "MODERATED_CAUCUS", label: "Moderated caucus", total: true, speaking: true },
  { id: "UNMODERATED_CAUCUS", label: "Unmoderated caucus", total: true },
  { id: "EXTEND_CAUCUS", label: "Extend current caucus", total: true },
  { id: "SET_SPEAKING_TIME", label: "Set speaking time", speaking: true },
  { id: "OPEN_GSL", label: "Open the General Speakers' List" },
  { id: "INTRODUCE_DOCUMENT", label: "Introduce working paper / draft resolution" },
  { id: "CLOSE_DEBATE", label: "Close debate" },
  { id: "SUSPEND_MEETING", label: "Suspend meeting" },
  { id: "ADJOURN_MEETING", label: "Adjourn meeting" },
  { id: "OTHER", label: "Other" },
];
export const motionName = (t: string) => MOTION_TYPES.find((m) => m.id === t)?.label ?? humanize(t);

export function motionSummary(m: { type: string; topic: string | null; totalDurationSec: number | null; speakingTimeSec: number | null }) {
  const bits = [motionName(m.type)];
  if (m.totalDurationSec) bits.push(`${+(m.totalDurationSec / 60).toFixed(1)} min`);
  if (m.speakingTimeSec) bits.push(`${m.speakingTimeSec}s each`);
  return bits.join(" · ");
}

const STATUS_TONE: Record<string, "gold" | "green" | "red" | "amber" | "muted" | "blue"> = {
  SUBMITTED: "amber", PENDING: "gold", VOTING: "blue", PASSED: "green", FAILED: "red", REJECTED: "red", WITHDRAWN: "muted",
};

export function MotionsPanel({ s, act, busy }: { s: Live; act: Act; busy: string | null }) {
  const [recording, setRecording] = useState(false);
  const [voteFor, setVoteFor] = useState<null | { motionId?: string; title?: string }>(null);
  const [enact, setEnact] = useState<Live["motions"]["open"][number] | null>(null);
  const control = s.viewer.canControl;
  const { confirm, confirmNode } = useConfirm();

  return (
    <div className="space-y-5">
      {s.vote && <VoteControl s={s} act={act} busy={busy} />}

      <Card>
        <SectionTitle
          label="Motions on the floor"
          title={`${s.motions.open.length} open motion(s)`}
          action={
            control && s.session && (
              <div className="flex flex-wrap gap-2">
                {s.motions.open.some((m) => m.status !== "VOTING") && (
                  <Button size="sm" variant="ghost" onClick={async () => { if (await confirm("Rule all pending motions out of order (e.g. after a motion passes)?")) act("clear", { action: "clearMotions" }); }}>Clear pending</Button>
                )}
                <Button size="sm" variant="secondary" disabled={!!s.vote} onClick={() => setVoteFor({})}>Open substantive vote</Button>
                <Button size="sm" variant="gold" onClick={() => setRecording(true)}>+ Record motion</Button>
              </div>
            )
          }
        />
        <p className="-mt-2 mb-3 text-[11px] text-white/35">Ordered by precedence (most disruptive first; longer caucuses first). Final precedence follows the approved Rules of Procedure.</p>
        {s.motions.open.length === 0 ? (
          <Empty title="No open motions">{s.session ? "Delegates' motions appear here for the Chair to entertain." : "Start a session to take motions."}</Empty>
        ) : (
          <ul className="space-y-2">
            {s.motions.open.map((m, i) => (
              <li key={m.id} className={cn("rounded-[14px] border px-3 py-3", m.status === "SUBMITTED" ? "border-amber-500/25 bg-amber-500/[0.04]" : "border-white/[0.08]")}>
                <div className="flex flex-wrap items-start gap-2">
                  <span className="w-5 pt-0.5 text-xs tabular-nums text-white/35">{i + 1}</span>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-white">{motionSummary(m)}</div>
                    {m.topic && <div className="text-sm text-white/70">“{m.topic}”</div>}
                    {m.details && <div className="text-xs text-white/50">{m.details}</div>}
                    <div className="mt-1 text-xs text-white/40">Proposed by {m.proposer} · {fmtDate(m.createdAt)}</div>
                  </div>
                  <Badge tone={STATUS_TONE[m.status]}>{m.status === "SUBMITTED" ? "Awaiting chair" : humanize(m.status)}</Badge>
                </div>
                {control && m.status !== "VOTING" && (
                  <div className="mt-2 flex flex-wrap gap-1.5 pl-7">
                    {m.status === "SUBMITTED" && <Button size="sm" variant="secondary" busy={busy === `ent-${m.id}`} onClick={() => act(`ent-${m.id}`, { action: "entertainMotion", motionId: m.id })}>Entertain</Button>}
                    <Button size="sm" variant="gold" disabled={!!s.vote} onClick={() => setVoteFor({ motionId: m.id, title: motionSummary(m) + (m.topic ? ` — ${m.topic}` : "") })}>Put to vote</Button>
                    <Button size="sm" variant="ghost" busy={busy === `pass-${m.id}`} onClick={() => act(`pass-${m.id}`, { action: "resolveMotion", motionId: m.id, outcome: "PASSED" })}>Pass (no objection)</Button>
                    <Button size="sm" variant="ghost" busy={busy === `fail-${m.id}`} onClick={() => act(`fail-${m.id}`, { action: "resolveMotion", motionId: m.id, outcome: "FAILED" })}>Fail</Button>
                    <Button size="sm" variant="ghost" className="!text-red-300/80" busy={busy === `rule-${m.id}`} onClick={() => act(`rule-${m.id}`, { action: "ruleMotion", motionId: m.id, ruling: "Ruled out of order" })}>Out of order</Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <SectionTitle label="Record" title="Recent motions" />
        {s.motions.resolved.length === 0 ? (
          <p className="text-sm text-white/40">No resolved motions yet.</p>
        ) : (
          <ul className="divide-y divide-white/[0.05]">
            {s.motions.resolved.map((m) => {
              const enactable = control && m.status === "PASSED" && !m.enacted && (m.type === "MODERATED_CAUCUS" || m.type === "UNMODERATED_CAUCUS") && !s.caucus && !!s.session;
              return (
                <li key={m.id} className="flex flex-wrap items-center gap-2 py-2">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm text-white/85">{motionSummary(m)}{m.topic ? ` — ${m.topic}` : ""}</div>
                    <div className="text-xs text-white/40">{m.proposer}{m.ruling ? ` · ${m.ruling}` : ""}</div>
                  </div>
                  <Badge tone={STATUS_TONE[m.status]}>{humanize(m.status)}</Badge>
                  {enactable && <Button size="sm" variant="primary" onClick={() => setEnact(m)}>Start caucus ▸</Button>}
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {recording && <RecordMotionModal s={s} onClose={() => setRecording(false)} act={act} busy={busy} />}
      {voteFor && <OpenVoteModal s={s} preset={voteFor} onClose={() => setVoteFor(null)} act={act} busy={busy} />}
      {enact && <CaucusModal kind={enact.type === "MODERATED_CAUCUS" ? "mod" : "unmod"} motion={enact} s={s} onClose={() => setEnact(null)} act={act} busy={busy} />}
      {confirmNode}
    </div>
  );
}

function VoteControl({ s, act, busy }: { s: Live; act: Act; busy: string | null }) {
  const v = s.vote!;
  const { confirm, confirmNode } = useConfirm();
  if (!s.viewer.isStaff || !v.tally || !v.ballots) return null;
  const choices = ["YES", "NO", ...(v.allowAbstain ? ["ABSTAIN"] : [])] as const;
  const missing = v.eligibleCount - v.castCount;
  return (
    <Card className="border-sky-500/30">
      <SectionTitle
        label={`${humanize(v.type)} vote · ${humanize(v.threshold)}${v.applyVeto ? " · veto applies" : ""}`}
        title={v.title}
        action={
          s.viewer.canControl && (
            <div className="flex gap-2">
              <Button size="sm" variant="ghost" busy={busy === "cancelV"} onClick={async () => { if (await confirm("Cancel this vote? Ballots are discarded and any linked motion returns to pending.", true)) act("cancelV", { action: "cancelVote" }); }}>Cancel vote</Button>
              <Button
                size="sm"
                variant="primary"
                busy={busy === "closeV"}
                onClick={async () => {
                  if (missing > 0 && !(await confirm(`${missing} eligible delegate(s) have not voted. Close the vote anyway? Non-votes are not counted.`))) return;
                  act("closeV", { action: "closeVote" }, (r) => `Vote ${(r as { outcome?: string }).outcome?.toLowerCase()}`);
                }}
              >
                Close &amp; count
              </Button>
            </div>
          )
        }
      />
      <div className="mb-4 grid grid-cols-4 gap-2 text-center">
        <Tally label="Yes" n={v.tally.yes} cls="text-emerald-300" />
        <Tally label="No" n={v.tally.no} cls="text-red-300" />
        <Tally label="Abstain" n={v.tally.abstain} cls="text-white/70" />
        <Tally label="Not voted" n={missing} cls="text-amber-300" />
      </div>
      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
        {v.ballots.map((b) => (
          <div key={b.participantId} className="flex items-center gap-2 rounded-[12px] border border-white/[0.06] px-2.5 py-1.5">
            <span className="min-w-0 flex-1 truncate text-sm text-white">{b.label}{b.veto && v.applyVeto && <span className="ml-1 text-[10px] text-red-300">VETO</span>}</span>
            {s.viewer.canControl ? (
              <div className="flex gap-1">
                {choices.map((c) => (
                  <button
                    key={c}
                    aria-pressed={b.choice === c}
                    onClick={() => act(`b-${b.participantId}`, { action: "recordBallot", participantId: b.participantId, choice: b.choice === c ? null : c })}
                    className={cn(
                      "h-7 rounded-md border px-1.5 text-[11px] font-semibold",
                      b.choice === c
                        ? c === "YES" ? "border-emerald-500/60 bg-emerald-500/20 text-emerald-200" : c === "NO" ? "border-red-500/60 bg-red-500/20 text-red-200" : "border-white/40 bg-white/15 text-white"
                        : "border-white/10 text-white/35 hover:text-white"
                    )}
                  >
                    {c === "ABSTAIN" ? "Abs" : c === "YES" ? "Y" : "N"}
                  </button>
                ))}
              </div>
            ) : (
              <span className="text-xs text-white/60">{b.choice ?? "—"}</span>
            )}
          </div>
        ))}
      </div>
      <p className="mt-3 text-[11px] text-white/35">Delegates vote from their portal; the Chair may record placard / roll-call votes on their behalf. Tallies are hidden from delegates until the vote closes.</p>
      {confirmNode}
    </Card>
  );
}

function Tally({ label, n, cls }: { label: string; n: number; cls: string }) {
  return (
    <div className="rounded-[12px] bg-white/[0.03] py-2">
      <div className={cn("font-[family-name:var(--font-playfair)] text-2xl font-bold", cls)}>{n}</div>
      <div className="text-[10px] uppercase tracking-[0.14em] text-white/40">{label}</div>
    </div>
  );
}

export function MotionFields({ f, setF }: { f: MotionForm; setF: (f: MotionForm) => void }) {
  const t = MOTION_TYPES.find((m) => m.id === f.type)!;
  return (
    <>
      <Field label="Motion">
        <Select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>
          {MOTION_TYPES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
        </Select>
      </Field>
      {(t.total || t.speaking) && (
        <div className="grid grid-cols-2 gap-3">
          {t.total && <Field label={f.type === "EXTEND_CAUCUS" ? "Extension (minutes)" : "Total time (minutes)"}><Input type="number" step="0.5" min={0.5} max={240} required value={f.totalMin} onChange={(e) => setF({ ...f, totalMin: e.target.value })} /></Field>}
          {t.speaking && <Field label="Speaking time (seconds)"><Input type="number" min={10} max={1800} required value={f.speakingSec} onChange={(e) => setF({ ...f, speakingSec: e.target.value })} /></Field>}
        </div>
      )}
      <Field label={f.type === "MODERATED_CAUCUS" ? "Topic" : "Topic / purpose (optional)"}>
        <Input value={f.topic} onChange={(e) => setF({ ...f, topic: e.target.value })} maxLength={300} required={f.type === "MODERATED_CAUCUS"} />
      </Field>
      <Field label="Details (optional)"><Textarea className="!min-h-[60px]" value={f.details} onChange={(e) => setF({ ...f, details: e.target.value })} maxLength={1000} /></Field>
    </>
  );
}

export type MotionForm = { type: string; topic: string; totalMin: string; speakingSec: string; details: string };
export const emptyMotion: MotionForm = { type: "MODERATED_CAUCUS", topic: "", totalMin: "10", speakingSec: "60", details: "" };

export function motionPayload(f: MotionForm) {
  const t = MOTION_TYPES.find((m) => m.id === f.type)!;
  return {
    type: f.type,
    topic: f.topic || null,
    totalSec: t.total ? Math.round(Number(f.totalMin) * 60) : null,
    speakingSec: t.speaking ? Number(f.speakingSec) : null,
    details: f.details || null,
  };
}

function RecordMotionModal({ s, onClose, act, busy }: { s: Live; onClose: () => void; act: Act; busy: string | null }) {
  const [f, setF] = useState<MotionForm>(emptyMotion);
  const [proposer, setProposer] = useState("");
  return (
    <Modal open onClose={onClose} title="Record a motion from the floor">
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          const ok = await act("rec", { action: "recordMotion", ...motionPayload(f), proposerId: proposer || null }, "Motion recorded");
          if (ok) onClose();
        }}
      >
        <Field label="Proposed by">
          <Select value={proposer} onChange={(e) => setProposer(e.target.value)}>
            <option value="">Chair / not recorded</option>
            {s.roster.filter((r) => r.category !== "PRESS").map((r) => <option key={r.participantId} value={r.participantId}>{r.portfolio ?? r.name}</option>)}
          </Select>
        </Field>
        <MotionFields f={f} setF={setF} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" busy={busy === "rec"}>Record motion</Button>
        </div>
      </form>
    </Modal>
  );
}

function OpenVoteModal({ s, preset, onClose, act, busy }: { s: Live; preset: { motionId?: string; title?: string }; onClose: () => void; act: Act; busy: string | null }) {
  const isMotion = !!preset.motionId;
  const [title, setTitle] = useState(preset.title ?? "");
  const [type, setType] = useState(isMotion ? "PROCEDURAL" : "SUBSTANTIVE");
  const [threshold, setThreshold] = useState("SIMPLE_MAJORITY");
  const [documentId, setDocumentId] = useState("");
  const [veto, setVeto] = useState(s.committee.vetoPortfolios.length > 0);
  const docs = s.documents.filter((d) => ["DRAFT_RESOLUTION", "AMENDMENT", "WORKING_PAPER"].includes(d.type) && !["PASSED", "FAILED"].includes(d.status));
  return (
    <Modal open onClose={onClose} title={isMotion ? "Put motion to a vote" : "Open substantive vote"}>
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          const ok = await act("openV", {
            action: "openVote",
            title,
            type,
            threshold,
            motionId: preset.motionId ?? null,
            documentId: documentId || null,
            applyVeto: type === "SUBSTANTIVE" && veto,
          }, "Voting is open");
          if (ok) onClose();
        }}
      >
        <Field label="Question"><Input required={!isMotion} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder="e.g. Draft Resolution 1.1 as a whole" /></Field>
        {!isMotion && docs.length > 0 && (
          <Field label="Document voted on (optional)" hint="Its status is set to passed / failed when the vote closes.">
            <Select value={documentId} onChange={(e) => { setDocumentId(e.target.value); const d = docs.find((x) => x.id === e.target.value); if (d && !title) setTitle(d.title); }}>
              <option value="">—</option>
              {docs.map((d) => <option key={d.id} value={d.id}>{d.title} ({humanize(d.type)})</option>)}
            </Select>
          </Field>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Vote type">
            <Select value={type} onChange={(e) => setType(e.target.value)} disabled={isMotion}>
              <option value="PROCEDURAL">Procedural (no abstentions)</option>
              <option value="SUBSTANTIVE">Substantive</option>
            </Select>
          </Field>
          <Field label="Required majority">
            <Select value={threshold} onChange={(e) => setThreshold(e.target.value)}>
              <option value="SIMPLE_MAJORITY">Simple majority</option>
              <option value="TWO_THIRDS">Two-thirds</option>
              <option value="UNANIMOUS">Unanimous</option>
            </Select>
          </Field>
        </div>
        {type === "SUBSTANTIVE" && s.committee.vetoPortfolios.length > 0 && (
          <Checkbox label={`Apply veto (${s.committee.vetoPortfolios.join(", ")})`} checked={veto} onChange={(e) => setVeto(e.target.checked)} />
        )}
        <p className="text-xs text-white/45">
          Eligible voters: the {s.attendanceSummary.present} delegate(s) marked present in this session (press excluded). Majorities are counted on Yes vs No; abstentions{type === "SUBSTANTIVE" && s.committee.substantiveAbstain ? " are allowed but" : ""} are not counted as votes cast.
        </p>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" busy={busy === "openV"}>Open voting</Button>
        </div>
      </form>
    </Modal>
  );
}
