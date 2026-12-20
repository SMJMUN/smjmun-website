"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, ClipboardCheck, ExternalLink, FileText, Gavel, Hourglass, LogOut, MessageCircle, Paperclip, Radio, ShieldAlert, Vote } from "lucide-react";
import { cn } from "@/lib/utils";
import { censureOf, counts, currentList, emergencyOn, motionLabel, seatName, tally } from "@/lib/dais/derive";
import { nextBallotIdx } from "@/lib/dais/engine";
import type { Att, Ballot } from "@/lib/dais/types";
import { CommitteeIcon, Flag } from "../ui";
import { useR } from "../ctx";
import { clearSeat } from "../../_lib/store";
import { useT } from "../../_lib/i18n";
import { SoundWatcher, TimeBar, TimeText } from "../console/timers";
import { ChatBody, useUnread } from "../Chat";
import { SubmitDoc, fileUrl } from "../console/DocumentsModal";
import { BallotButtons } from "../console/VoteView";
import { AmendmentsView } from "../console/Amendments";
import { AnnounceBanner } from "../Announce";
import { OnAirBadge } from "../console/RoomMic";
import { RecBadge, RecNotice } from "../console/RoomRecorder";
import { CensuredScreen, DelegateRights } from "../console/Discipline";
import { DelegatePres } from "../console/NewMotions";

type Tab = "floor" | "status" | "docs" | "chat";

export function DelegateApp() {
  const { state, actor, code, seat } = useR();
  const t = useT();
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("floor");
  const unread = useUnread();
  const isDelegate = actor.kind === "delegate";
  const me = isDelegate ? state.seats.find((x) => x.id === actor.seat) : null;
  const member = state.members[actor.kind === "system" ? "" : actor.member];
  const mustVote = useMustVote();
  const censure = isDelegate ? censureOf(state, actor.seat) : null;

  if (member?.status === "waiting") {
    return (
      <div className="d-stage flex min-h-[100dvh] flex-col items-center justify-center p-6 text-center">
        <Hourglass className="animate-pulse text-[var(--d-gold-2)]" size={36} />
        {me && <Flag iso={me.iso} name={me.name} size={72} className="mt-4" />}
        <h1 className="mt-3 text-2xl font-extrabold">{me?.name}</h1>
        <p className="mt-2 text-sm text-[var(--d-muted)]">{t("waitingRoom")}</p>
        <p className="mt-1 text-xs text-[var(--d-muted)]">{state.committee.short} · {code}</p>
      </div>
    );
  }

  const leave = () => {
    if (!confirm("Leave this session on this device?")) return;
    clearSeat(code);
    router.replace("/chamber");
  };

  const tabs: [Tab, React.ElementType, string, number?][] = isDelegate
    ? [["floor", Radio, t("floor")], ["status", ClipboardCheck, t("rollCall")], ["docs", FileText, t("documents")], ["chat", MessageCircle, t("chat"), unread.total]]
    : [["floor", Radio, t("floor")], ["docs", FileText, t("documents")]];

  return (
    <div className="d-stage flex h-[100dvh] flex-col">
      <SoundWatcher state={state} />
      <header className="d-side flex items-center gap-2.5 px-4 py-3">
        <CommitteeIcon icon={state.committee.icon} size={34} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-extrabold">{state.committee.short}</div>
          <div className="truncate text-[10px] text-[var(--d-side-muted)]">{state.committee.topic}</div>
        </div>
        <OnAirBadge className="!px-2 !text-[9px]" />
        <RecBadge className="!px-2 !text-[9px]" />
        {me ? (
          <div className="flex items-center gap-1.5 rounded-full bg-white/10 py-1 pl-1 pr-2.5">
            <Flag iso={me.iso} name={me.name} size={22} />
            <span className="max-w-[90px] truncate text-[11px] font-bold">{me.name}</span>
          </div>
        ) : (
          <span className="rounded-full bg-white/10 px-2.5 py-1 text-[10px] font-bold">Faculty advisor · {seat.name}</span>
        )}
        <button aria-label="Leave" onClick={leave} className="rounded-lg p-1.5 text-[var(--d-side-muted)] hover:text-white"><LogOut size={15} /></button>
      </header>
      <AnnounceBanner />
      <RecNotice />
      <main className="d-scroll min-h-0 flex-1 overflow-y-auto">
        {censure ? <div className="p-5"><CensuredScreen c={censure} /><DelegateRights /></div> : mustVote ? <DeviceVote /> : tab === "floor" ? <Floor /> : tab === "status" ? <MyStatus /> : tab === "docs" ? <Docs /> : <div className="h-full bg-[var(--d-paper)]"><ChatBody embedded unreadApi={unread} /></div>}
      </main>
      {state.phase === "ended" && <div className="bg-[var(--d-ink)] py-2 text-center text-xs text-white">This session has ended. Thank you, delegates!</div>}
      {!censure && <nav className="grid border-t border-[var(--d-line)] bg-[var(--d-paper)] pb-[env(safe-area-inset-bottom)]" style={{ gridTemplateColumns: `repeat(${tabs.length}, 1fr)` }}>
        {tabs.map(([k, Icon, label, badge]) => (
          <button key={k} onClick={() => setTab(k)} className={cn("relative flex flex-col items-center gap-0.5 py-2.5 text-[10px] font-bold", tab === k && !mustVote ? "text-[var(--d-maroon)]" : "text-[var(--d-muted)]")}>
            <Icon size={18} />
            {label}
            {!!badge && <span className="absolute right-[28%] top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--d-maroon)] px-1 text-[9px] text-white">{badge}</span>}
          </button>
        ))}
      </nav>}
    </div>
  );
}

function useMustVote() {
  const { state, actor } = useR();
  const v = state.vote;
  if (!v || actor.kind !== "delegate" || !v.devices || v.phase !== "ballot") return false;
  return v.seq.includes(actor.seat);
}

function DeviceVote() {
  const { state, actor, dispatch } = useR();
  const t = useT();
  const [confirmVeto, setConfirmVeto] = useState<Ballot | null>(null);
  const v = state.vote!;
  const seatId = actor.kind === "delegate" ? actor.seat : "";
  const me = state.seats.find((x) => x.id === seatId);
  const mine = v.ballots[seatId];
  const idx = v.seq.lastIndexOf(seatId);
  const isSecond = idx > v.seq.indexOf(seatId) && mine === "P";
  const needs = !mine || isSecond;
  const holders = state.settings.voting.veto !== "off";
  const cast = (b: Ballot) => {
    const vetoHolder = holders && (b === "N" || b === "NR") && isVetoHolder(state, seatId);
    if (vetoHolder && confirmVeto !== b) return setConfirmVeto(b);
    setConfirmVeto(null);
    dispatch({ type: "vote.cast", seat: seatId, b, idx: needs ? (isSecond ? idx : v.seq.indexOf(seatId)) : v.seq.indexOf(seatId) });
  };
  const cast_count = (v as unknown as { castCount?: number }).castCount ?? Object.keys(v.ballots).length;
  const total = new Set(v.seq).size;
  return (
    <div className="flex min-h-full flex-col items-center justify-center p-5 text-center">
      <div className="text-[10px] font-bold uppercase tracking-[0.2em] text-[var(--d-gold-2)]">{t("voting")}</div>
      <div className="mt-1 text-sm font-semibold">{v.title}</div>
      {me && <Flag iso={me.iso} name={me.name} size={96} className="mt-4 ring-4 ring-[var(--d-gold)] ring-offset-4 ring-offset-[var(--d-bg)]" />}
      <div className="mt-3 text-2xl font-extrabold">{me?.name}</div>
      {needs ? (
        <>
          <p className="mb-4 mt-1 text-sm text-[var(--d-muted)]">{isSecond ? "Second round — vote For or Against." : t("castVote")}</p>
          <div className="w-full max-w-sm"><BallotButtons seat={seatId} idx={isSecond ? idx : v.seq.indexOf(seatId)} onCast={cast} size="sm" /></div>
          {confirmVeto && (
            <div className="mt-4 w-full max-w-sm rounded-2xl bg-[var(--d-maroon)] p-4 text-white">
              <ShieldAlert className="mx-auto" size={20} />
              <p className="mt-1 text-sm font-bold">This is a veto. Record it?</p>
              <p className="text-xs opacity-80">An Against vote from your delegation fails this resolution, whatever the count.</p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <button onClick={() => setConfirmVeto(null)} className="d-btn d-btn-sm bg-white/15">Cancel</button>
                <button onClick={() => cast(confirmVeto)} className="d-btn d-btn-sm bg-white text-[var(--d-maroon)]">Record the veto</button>
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="mt-4 flex flex-col items-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--d-gold)] text-white"><Check size={22} /></span>
          <p className="mt-2 font-bold">{t("voted")}: {mine}</p>
          <p className="text-xs text-[var(--d-muted)]">You can change it until the chair closes the vote.</p>
          <div className="mt-3 w-full max-w-sm opacity-70"><BallotButtons seat={seatId} idx={v.seq.indexOf(seatId)} onCast={cast} size="sm" /></div>
        </div>
      )}
      <p className="mt-6 text-xs text-[var(--d-muted)]">{cast_count} of {total} delegations have voted</p>
    </div>
  );
}

function isVetoHolder(state: ReturnType<typeof useR>["state"], seat: string) {
  const v = state.settings.voting;
  if (v.veto === "unanimous") return true;
  if (v.veto === "custom") return v.vetoCustom.includes(seat);
  if (v.veto === "p5") return ["cn", "fr", "ru", "gb", "us"].includes(state.seats.find((x) => x.id === seat)?.iso ?? "");
  return false;
}

function Floor() {
  const { state, actor } = useR();
  const t = useT();
  const f = state.floor;
  const list = currentList(state);
  const seats = useMemo(() => new Map(state.seats.map((x) => [x.id, x])), [state.seats]);
  const mySeat = actor.kind === "delegate" ? actor.seat : null;
  const pos = mySeat && list ? list.queue.indexOf(mySeat) : -1;

  if (state.vote) return <VoteStatus />;
  if (state.intro) {
    const d = state.docs.find((x) => x.id === state.intro!.doc);
    return (
      <div className="p-5 text-center">
        <div className="text-[10px] font-bold uppercase tracking-[0.2em] text-[var(--d-gold-2)]">Introduction</div>
        <h2 className="mt-1 text-xl font-extrabold">{d?.code} · {d?.title}</h2>
        {state.intro.stage >= 0 && (
          <>
            <div className="mt-3 text-sm font-semibold">{["Reading time", "Presentation", "Q&A"][state.intro.stage]}</div>
            <TimeText t={state.intro.timer} className="text-6xl" />
            <TimeBar t={state.intro.timer} className="mx-auto mt-2 max-w-[260px]" />
          </>
        )}
        <DocLinks id={d?.id} />
      </div>
    );
  }

  const title = f.k === "gsl" ? t("gsl") : motionLabel(state, f.m);
  const cur = list?.cur;
  const curSeat = cur ? seats.get(cur.seat) : null;
  return (
    <div className="flex flex-col items-center px-5 pb-6 pt-4 text-center">
      <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-[var(--d-gold-2)]">{title}</div>
      {f.k !== "gsl" && f.m.topic && <div className="text-xs text-[var(--d-muted)]">{f.m.topic}</div>}
      {f.k === "qa" && (
        <div className="mt-4 flex flex-col items-center" data-testid="d-qa">
          <Flag iso={seats.get(f.target)?.iso} name={seatName(state, f.target)} size={90} />
          <div className="mt-2 font-bold">{seatName(state, f.target)} answers</div>
          <div className="mt-1 text-xs text-[var(--d-muted)]">{f.asks.filter((x) => !x.follow).length} of {f.max} questions asked · raise your placard to ask</div>
        </div>
      )}
      {f.k === "custom" && f.m.type === "emergency" && state.emergency && (
        <>
          <TimeText t={state.emergency.timer} className="mt-4 text-6xl" />
          <p className="mt-2 text-xs text-[var(--d-muted)]">Emergency Debate · only the Point of Personal Privilege is allowed</p>
        </>
      )}
      {(f.k === "unmod" || f.k === "cotw" || ((f.k === "custom" || f.k === "suspend") && f.timer)) && (
        <>
          {f.k === "cotw" && f.cur && <div className="mt-4 flex flex-col items-center"><Flag iso={seats.get(f.cur)?.iso} name={seatName(state, f.cur)} size={90} /><div className="mt-2 font-bold">{seatName(state, f.cur)}</div></div>}
          <TimeText t={"timer" in f ? f.timer : null} className="mt-4 text-7xl" />
          <TimeBar t={"timer" in f ? f.timer : null} className="mt-2 w-full max-w-[280px]" />
        </>
      )}
      {list && (
        <>
          {curSeat && cur ? (
            <>
              <Flag iso={curSeat.iso} name={curSeat.name} size={120} className={cn("mt-5", cur.timer.at != null && "d-live-ring")} />
              <div className="mt-3 text-2xl font-extrabold">{curSeat.name}</div>
              <div className="text-[10px] font-bold uppercase text-[var(--d-gold-2)]">{cur.timer.at != null ? t("speaking") : t("readyToSpeak")}</div>
              <TimeText t={cur.timer} className="mt-1 text-6xl" />
              <TimeBar t={cur.timer} className="mt-2 w-full max-w-[280px]" />
            </>
          ) : (
            <p className="mt-10 text-sm text-[var(--d-muted)]">Nobody is speaking right now.</p>
          )}
          {mySeat === cur?.seat && <div className="mt-3 rounded-full bg-[var(--d-maroon)] px-3 py-1 text-xs font-bold text-white">You have the floor</div>}
          {pos >= 0 && <div className="mt-3 rounded-full bg-[var(--d-gold-soft)] px-3 py-1 text-xs font-bold text-[var(--d-gold-2)]">You are #{pos + 1} on the list</div>}
          {list.queue.length > 0 && (
            <div className="mt-6 w-full">
              <div className="mb-2 text-left text-[10px] font-bold uppercase tracking-wider text-[var(--d-muted)]">{t("upNext")}</div>
              <div className="flex gap-3 overflow-x-auto pb-1">
                {list.queue.slice(0, 12).map((id, i) => (
                  <div key={id + i} className="flex w-14 shrink-0 flex-col items-center">
                    <Flag iso={seats.get(id)?.iso} name={seats.get(id)?.name ?? ""} size={36} className={id === mySeat ? "ring-2 ring-[var(--d-maroon)]" : ""} />
                    <span className="mt-1 line-clamp-1 text-[9px]">{seats.get(id)?.name}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
      {state.aside && (
        <div className="mt-5 w-full max-w-[300px] rounded-2xl border border-[var(--d-gold)]/50 bg-[var(--d-paper)] p-3">
          <div className="text-[10px] font-bold uppercase text-[var(--d-maroon)]">{state.aside.kind === "rtr" ? "Right of reply" : "Yielded time"}</div>
          <div className="mt-1 flex items-center justify-center gap-2"><Flag iso={seats.get(state.aside.seat)?.iso} name={seatName(state, state.aside.seat)} size={24} /><b>{seatName(state, state.aside.seat)}</b></div>
          <TimeText t={state.aside.timer} className="text-3xl" />
        </div>
      )}
      {state.motions.length > 0 && (
        <div className="mt-6 w-full text-left">
          <div className="mb-2 flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-[var(--d-muted)]"><Gavel size={11} /> Motions on the floor</div>
          <ul className="space-y-1.5">
            {state.motions.map((m) => (
              <li key={m.id} className="rounded-xl border border-[var(--d-line)] bg-[var(--d-paper)] px-3 py-2 text-xs">
                <b>{motionLabel(state, m)}</b>{m.topic ? ` · ${m.topic}` : ""}
                {m.by && <span className="text-[var(--d-muted)]"> · {seatName(state, m.by)}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function VoteStatus() {
  const { state } = useR();
  const t = useT();
  const v = state.vote!;
  if (v.phase === "result" && v.result) {
    const r = v.result;
    return (
      <div className="p-5 text-center">
        <div className="text-[10px] font-bold uppercase tracking-[0.2em] text-[var(--d-gold-2)]">{t("result")}</div>
        <div className={cn("mx-auto mt-3 max-w-sm rounded-3xl p-6 text-white", r.outcome === "passed" ? "bg-[var(--d-gold-2)]" : r.outcome === "vetoed" ? "bg-[var(--d-maroon)]" : "bg-[var(--d-ink)]")}>
          <div className="text-3xl font-extrabold">{r.outcome === "passed" ? t("passed") : r.outcome === "vetoed" ? t("vetoed") : r.outcome === "failed" ? t("failed") : "No quorum"}</div>
          <div className="mt-1 text-xs opacity-80">{v.title}</div>
          <div className="mt-4 grid grid-cols-3 gap-2">
            {[[r.yes, t("inFavour")], [r.no, t("against")], [r.abs, t("abstain")]].map(([n, l]) => <div key={l as string}><div className="text-2xl font-black">{n}</div><div className="text-[9px] uppercase opacity-70">{l}</div></div>)}
          </div>
        </div>
      </div>
    );
  }
  if (v.phase === "rights") {
    const id = v.rights.list[v.rights.idx];
    return (
      <div className="p-5 text-center">
        <div className="text-[10px] font-bold uppercase tracking-[0.2em] text-[var(--d-gold-2)]">{t("rights")}</div>
        <Flag iso={state.seats.find((x) => x.id === id)?.iso} name={seatName(state, id)} size={100} className="mx-auto mt-4" />
        <div className="mt-2 text-xl font-bold">{seatName(state, id)}</div>
        <TimeText t={v.rights.timer} className="text-6xl" />
      </div>
    );
  }
  const tl = tally(v);
  const unique = new Set(v.seq).size;
  const cur = v.seq[Math.min(nextBallotIdx(v), v.seq.length - 1)];
  return (
    <div className="p-5 text-center">
      <Vote size={30} className="mx-auto text-[var(--d-gold-2)]" />
      <div className="mt-2 text-[10px] font-bold uppercase tracking-[0.2em] text-[var(--d-gold-2)]">{v.phase === "setup" ? "Roll call before voting" : t("voting")}</div>
      <div className="mt-1 text-lg font-extrabold">{v.title}</div>
      {v.phase === "ballot" && !v.devices && cur && (
        <>
          <Flag iso={state.seats.find((x) => x.id === cur)?.iso} name={seatName(state, cur)} size={90} className="mx-auto mt-4" />
          <div className="mt-2 font-bold">{seatName(state, cur)}</div>
        </>
      )}
      {v.phase === "ballot" && <p className="mt-3 text-sm text-[var(--d-muted)]">{(v as unknown as { castCount?: number }).castCount ?? tl.cast} of {unique} have voted</p>}
    </div>
  );
}

function MyStatus() {
  const { state, actor, dispatch } = useR();
  const t = useT();
  if (actor.kind !== "delegate") return null;
  const me = state.seats.find((x) => x.id === actor.seat);
  const cur = state.att[actor.seat];
  const can = state.settings.access.ownStatus;
  const c = counts(state);
  const opts: [Att, string][] = [["A", t("absent")], ["P", t("present")], ...(me?.observer ? [] : ([["PV", t("presentVoting")]] as [Att, string][]))];
  return (
    <div className="p-5">
      <div className="mb-4 flex items-center justify-around rounded-2xl bg-[var(--d-side)] p-3 text-white">
        {[["Present", c.present], ["2/3", c.twoThirds], ["½+1", c.simple]].map(([l, n]) => <div key={l as string} className="text-center"><div className="text-[9px] font-bold uppercase text-[var(--d-side-muted)]">{l}</div><div className="text-2xl font-black text-[var(--d-gold)]">{n}</div></div>)}
      </div>
      <div className="d-label">{t("myStatus")}</div>
      <div className="space-y-2">
        {opts.map(([v, l]) => (
          <button key={v} disabled={!can} onClick={() => dispatch({ type: "att.set", id: actor.seat, v })} className={cn("flex w-full items-center justify-between rounded-2xl border p-4 text-left font-bold transition disabled:cursor-not-allowed", cur === v ? (v === "A" ? "border-[var(--d-maroon)] bg-[var(--d-maroon)] text-white" : v === "PV" ? "border-[var(--d-gold)] bg-[var(--d-gold)] text-white" : "border-[var(--d-ink)] bg-[var(--d-ink)] text-white") : "border-[var(--d-line)] bg-[var(--d-paper)]")}>
            {l}
            {cur === v && <Check size={18} />}
          </button>
        ))}
      </div>
      {!can && <p className="mt-3 text-xs text-[var(--d-muted)]">The chairs record roll call from the Executive Board.</p>}
      {cur === "PV" && <p className="mt-3 text-xs text-[var(--d-muted)]">Present and voting delegations cannot abstain on substantive votes.</p>}
      <DelegateRights />
      <DelegatePres />
    </div>
  );
}

function DocLinks({ id }: { id?: string }) {
  const { state, code, seat } = useR();
  const d = state.docs.find((x) => x.id === id);
  if (!d) return null;
  return (
    <div className="mt-3 flex flex-wrap justify-center gap-3 text-xs">
      {d.file && <a href={fileUrl(code, seat.token, d.file.id)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-[var(--d-maroon)] underline"><Paperclip size={12} />{d.file.name}</a>}
      {d.link && <a href={d.link} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 font-semibold text-[var(--d-maroon)] underline"><ExternalLink size={12} />Open document</a>}
    </div>
  );
}

function Docs() {
  const { state, actor } = useR();
  const [submit, setSubmit] = useState<"wp" | "dr" | "js" | "decl" | null>(null);
  const [amendFor, setAmendFor] = useState<string | null>(null);
  const cfg = state.settings.docs;
  if (submit) return <div className="bg-[var(--d-paper)]"><SubmitDoc kind={submit} onBack={() => setSubmit(null)} /></div>;
  if (amendFor) return <AmendmentsView docId={amendFor} onBack={() => setAmendFor(null)} />;
  const docs = state.docs.filter((d) => d.status !== "pending" || (actor.kind === "delegate" && d.by === actor.seat));
  return (
    <div className="p-4">
      {docs.length === 0 && <p className="py-8 text-center text-sm text-[var(--d-muted)]">No papers yet.</p>}
      <ul className="space-y-2">
        {docs.map((d) => (
          <li key={d.id} className="rounded-2xl border border-[var(--d-line)] bg-[var(--d-paper)] p-3">
            <div className="flex items-center gap-2"><span className="rounded bg-[var(--d-ink)] px-1.5 text-[10px] font-bold text-white">{d.code}</span><b className="truncate text-sm">{d.title}</b></div>
            <div className="mt-1 text-[10px] uppercase text-[var(--d-muted)]">{d.status === "pending" ? "Waiting for approval" : d.status}</div>
            {d.subject && <div className="mt-1 text-[11px]"><b>Subject:</b> {d.subject}</div>}
            {(d.authors ?? []).length > 0 && <div className="mt-1 text-[10px] text-[var(--d-muted)]">Authors: {(d.authors ?? []).map((s) => seatName(state, s)).join(", ")}</div>}
            {d.sponsors.length > 0 && <div className="mt-1 text-[10px] text-[var(--d-muted)]">{cfg.sponsorsLabel}: {d.sponsors.map((s) => seatName(state, s)).join(", ")}</div>}
            {d.status === "rejected" && d.reason && <div className="mt-1 text-[11px] font-semibold text-[var(--d-maroon)]">Rejected: {d.reason}</div>}
            <DocLinks id={d.id} />
            {d.kind === "dr" && d.status !== "pending" && (
              <button onClick={() => setAmendFor(d.id)} className="d-btn d-btn-ghost d-btn-sm mt-2 w-full" data-testid={`d-amends-${d.code}`}>
                Amendments{state.amends.some((a) => a.doc === d.id) ? ` (${state.amends.filter((a) => a.doc === d.id).length})` : ""}{d.final ? " · final draft in" : ""}
              </button>
            )}
          </li>
        ))}
      </ul>
      {actor.kind === "delegate" && state.settings.access.delegateDocs && (
        <div className="mt-4 grid grid-cols-3 gap-2">
          <button onClick={() => setSubmit("wp")} className="d-btn d-btn-ghost">+ {cfg.wp.one}</button>
          <button onClick={() => setSubmit("dr")} className="d-btn d-btn-ink">+ {cfg.dr.one}</button>
          <button onClick={() => setSubmit("js")} className="d-btn d-btn-ghost">+ {cfg.js.one}</button>
          {emergencyOn(state) && <button onClick={() => setSubmit("decl")} className="d-btn d-btn-maroon col-span-3">+ {cfg.decl.one} (Emergency Debate)</button>}
        </div>
      )}
    </div>
  );
}

