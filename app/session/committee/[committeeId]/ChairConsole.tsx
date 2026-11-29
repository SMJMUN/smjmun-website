"use client";

import { useState } from "react";
import { Badge, Button, Card, Empty, Field, Input, Modal, Select, SectionTitle, Textarea, useConfirm } from "../../_components/ui";
import type { Live } from "../../_components/types";
import type { Act } from "./CommitteeWorkspace";

type Entry = Live["gsl"]["queue"][number];

export function ChairConsole({ s, act, busy }: { s: Live; act: Act; busy: string | null }) {
  const { confirm, confirmNode } = useConfirm();
  const [caucusOpen, setCaucusOpen] = useState<null | "mod" | "unmod">(null);
  const session = s.session;
  const inCaucus = !!s.caucus;

  if (s.committee.status === "ADJOURNED") {
    return <Empty title="Committee adjourned">An Organizer can reopen it from committee settings.</Empty>;
  }

  if (!session) {
    return (
      <Card className="text-center">
        <SectionTitle label="Chair console" title="No session in progress" className="justify-center" />
        <StartSession act={act} busy={busy} />
        {s.roster.length === 0 && <p className="mt-3 text-xs text-amber-300">No delegates are allocated to this committee yet.</p>}
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      {/* Session & mode bar */}
      <Card className="flex flex-wrap items-center gap-2">
        <span className="mr-2 text-xs uppercase tracking-[0.2em] text-white/45">Mode</span>
        {(["ROLL_CALL", "GSL", "SUSPENDED"] as const).map((m) => (
          <Button
            key={m}
            size="sm"
            variant={s.committee.liveMode === m ? "gold" : "ghost"}
            disabled={inCaucus || !!s.vote}
            busy={busy === `mode-${m}`}
            onClick={() => act(`mode-${m}`, { action: "setMode", mode: m })}
          >
            {m === "ROLL_CALL" ? "Roll call" : m === "GSL" ? "GSL" : "Suspend"}
          </Button>
        ))}
        {s.committee.liveMode === "SUSPENDED" && (
          <Button size="sm" variant="primary" onClick={() => act("mode-GSL", { action: "setMode", mode: "GSL" })}>Resume</Button>
        )}
        <span className="flex-1" />
        <Button size="sm" variant="secondary" disabled={inCaucus || !!s.vote} onClick={() => setCaucusOpen("mod")}>Moderated caucus</Button>
        <Button size="sm" variant="secondary" disabled={inCaucus || !!s.vote} onClick={() => setCaucusOpen("unmod")}>Unmoderated caucus</Button>
        <Button
          size="sm"
          variant="danger"
          busy={busy === "end"}
          onClick={async () => {
            if (await confirm(`End session ${session.number}? Timers stop, any caucus ends and pending speaking requests are declined. Attendance and records are kept.`, true)) {
              act("end", { action: "endSession" });
            }
          }}
        >
          End session
        </Button>
      </Card>

      {inCaucus && <CaucusControls s={s} act={act} busy={busy} />}

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        {(!inCaucus || s.caucus!.moderated) && (
          <SpeakersCard
            title={inCaucus ? "Caucus speakers" : "General Speakers' List"}
            list={inCaucus ? "CAUCUS" : "GSL"}
            current={inCaucus ? s.caucus!.current : s.gsl.current}
            queue={inCaucus ? s.caucus!.queue : s.gsl.queue}
            requests={inCaucus ? s.caucus!.requests : s.gsl.requests}
            s={s}
            act={act}
            busy={busy}
          />
        )}
        <div className="space-y-5">
          <TimersCard s={s} act={act} busy={busy} />
          <NoticeCard s={s} act={act} busy={busy} />
        </div>
      </div>

      <CaucusModal kind={caucusOpen} s={s} onClose={() => setCaucusOpen(null)} act={act} busy={busy} />
      {confirmNode}
    </div>
  );
}

function StartSession({ act, busy }: { act: Act; busy: string | null }) {
  const [title, setTitle] = useState("");
  return (
    <form
      className="mx-auto flex max-w-md flex-col gap-3 sm:flex-row"
      onSubmit={(e) => {
        e.preventDefault();
        act("start", { action: "startSession", title: title || null });
      }}
    >
      <Input placeholder="Session title (optional), e.g. Day 1 — Morning" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} />
      <Button type="submit" variant="primary" busy={busy === "start"}>Start session</Button>
    </form>
  );
}

function SpeakersCard({
  title, list, current, queue, requests, s, act, busy,
}: {
  title: string;
  list: "GSL" | "CAUCUS";
  current: Entry | null;
  queue: Entry[];
  requests: Entry[];
  s: Live;
  act: Act;
  busy: string | null;
}) {
  const [pick, setPick] = useState("");
  const onList = new Set([...queue, ...requests, ...(current ? [current] : [])].map((e) => e.participantId));
  const candidates = s.roster
    .filter((r) => r.category !== "PRESS" && !onList.has(r.participantId) && r.attendance !== "ABSENT")
    .sort((a, b) => (a.portfolio ?? a.name).localeCompare(b.portfolio ?? b.name));

  return (
    <Card>
      <SectionTitle
        label="Speakers"
        title={title}
        action={
          <div className="flex gap-2">
            {current && <Button size="sm" variant="ghost" busy={busy === "endsp"} onClick={() => act("endsp", { action: "endSpeaker", list })}>End speech</Button>}
            <Button size="sm" variant="primary" busy={busy === "next"} disabled={!!s.vote} onClick={() => act("next", { action: "nextSpeaker", list })}>
              {queue.length ? "Next speaker ▸" : current ? "Finish speaker" : "Next speaker ▸"}
            </Button>
          </div>
        }
      />
      {current && (
        <div className="mb-3 rounded-[14px] border border-emerald-500/30 bg-emerald-500/[0.06] px-3 py-2.5">
          <div className="text-[10px] uppercase tracking-[0.2em] text-emerald-300">Speaking</div>
          <div className="text-base text-white">{current.label} <span className="text-xs text-white/40">{current.name}</span></div>
        </div>
      )}

      {requests.length > 0 && (
        <div className="mb-3">
          <div className="mb-1.5 text-[11px] uppercase tracking-[0.16em] text-[#BB8B57]">Requests ({requests.length})</div>
          <ul className="space-y-1.5">
            {requests.map((r) => (
              <li key={r.id} className="flex items-center gap-2 rounded-[12px] border border-[#BB8B57]/25 bg-[#BB8B57]/[0.05] px-3 py-2">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm text-white">{r.label}</div>
                  {r.note && <div className="truncate text-xs text-white/50">“{r.note}”</div>}
                </div>
                <Button size="sm" variant="gold" busy={busy === `acc-${r.id}`} onClick={() => act(`acc-${r.id}`, { action: "acceptRequest", entryId: r.id })}>Add</Button>
                <Button size="sm" variant="ghost" busy={busy === `dec-${r.id}`} onClick={() => act(`dec-${r.id}`, { action: "declineRequest", entryId: r.id })}>Decline</Button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mb-1.5 text-[11px] uppercase tracking-[0.16em] text-white/45">Queue ({queue.length})</div>
      {queue.length === 0 ? (
        <p className="mb-3 text-sm text-white/35">No one queued.</p>
      ) : (
        <ol className="mb-3 divide-y divide-white/[0.05] rounded-[12px] border border-white/[0.06]">
          {queue.map((q, i) => (
            <li key={q.id} className="flex items-center gap-2 px-3 py-1.5">
              <span className="w-5 text-xs tabular-nums text-white/35">{i + 1}</span>
              <span className="min-w-0 flex-1 truncate text-sm text-white">{q.label}</span>
              <IconBtn label="Move to top" disabled={i === 0} onClick={() => act(`mv-${q.id}`, { action: "moveSpeaker", entryId: q.id, direction: "top" })}>⤒</IconBtn>
              <IconBtn label="Move up" disabled={i === 0} onClick={() => act(`mv-${q.id}`, { action: "moveSpeaker", entryId: q.id, direction: "up" })}>↑</IconBtn>
              <IconBtn label="Move down" disabled={i === queue.length - 1} onClick={() => act(`mv-${q.id}`, { action: "moveSpeaker", entryId: q.id, direction: "down" })}>↓</IconBtn>
              <IconBtn label="Remove" onClick={() => act(`rm-${q.id}`, { action: "removeSpeaker", entryId: q.id })}>✕</IconBtn>
            </li>
          ))}
        </ol>
      )}
      <form
        className="flex gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!pick) return;
          const ok = await act("add", { action: "addSpeaker", participantId: pick, list });
          if (ok) setPick("");
        }}
      >
        <Select value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Delegate to add">
          <option value="">Add delegate to list…</option>
          {candidates.map((c) => (
            <option key={c.participantId} value={c.participantId}>{c.portfolio ?? c.name}{c.portfolio ? ` — ${c.name}` : ""}{!c.attendance ? " (not marked)" : ""}</option>
          ))}
        </Select>
        <Button type="submit" variant="secondary" disabled={!pick} busy={busy === "add"}>Add</Button>
      </form>
    </Card>
  );
}

function IconBtn({ children, label, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button {...p} aria-label={label} title={label} className="grid size-7 place-items-center rounded-lg text-xs text-white/55 hover:bg-white/10 hover:text-white disabled:opacity-25 disabled:hover:bg-transparent">
      {children}
    </button>
  );
}

function TimersCard({ s, act, busy }: { s: Live; act: Act; busy: string | null }) {
  const [sec, setSec] = useState(String(s.committee.defaultSpeakingTimeSec));
  const [gslSec, setGslSec] = useState(String(s.committee.defaultSpeakingTimeSec));
  return (
    <Card>
      <SectionTitle label="Timers" title="Timer settings" />
      <p className="-mt-2 mb-4 text-xs text-white/45">Start, pause, reset and +30s are on the clocks at the top of the page.</p>
      <div className="space-y-3">
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            act("t-set", { action: "timer", kind: "SPEAKER", op: "set", seconds: Number(sec) }, "Speaker timer set");
          }}
        >
          <span className="w-36 text-xs text-white/55">Speaker timer</span>
          <Input type="number" min={1} max={14400} value={sec} onChange={(e) => setSec(e.target.value)} className="!h-8 !w-24" aria-label="Speaker timer seconds" />
          <span className="text-xs text-white/40">sec</span>
          <Button size="sm" variant="ghost" type="submit" busy={busy === "t-set"}>Set</Button>
        </form>
        {!s.caucus && (
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              act("gsl-time", { action: "setSpeakingTime", seconds: Number(gslSec) }, "GSL speaking time updated");
            }}
          >
            <span className="w-36 text-xs text-white/55">GSL speaking time</span>
            <Input type="number" min={10} max={1800} value={gslSec} onChange={(e) => setGslSec(e.target.value)} className="!h-8 !w-24" aria-label="GSL seconds" />
            <span className="text-xs text-white/40">sec · now {s.committee.defaultSpeakingTimeSec}s</span>
            <Button size="sm" variant="ghost" type="submit" busy={busy === "gsl-time"}>Apply</Button>
          </form>
        )}
      </div>
    </Card>
  );
}

function NoticeCard({ s, act, busy }: { s: Live; act: Act; busy: string | null }) {
  const [text, setText] = useState(s.committee.notice ?? "");
  return (
    <Card>
      <SectionTitle label="Committee notice" title="Status notice" />
      <Textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={500} placeholder="e.g. Lunch break until 1:30 pm. Working papers due by 3 pm." className="!min-h-[70px]" />
      <div className="mt-2 flex justify-end gap-2">
        {s.committee.notice && <Button size="sm" variant="ghost" onClick={() => { setText(""); act("notice", { action: "notice", text: null }); }}>Clear</Button>}
        <Button size="sm" variant="secondary" busy={busy === "notice"} onClick={() => act("notice", { action: "notice", text: text || null })}>Post notice</Button>
      </div>
      <p className="mt-2 text-[11px] text-white/35">Shown to everyone in the committee. One-way notice — not a chat.</p>
    </Card>
  );
}

function CaucusControls({ s, act, busy }: { s: Live; act: Act; busy: string | null }) {
  const c = s.caucus!;
  const { confirm, confirmNode } = useConfirm();
  return (
    <Card className="flex flex-wrap items-center gap-3 border-[#BB8B57]/30">
      <div className="min-w-0 flex-1">
        <div className="text-[10px] uppercase tracking-[0.2em] text-[#BB8B57]">{c.moderated ? "Moderated caucus in progress" : "Unmoderated caucus in progress"}</div>
        <div className="truncate text-white">{c.topic || "—"} <span className="text-xs text-white/45">· {Math.round(c.totalDurationSec / 60)} min{c.moderated ? ` · ${c.speakingTimeSec}s per speaker · ${c.spokenCount} spoken` : ""}</span></div>
      </div>
      <Button size="sm" variant="ghost" busy={busy === "ext1"} onClick={() => act("ext1", { action: "extendCaucus", seconds: 60 })}>+1 min</Button>
      <Button size="sm" variant="ghost" busy={busy === "ext5"} onClick={() => act("ext5", { action: "extendCaucus", seconds: 300 })}>+5 min</Button>
      <Button
        size="sm"
        variant="primary"
        busy={busy === "endc"}
        onClick={async () => {
          if (await confirm("End the caucus and return to the General Speakers' List?")) act("endc", { action: "endCaucus" });
        }}
      >
        End caucus
      </Button>
      {confirmNode}
    </Card>
  );
}

export function CaucusModal({
  kind, s, onClose, act, busy, motion,
}: {
  kind: null | "mod" | "unmod";
  s: Live;
  onClose: () => void;
  act: Act;
  busy: string | null;
  motion?: Live["motions"]["open"][number];
}) {
  const [topic, setTopic] = useState(motion?.topic ?? "");
  const [total, setTotal] = useState(String(motion?.totalDurationSec ? motion.totalDurationSec / 60 : 10));
  const [speaking, setSpeaking] = useState(String(motion?.speakingTimeSec ?? 60));
  if (!kind) return null;
  const mod = kind === "mod";
  return (
    <Modal open onClose={onClose} title={mod ? "Start moderated caucus" : "Start unmoderated caucus"}>
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          const ok = await act("caucus", {
            action: "startCaucus",
            moderated: mod,
            topic: topic || null,
            totalSec: Math.round(Number(total) * 60),
            speakingSec: mod ? Number(speaking) : null,
            motionId: motion?.id ?? null,
          });
          if (ok) onClose();
        }}
      >
        {motion && <Badge tone="gold">Enacting passed motion by {motion.proposer}</Badge>}
        <Field label="Topic"><Input value={topic} onChange={(e) => setTopic(e.target.value)} maxLength={300} placeholder={mod ? "e.g. Humanitarian corridors" : "Optional"} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Total time (minutes)"><Input type="number" step="0.5" min={0.5} max={240} required value={total} onChange={(e) => setTotal(e.target.value)} /></Field>
          {mod && <Field label="Per speaker (seconds)"><Input type="number" min={10} max={1800} required value={speaking} onChange={(e) => setSpeaking(e.target.value)} /></Field>}
        </div>
        {s.gsl.current && <p className="text-xs text-amber-200/80">{s.gsl.current.label} currently has the floor on the GSL; their speech will be closed.</p>}
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" busy={busy === "caucus"}>Start caucus</Button>
        </div>
      </form>
    </Modal>
  );
}
