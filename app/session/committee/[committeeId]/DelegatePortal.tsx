"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";
import { Badge, Button, Card, Empty, Input, Modal, SectionTitle, humanize } from "../../_components/ui";
import type { Live } from "../../_components/types";
import type { Act } from "./CommitteeWorkspace";
import { DocumentsPanel } from "./DocumentsPanel";
import { LiveDisplay } from "./LiveDisplay";
import { MotionFields, emptyMotion, motionPayload, motionSummary, type MotionForm } from "./MotionsPanel";

export function DelegatePortal({ s, act, busy, serverNow, refresh }: { s: Live; act: Act; busy: string | null; serverNow: () => number; refresh: () => void }) {
  const me = s.viewer.delegate!;
  const isPress = me.category === "PRESS";
  return (
    <div className="space-y-5">
      <Card className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
        <div className="min-w-0">
          <span className="section-label mb-1 block">Your assignment</span>
          <div className="font-[family-name:var(--font-playfair)] text-3xl font-bold text-white sm:text-4xl">
            {me.portfolio ?? (isPress ? "Press corps" : <span className="text-white/50">Country to be assigned</span>)}
          </div>
          <div className="mt-1 text-sm text-white/60">{me.name} · {s.committee.name}{s.committee.abbreviation ? ` (${s.committee.abbreviation})` : ""}</div>
          {s.committee.agenda && <p className="mt-3 text-sm leading-relaxed text-white/55"><span className="text-[#BB8B57]">Agenda · </span>{s.committee.agenda}</p>}
        </div>
        <div className="flex flex-wrap gap-2 sm:flex-col sm:items-end">
          {me.category !== "DELEGATE" && <Badge tone="gold">{humanize(me.category)}</Badge>}
          {s.session && <Badge tone={me.attendance ? (me.attendance === "ABSENT" ? "red" : "green") : "amber"}>{me.attendance ? humanize(me.attendance) : "Attendance not marked"}</Badge>}
          {s.committee.vetoPortfolios.some((v) => v.toLowerCase() === me.portfolio?.toLowerCase()) && <Badge tone="red">Veto power</Badge>}
        </div>
      </Card>

      <LiveDisplay s={s} serverNow={serverNow} />

      {!isPress && s.vote && <VotePanel s={s} act={act} busy={busy} />}

      {isPress ? (
        <Card><p className="text-sm text-white/60">As press you can follow proceedings and access shared documents. Speaking, motions and voting are reserved for delegates.</p></Card>
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <SpeakPanel s={s} act={act} busy={busy} />
          <MyMotions s={s} act={act} busy={busy} />
        </div>
      )}

      <DocumentsPanel s={s} act={act} busy={busy} refresh={refresh} />
    </div>
  );
}

function VotePanel({ s, act, busy }: { s: Live; act: Act; busy: string | null }) {
  const v = s.vote!;
  if (!v.myEligible) {
    return (
      <Card className="border-sky-500/30">
        <p className="text-sm text-white/65">A vote is in progress. You are not eligible for this vote (only delegates marked present when it opened may vote).</p>
      </Card>
    );
  }
  const choices = [
    { id: "YES", label: "Yes", cls: "border-emerald-500/60 bg-emerald-500/15 text-emerald-200" },
    { id: "NO", label: "No", cls: "border-red-500/60 bg-red-500/15 text-red-200" },
    ...(v.myCanAbstain ? [{ id: "ABSTAIN", label: "Abstain", cls: "border-white/40 bg-white/10 text-white" }] : []),
  ];
  return (
    <Card className="border-sky-500/40">
      <SectionTitle label={`Cast your vote · ${humanize(v.type)}`} title={v.title} />
      <div className={cn("grid gap-3", choices.length === 3 ? "grid-cols-3" : "grid-cols-2")}>
        {choices.map((c) => (
          <button
            key={c.id}
            disabled={busy === "vote"}
            aria-pressed={v.myChoice === c.id}
            onClick={() => act("vote", { action: "vote", choice: c.id })}
            className={cn(
              "h-16 rounded-[16px] border text-lg font-semibold transition disabled:opacity-50",
              v.myChoice === c.id ? c.cls : "border-white/15 text-white/70 hover:border-white/40 hover:text-white"
            )}
          >
            {c.label}
          </button>
        ))}
      </div>
      <p className="mt-3 text-xs text-white/45">
        {v.myChoice ? `Recorded: ${humanize(v.myChoice)}. You can change it until the Chair closes the vote.` : "You have not voted yet."}
        {!v.allowAbstain ? " Abstentions are not permitted on this vote." : !v.myCanAbstain ? " You are marked Present and Voting, so you cannot abstain." : ""}
      </p>
    </Card>
  );
}

function SpeakPanel({ s, act, busy }: { s: Live; act: Act; busy: string | null }) {
  const me = s.viewer.delegate!;
  const [note, setNote] = useState("");
  const list = s.caucus ? (s.caucus.moderated ? "CAUCUS" : null) : "GSL";
  const src = s.caucus ? s.caucus : s.gsl;
  const mine = [...src.requests, ...src.queue].find((e) => e.participantId === me.participantId);
  const position = src.queue.findIndex((e) => e.participantId === me.participantId);
  const speaking = src.current?.participantId === me.participantId;
  const canRequest = !!s.session && !!list && !s.vote && s.committee.liveMode !== "SUSPENDED" && s.committee.liveMode !== "ROLL_CALL";

  return (
    <Card>
      <SectionTitle label="Speaking" title={s.caucus?.moderated ? "Caucus speakers" : "General Speakers' List"} />
      {speaking ? (
        <div className="rounded-[14px] border border-emerald-500/40 bg-emerald-500/10 p-4 text-emerald-200">You have the floor.</div>
      ) : mine ? (
        <div className="space-y-3">
          <div className="rounded-[14px] border border-[#BB8B57]/40 bg-[#BB8B57]/[0.07] p-4">
            <div className="text-sm text-white">
              {mine.status === "REQUESTED" ? "Request sent — waiting for the Chair." : `You are #${position + 1} in the queue.`}
            </div>
            {mine.note && <div className="mt-1 text-xs text-white/50">“{mine.note}”</div>}
          </div>
          <Button size="sm" variant="ghost" busy={busy === "wd"} onClick={() => act("wd", { action: "withdrawSpeak", entryId: mine.id })}>Withdraw</Button>
        </div>
      ) : canRequest ? (
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            const ok = await act("req", { action: "requestSpeak", list, note: note || null });
            if (ok) setNote("");
          }}
        >
          <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="Optional note for the Chair (e.g. topic)" />
          <Button type="submit" variant="primary" size="lg" className="w-full" busy={busy === "req"}>Request to speak</Button>
          <p className="text-[11px] text-white/40">The Chair decides recognition and the order of speakers.</p>
        </form>
      ) : (
        <p className="text-sm text-white/45">
          {!s.session ? "The committee is not in session." : s.vote ? "Voting in progress." : s.caucus && !s.caucus.moderated ? "Unmoderated caucus — no speakers' list." : s.committee.liveMode === "ROLL_CALL" ? "Roll call in progress." : "Speaking requests are paused."}
        </p>
      )}
    </Card>
  );
}

function MyMotions({ s, act, busy }: { s: Live; act: Act; busy: string | null }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState<MotionForm>(emptyMotion);
  const floor = s.motions.open;
  return (
    <Card>
      <SectionTitle
        label="Motions"
        title="Points & motions"
        action={<Button size="sm" variant="gold" disabled={!s.session} onClick={() => setOpen(true)}>+ Submit motion</Button>}
      />
      {floor.length === 0 ? (
        <Empty title="No motions on the floor" />
      ) : (
        <ul className="space-y-2">
          {floor.map((m) => (
            <li key={m.id} className="flex items-center gap-2 rounded-[12px] border border-white/[0.08] px-3 py-2">
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm text-white">{motionSummary(m)}</div>
                <div className="truncate text-xs text-white/45">{m.topic ? `“${m.topic}” · ` : ""}{m.mine ? "You" : m.proposer}</div>
              </div>
              <Badge tone={m.status === "SUBMITTED" ? "amber" : m.status === "VOTING" ? "blue" : "gold"}>{m.status === "SUBMITTED" ? "With chair" : humanize(m.status)}</Badge>
              {m.mine && m.status !== "VOTING" && (
                <Button size="sm" variant="ghost" busy={busy === `wm-${m.id}`} onClick={() => act(`wm-${m.id}`, { action: "withdrawMotion", motionId: m.id })}>Withdraw</Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {s.motions.resolved.some((m) => m.mine) && (
        <div className="mt-4 border-t border-white/[0.06] pt-3">
          <div className="mb-1 text-[11px] uppercase tracking-[0.14em] text-white/40">Your past motions</div>
          {s.motions.resolved.filter((m) => m.mine).map((m) => (
            <div key={m.id} className="flex justify-between gap-2 py-1 text-xs text-white/60">
              <span className="truncate">{motionSummary(m)}</span><span>{humanize(m.status)}</span>
            </div>
          ))}
        </div>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title="Submit a motion to the Chair">
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            const ok = await act("motion", { action: "submitMotion", ...motionPayload(f) });
            if (ok) {
              setF(emptyMotion);
              setOpen(false);
            }
          }}
        >
          <MotionFields f={f} setF={setF} />
          <p className="text-[11px] text-white/40">The Chair reviews your motion and decides whether it is in order and how it proceeds.</p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary" busy={busy === "motion"}>Submit</Button>
          </div>
        </form>
      </Modal>
    </Card>
  );
}
