"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity, ArrowLeft, Building2, CalendarDays, Copy, CornerUpRight, Eye, Hand, NotebookPen, FileBarChart, FileText, Gavel, ListOrdered, Megaphone, MessageSquare, MessagesSquare, Mic, Scale, Send, Users, Vote as VoteIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { migrate } from "@/lib/dais/defaults";
import { BALLOT_LABEL, fmt, fmtSec, motionLabel, pointText, remaining, scoreboard, seatName, tally, yieldText } from "@/lib/dais/derive";
import { describeMotion } from "@/lib/dais/engine";
import type { Ballot, Impeachment, LogEntry, RoomState, Seat, Timer } from "@/lib/dais/types";
import { Brand } from "../../_components/Brand";
import { CommitteeIcon, Flag, PageLoader, Spinner } from "../../_components/ui";
import { daisFetch, syncClock, toast, useNow } from "../../_lib/store";
import { openConsole } from "../open";
import { AllChats } from "./AllChats";
import { Listen } from "./Listen";
import { PaperView } from "./PaperView";
import { Recordings } from "../Recordings";
import { copyCode } from "../share";

interface Data {
  code: string;
  chairPassword: string;
  state: RoomState;
  v: number;
  now: number;
  canManage: boolean;
  canReadChats: boolean;
  viewer: string;
  presence?: { id: string; kind: string; name: string; seatId: string | null; chairId: string | null; online: boolean }[];
}
interface Msg {
  id: number;
  thread: string;
  fromKey: string;
  fromName: string;
  body: string;
  at: number;
}

const PHASE: Record<string, [string, string]> = {
  setup: ["Setting up", "bg-[var(--d-bg-2)] text-[var(--d-muted)]"],
  rollcall: ["Roll call", "bg-[var(--d-gold-soft)] text-[var(--d-gold-2)]"],
  live: ["In session", "bg-[var(--d-maroon)] text-white"],
  ended: ["Ended", "bg-[var(--d-ink)] text-white"],
};
const BALLOT_CLS: Record<Ballot, string> = {
  Y: "bg-emerald-700 text-white",
  YR: "bg-emerald-700 text-white",
  A: "bg-[var(--d-bg-2)] text-[var(--d-ink)]",
  P: "bg-[var(--d-gold-soft)] text-[var(--d-gold-2)]",
  NR: "bg-[var(--d-maroon)] text-white",
  N: "bg-[var(--d-maroon)] text-white",
};
const time = (t: number) => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

export function Monitor({ code }: { code: string }) {
  const router = useRouter();
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [requested, setRequested] = useState(false);
  const [chats, setChats] = useState(false);
  const v = useRef(-1);

  const load = useCallback(async () => {
    const sent = Date.now();
    try {
      const r = await daisFetch<Data>(`/api/dais/org/rooms/${code}?presence=1`);
      syncClock(r.now, sent);
      if (r.v !== v.current || !data) {
        v.current = r.v;
        setData({ ...r, state: migrate(r.state) });
      } else setData((d) => (d ? { ...d, presence: r.presence } : d));
      setErr(null);
    } catch (e) {
      const x = e as { status?: number; message: string };
      setErr(x.status === 401 ? "Sign in on the Secretariat General desk first." : x.message);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);
  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    const id = setInterval(() => document.visibilityState === "visible" && void load(), 2000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [load]);

  const s = data?.state;

  async function act(type: "mic.request" | "mic.off" | "announce.clear") {
    try {
      await daisFetch(`/api/dais/org/rooms/${code}/action`, { method: "POST", json: { type } });
      if (type === "mic.request") {
        setRequested(true);
        toast("Asked the chairs to turn on the room mic");
      }
      void load();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  if (err && !data)
    return (
      <div className="d-stage flex min-h-[100dvh] flex-col items-center justify-center gap-4 p-6 text-center">
        <p className="text-sm text-[var(--d-muted)]">{err}</p>
        <Link href="/chamber/org" className="d-btn d-btn-ink">Secretariat General desk</Link>
      </div>
    );
  if (!data || !s) return <PageLoader full className="d-stage" label="Opening the room" />;

  const [phase, phaseCls] = PHASE[s.phase] ?? [s.phase, ""];
  return (
    <div className="d-stage min-h-[100dvh]" data-testid="monitor">
      <header className="sticky top-0 z-30 border-b border-[var(--d-line)] bg-[var(--d-bg)]/90 backdrop-blur">
        <div className="mx-auto flex max-w-[1400px] flex-wrap items-center gap-3 px-4 py-2.5 sm:px-6">
          <Link href="/chamber/org" className="d-tool d-tool-sm !px-2" aria-label="Back to the Secretariat General desk"><ArrowLeft size={15} /></Link>
          <div className="hidden sm:block"><Brand /></div>
          <div className="flex min-w-0 items-center gap-2.5 sm:ml-3 sm:border-l sm:border-[var(--d-line)] sm:pl-4">
            <CommitteeIcon icon={s.committee.icon} size={34} />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="truncate text-base font-extrabold" data-testid="mon-committee">{s.committee.short || "Untitled"}</span>
                <span className={cn("rounded-full px-2 py-0.5 text-[9px] font-bold uppercase", phaseCls)} data-testid="mon-phase">{phase}</span>
                <span className="flex items-center gap-1 rounded-full bg-[var(--d-bg-2)] px-2 py-0.5 text-[9px] font-bold uppercase"><CalendarDays size={10} /> Day {s.day}</span>
                {s.mic.on && <span className="d-onair !py-0.5 !text-[8px]">On air</span>}
                {s.rec.on && <span className="d-onair !py-0.5 !text-[8px]">Rec</span>}
              </div>
              <div className="truncate text-xs text-[var(--d-muted)]">{s.committee.topic || "No agenda set"}{s.event ? ` · ${s.event}` : ""}</div>
            </div>
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <div className="d-tray">
              <button onClick={() => copyCode(code, "session")} className="d-tool d-tool-sm !px-2.5 font-mono !tracking-[0.15em]">{code} <Copy size={11} /></button>
              <button onClick={() => copyCode(data.chairPassword, "chair")} className="d-tool d-tool-sm !px-2.5 font-mono">EB {data.chairPassword} <Copy size={11} /></button>
            </div>
            <div className="d-tray">
              {data.canReadChats && <button onClick={() => setChats(true)} className="d-tool d-tool-sm !px-2.5" data-testid="mon-chats"><MessagesSquare size={13} /> Chats</button>}
              <a href={`/chamber/r/${code}/report`} target="_blank" rel="noreferrer" className="d-tool d-tool-sm !px-2.5"><FileBarChart size={13} /> Report</a>
              <button onClick={() => void openConsole(code, router).catch((e) => toast((e as Error).message, "error"))} className="d-tool d-tool-sm !px-2.5" data-testid="mon-console"><Gavel size={13} /> Take the console</button>
            </div>
          </div>
        </div>
      </header>

      {err && <div className="bg-[var(--d-maroon-soft)] px-4 py-1.5 text-center text-xs font-semibold text-[var(--d-maroon)]">Connection problem: {err} — retrying</div>}

      <main className="mx-auto grid max-w-[1400px] gap-4 px-4 py-5 sm:px-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0 space-y-4">
          <Floor s={s} />
          <div className="grid gap-4 lg:grid-cols-2">
            <Motions s={s} />
            <Papers code={code} s={s} />
          </div>
          <Delegates s={s} presence={data.presence ?? []} />
        </div>
        <aside className="min-w-0 space-y-4">
          <Listen code={code} mic={s.mic} requested={!s.mic.on && (requested || !!s.mic.req)} onRequest={() => void act("mic.request")} />
          {s.mic.on && (
            <button onClick={() => confirm("Turn the room mic off? The chairs will see it go off.") && void act("mic.off")} className="d-btn d-btn-ghost d-btn-sm w-full"><Mic size={12} /> Turn the room mic off</button>
          )}
          {data.canReadChats && <Recordings code={code} />}
          <Discipline code={code} s={s} onDone={() => void load()} />
          <Messages code={code} s={s} onClearAnnounce={() => void act("announce.clear")} />
          <Feed s={s} />
        </aside>
      </main>
      {chats && data.canReadChats && <AllChats code={code} s={s} onClose={() => setChats(false)} />}
    </div>
  );
}

// ─── Floor ───────────────────────────────────────────────────────

function Clock({ t, className }: { t: Timer; className?: string }) {
  const now = useNow();
  const left = remaining(t, now);
  return <span className={cn("tnum", left < 0 && "text-[#ff8a8a]", className)}>{left < 0 ? "-" : ""}{fmt(Math.abs(left))}</span>;
}
function Bar({ t }: { t: Timer }) {
  const now = useNow();
  const pct = t.dur ? Math.max(0, Math.min(1, remaining(t, now) / t.dur)) : 0;
  return <div className="h-1.5 overflow-hidden rounded-full bg-white/15"><div className="h-full rounded-full bg-[var(--d-gold)] transition-[width] duration-300" style={{ width: `${pct * 100}%` }} /></div>;
}

function Floor({ s }: { s: RoomState }) {
  const f = s.floor;
  const seat = (id: string | null | undefined) => s.seats.find((x) => x.id === id);
  let title = "General Speakers’ List";
  let detail: React.ReactNode = null;
  let speaker: { id: string; timer: Timer; note?: string } | null = null;
  let queue: string[] = [];
  let clock: Timer | null = null;
  let clockLabel = "";

  if (s.phase === "setup") title = "Setting up the committee";
  else if (s.phase === "rollcall") title = "Roll call";
  else if (s.phase === "ended") title = "Session ended";
  else if (s.vote) title = `Voting · ${s.vote.title}`;
  else if (s.intro) {
    const d = s.docs.find((x) => x.id === s.intro!.doc);
    title = `Introducing ${d?.code ?? "a document"} · ${d?.title ?? ""}`;
    detail = <>Stage: <b>{s.intro.stage < 0 ? "planning" : ["Reading time", "Presentation", "Q&A"][s.intro.stage]}</b></>;
    if (s.intro.stage >= 0) {
      clock = s.intro.timer;
      clockLabel = ["Reading", "Presentation", "Q&A"][s.intro.stage];
    }
  } else if (f.k === "gsl") {
    if (s.gsl.cur) speaker = { id: s.gsl.cur.seat, timer: s.gsl.cur.timer, note: s.gsl.cur.from ? `Yielded by ${seatName(s, s.gsl.cur.from)}` : undefined };
    queue = s.gsl.queue;
    detail = <>{fmtSec(s.gsl.sec)} per speaker · {s.gsl.queue.length} waiting</>;
  } else {
    title = `${motionLabel(s, f.m)}${f.m.topic ? ` · ${f.m.topic}` : ""}`;
    detail = (
      <span className="inline-flex flex-wrap items-center gap-x-1.5">
        {f.m.by && <>Raised by <Flag iso={seat(f.m.by)?.iso} name={seatName(s, f.m.by)} size={14} /> <b>{seatName(s, f.m.by)}</b> ·</>}
        {describeMotion(s, f.m)}
      </span>
    );
    if (f.k === "mod" || f.k === "tour") {
      if (f.list.cur) speaker = { id: f.list.cur.seat, timer: f.list.cur.timer };
      queue = f.list.queue;
      if (f.k === "mod") {
        clock = f.total;
        clockLabel = "Caucus time left";
      }
    } else if (f.k === "unmod" || f.k === "custom" || f.k === "suspend") {
      if (f.timer) {
        clock = f.timer;
        clockLabel = f.k === "unmod" ? "Unmoderated caucus" : f.k === "suspend" ? "Suspension" : "Time left";
      }
    } else if (f.k === "cotw") {
      clock = f.timer;
      clockLabel = "Consultation time left";
      if (f.cur) speaker = { id: f.cur, timer: { dur: 0, at: null, used: 0 }, note: "Has the floor" };
    }
  }

  if (!clock && s.emergency && s.emergency.endedAt == null) {
    clock = s.emergency.timer;
    clockLabel = "Emergency Debate";
  }
  const sp = speaker ? seat(speaker.id) : null;
  const running = speaker?.timer.at != null;
  return (
    <section className="overflow-hidden rounded-[1.4rem] bg-[var(--d-side)] text-white shadow-[0_30px_60px_-35px_rgba(22,8,9,0.8)]" data-testid="mon-floor">
      <div className="flex flex-wrap items-center gap-2 border-b border-white/10 px-5 py-3">
        <Activity size={14} className="text-[var(--d-gold)]" />
        <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-[var(--d-side-muted)]">On the floor</span>
        <span className="ml-auto text-[11px] text-[var(--d-side-muted)]">Moderator: <b className="text-white">{s.chairs.find((c) => c.id === s.moderator)?.name ?? "—"}</b></span>
      </div>
      <div className="grid gap-5 p-5 md:grid-cols-[minmax(0,1fr)_auto]">
        <div className="min-w-0">
          <h2 className="text-xl font-extrabold leading-tight sm:text-2xl" data-testid="mon-floor-title">{title}</h2>
          {detail && <div className="mt-1 text-xs text-[var(--d-side-muted)]">{detail}</div>}
          {s.vote ? <VoteLive s={s} /> : (
            <>
              {clock && (
                <div className="mt-4 max-w-md">
                  <div className="mb-1 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[var(--d-side-muted)]"><span>{clockLabel}</span><Clock t={clock} className="text-sm text-white" /></div>
                  <Bar t={clock} />
                </div>
              )}
              {queue.length > 0 && (
                <div className="mt-4">
                  <div className="mb-1.5 flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-[var(--d-side-muted)]"><ListOrdered size={11} /> Up next</div>
                  <div className="flex flex-wrap gap-1.5" data-testid="mon-queue">
                    {queue.slice(0, 14).map((id, i) => (
                      <span key={id} className="flex items-center gap-1.5 rounded-full bg-white/10 py-0.5 pl-0.5 pr-2.5 text-[11px] font-semibold">
                        <Flag iso={seat(id)?.iso} name={seatName(s, id)} size={18} /> <span className="text-white/50">{i + 1}</span> {seatName(s, id)}
                      </span>
                    ))}
                    {queue.length > 14 && <span className="self-center text-[11px] text-white/50">+{queue.length - 14} more</span>}
                  </div>
                </div>
              )}
              {s.aside && (
                <div className="mt-4 inline-flex items-center gap-2 rounded-xl bg-[var(--d-gold)]/20 px-3 py-1.5 text-xs">
                  <b>{s.aside.kind === "rtr" ? "Right of reply" : "Yield"}:</b> {seatName(s, s.aside.seat)} · <Clock t={s.aside.timer} className="font-bold" />
                </div>
              )}
            </>
          )}
        </div>
        {sp && speaker && !s.vote && (
          <div className="flex flex-col items-center text-center md:min-w-[200px]" data-testid="mon-speaker">
            <Flag iso={sp.iso} name={sp.name} size={92} className={cn(running && "d-live-ring")} />
            <div className="mt-2 text-lg font-extrabold">{sp.name}</div>
            {sp.person && <div className="text-[11px] text-[var(--d-side-muted)]">{sp.person}</div>}
            <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--d-gold)]">{speaker.note ?? (running ? "Speaking" : "Ready to speak")}</div>
            {speaker.timer.dur > 0 && <Clock t={speaker.timer} className="mt-1 text-4xl font-black" />}
          </div>
        )}
      </div>
    </section>
  );
}

function VoteLive({ s }: { s: RoomState }) {
  const v = s.vote!;
  const t = tally(v);
  const cur = v.phase === "ballot" ? v.seq[v.idx] : null;
  return (
    <div className="mt-4" data-testid="mon-vote">
      <div className="grid max-w-lg grid-cols-4 gap-2 text-center">
        {[["For", t.yes, "text-emerald-300"], ["Against", t.no, "text-[#ff8a8a]"], ["Abstain", t.abs, "text-white"], ["Pass", t.pass, "text-[var(--d-gold)]"]].map(([l, n, c]) => (
          <div key={l as string} className="rounded-xl bg-white/10 py-2"><div className={cn("text-2xl font-black", c as string)}>{n as number}</div><div className="text-[9px] font-bold uppercase text-white/50">{l as string}</div></div>
        ))}
      </div>
      <div className="mt-2 text-xs text-[var(--d-side-muted)]">{t.cast} of {v.seq.length} voted · {v.phase === "ballot" ? (cur ? `now: ${seatName(s, cur)}` : "") : v.phase}{v.vetoes.length ? ` · veto by ${v.vetoes.map((x) => seatName(s, x)).join(", ")}` : ""}</div>
      {v.result && <div className="mt-2 inline-block rounded-lg bg-[var(--d-gold)] px-3 py-1 text-sm font-black uppercase text-[var(--d-ink)]">{v.result.outcome}</div>}
    </div>
  );
}

// ─── Motions & papers ────────────────────────────────────────────

function Motions({ s }: { s: RoomState }) {
  return (
    <section className="d-deck !p-4" data-testid="mon-motions">
      <h3 className="flex items-center gap-2 text-sm font-extrabold"><Gavel size={14} className="text-[var(--d-gold-2)]" /> Motions on the floor <span className="rounded-full bg-[var(--d-bg-2)] px-2 text-[10px]">{s.motions.length}</span></h3>
      {s.motions.length === 0 ? <p className="mt-2 text-xs text-[var(--d-muted)]">No motions waiting.</p> : (
        <ol className="mt-2 space-y-1.5">
          {s.motions.map((m, i) => (
            <li key={m.id} className="flex items-start gap-2 rounded-xl bg-[var(--d-bg)] px-3 py-2 text-xs">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--d-ink)] text-[10px] font-bold text-white">{i + 1}</span>
              <div className="min-w-0">
                <div className="font-bold">{motionLabel(s, m)}</div>
                <div className="text-[var(--d-muted)]">{describeMotion(s, m) || "—"}{m.by ? ` · by ${seatName(s, m.by)}` : ""}</div>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function Papers({ code, s }: { code: string; s: RoomState }) {
  const [view, setView] = useState<string | null>(null);
  const amends = s.amends.filter((a) => a.status === "pending" || a.status === "voting");
  return (
    <section className="d-deck !p-4" data-testid="mon-docs">
      <h3 className="flex items-center gap-2 text-sm font-extrabold"><FileText size={14} className="text-[var(--d-gold-2)]" /> Documents <span className="rounded-full bg-[var(--d-bg-2)] px-2 text-[10px]">{s.docs.length}</span></h3>
      {s.docs.length === 0 ? <p className="mt-2 text-xs text-[var(--d-muted)]">No working papers or draft resolutions yet.</p> : (
        <ul className="d-scroll mt-2 max-h-[300px] space-y-1.5 overflow-y-auto">
          {[...s.docs].reverse().map((d) => (
            <li key={d.id} className="flex items-center gap-2 rounded-xl bg-[var(--d-bg)] px-3 py-2 text-xs">
              <span className="rounded bg-[var(--d-ink)] px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">{d.code}</span>
              <span className="min-w-0 flex-1 truncate font-semibold">{d.title}</span>
              <span className="rounded-full bg-[var(--d-bg-2)] px-2 py-0.5 text-[9px] font-bold uppercase">{d.status}</span>
              <button onClick={() => setView(d.id)} className="d-btn d-btn-ink d-btn-sm shrink-0" aria-label={`View ${d.code}`} data-testid={`mon-view-${d.code}`}><Eye size={12} /> View</button>
            </li>
          ))}
        </ul>
      )}
      {amends.length > 0 && <p className="mt-2 text-[11px] font-semibold text-[var(--d-maroon)]">{amends.length} amendment{amends.length === 1 ? "" : "s"} pending</p>}
      <PaperView key={view ?? ""} code={code} s={s} docId={view} onClose={() => setView(null)} />
    </section>
  );
}

// ─── Delegates ───────────────────────────────────────────────────

type Filter = "all" | "present" | "absent" | "silent" | "speaking";

function Delegates({ s, presence }: { s: RoomState; presence: NonNullable<Data["presence"]> }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const rows = useMemo(() => scoreboard(s), [s]);
  const bySeat = useMemo(() => new Map(rows.map((r) => [r.seat.id, r])), [rows]);
  const raised = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of s.log) if (e.t === "motion" && e.by) m.set(e.by, (m.get(e.by) ?? 0) + 1);
    return m;
  }, [s.log]);
  const online = useMemo(() => new Set(presence.filter((p) => p.online && p.seatId).map((p) => p.seatId!)), [presence]);
  const list = s.floor.k === "mod" || s.floor.k === "tour" ? s.floor.list : s.gsl;
  const curSeat = s.floor.k === "cotw" ? s.floor.cur : list.cur?.seat;
  const status = (x: Seat): { label: string; cls: string } | null => {
    if (s.vote) {
      const b = s.vote.ballots[x.id];
      if (b) return { label: BALLOT_LABEL[b], cls: BALLOT_CLS[b] };
      if (s.vote.phase === "ballot" && s.vote.seq[s.vote.idx] === x.id) return { label: "Voting now", cls: "bg-[var(--d-gold)] text-white" };
    }
    if (curSeat === x.id) return { label: s.floor.k === "cotw" || list.cur?.timer.at != null ? "Speaking" : "Up now", cls: "bg-[var(--d-maroon)] text-white" };
    if (s.aside?.seat === x.id) return { label: s.aside.kind === "rtr" ? "Right of reply" : "Yielded time", cls: "bg-[var(--d-maroon)] text-white" };
    const qi = list.queue.indexOf(x.id);
    if (qi >= 0) return { label: `In queue #${qi + 1}`, cls: "bg-[var(--d-gold-soft)] text-[var(--d-gold-2)]" };
    return null;
  };
  const seats = [...s.seats].sort((a, b) => a.name.localeCompare(b.name)).filter((x) => {
    const att = s.att[x.id] ?? "A";
    const r = bySeat.get(x.id);
    if (q && ![x.name, x.person, x.school].some((v) => v?.toLowerCase().includes(q.toLowerCase()))) return false;
    if (filter === "present") return att !== "A";
    if (filter === "absent") return att === "A";
    if (filter === "silent") return att !== "A" && !r?.speeches;
    if (filter === "speaking") return !!status(x);
    return true;
  });
  const present = s.seats.filter((x) => s.att[x.id] && s.att[x.id] !== "A").length;
  const spoke = rows.filter((r) => r.speeches > 0).length;
  const filters: [Filter, string][] = [["all", `All ${s.seats.length}`], ["present", `Present ${present}`], ["absent", `Absent ${s.seats.length - present}`], ["speaking", "Active now"], ["silent", `Not spoken ${Math.max(0, present - spoke)}`]];

  return (
    <section className="d-deck !p-4" data-testid="mon-delegates">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="flex items-center gap-2 text-sm font-extrabold"><Users size={14} className="text-[var(--d-gold-2)]" /> Delegates</h3>
        <div className="d-tray ml-auto overflow-x-auto">
          {filters.map(([k, l]) => <button key={k} onClick={() => setFilter(k)} className={cn("h-7 shrink-0 rounded-[0.6rem] px-2.5 text-[11px] font-bold", filter === k ? "bg-[var(--d-ink)] text-white" : "text-[var(--d-muted)] hover:bg-[var(--d-paper)]")}>{l}</button>)}
        </div>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a delegate" className="d-input !w-44 !py-1.5 text-xs" aria-label="Find a delegate" />
      </div>
      {s.seats.length === 0 ? <p className="mt-3 text-xs text-[var(--d-muted)]">No delegations added yet.</p> : (
        <ul className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 2xl:grid-cols-3">
          {seats.map((x) => {
            const att = s.att[x.id] ?? "A";
            const r = bySeat.get(x.id);
            const st = status(x);
            return (
              <li key={x.id} className={cn("flex items-center gap-2.5 rounded-xl border bg-[var(--d-bg)] p-2.5", st ? "border-[var(--d-gold)]" : "border-[var(--d-line)]", att === "A" && "opacity-60")} data-testid={`mon-seat-${x.name}`}>
                <span className="relative">
                  <Flag iso={x.iso} name={x.name} size={34} />
                  {online.has(x.id) && <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-[var(--d-bg)] bg-emerald-500" title="Joined on a device" />}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-[13px] font-bold">{x.name}</span>
                    <span className={cn("shrink-0 rounded px-1 text-[9px] font-black", att === "PV" ? "bg-[var(--d-ink)] text-white" : att === "P" ? "bg-[var(--d-gold-soft)] text-[var(--d-gold-2)]" : "bg-[var(--d-bg-2)] text-[var(--d-muted)]")}>{att}</span>
                    {x.observer && <span className="shrink-0 text-[9px] font-bold uppercase text-[var(--d-muted)]">Obs.</span>}
                  </div>
                  {(x.person || x.school) && <div className="truncate text-[10px] text-[var(--d-muted)]">{[x.person, x.school].filter(Boolean).join(" · ")}</div>}
                  <div className="mt-0.5 flex items-center gap-2 text-[10px] text-[var(--d-muted)]">
                    <span><b className="text-[var(--d-ink)]">{r?.speeches ?? 0}</b> speeches</span>
                    <span><b className="text-[var(--d-ink)]">{fmt(r?.ms ?? 0)}</b></span>
                    <span><b className="text-[var(--d-ink)]">{raised.get(x.id) ?? 0}</b> motions</span>
                    <span className="ml-auto font-bold text-[var(--d-gold-2)]">{r?.score ?? 0} pts</span>
                  </div>
                </div>
                {st && <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[9px] font-bold uppercase", st.cls)}>{st.label}</span>}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

// ─── Messages (organizer desk) ───────────────────────────────────

function Messages({ code, s, onClearAnnounce }: { code: string; s: RoomState; onClearAnnounce: () => void }) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const after = useRef(0);
  const box = useRef<HTMLDivElement>(null);
  const load = useCallback(async () => {
    try {
      const r = await daisFetch<{ msgs: Msg[] }>(`/api/dais/org/rooms/${code}/messages?after=${after.current}`);
      if (r.msgs.length) {
        after.current = r.msgs[r.msgs.length - 1].id;
        setMsgs((m) => [...m, ...r.msgs].slice(-300));
      }
    } catch {
      /* next poll */
    }
  }, [code]);
  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    const id = setInterval(() => document.visibilityState === "visible" && void load(), 2500);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [load]);
  useEffect(() => {
    box.current?.scrollTo({ top: box.current.scrollHeight });
  }, [msgs.length]);
  useEffect(() => {
    if (location.hash === "#messages") document.getElementById("messages")?.scrollIntoView();
  }, []);
  async function send() {
    const body = text.trim();
    if (!body) return;
    setBusy(true);
    try {
      await daisFetch(`/api/dais/org/rooms/${code}/messages`, { method: "POST", json: { body } });
      setText("");
      await load();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }
  const a = s.announce;
  return (
    <section id="messages" className="d-deck flex flex-col !p-0" data-testid="mon-messages">
      <div className="flex items-center gap-2 border-b border-[var(--d-line)] px-4 py-3">
        <Building2 size={15} className="text-[var(--d-gold-2)]" />
        <div>
          <div className="text-sm font-extrabold">Secretariat General desk</div>
          <div className="text-[10px] text-[var(--d-muted)]">Private chat with this committee’s Executive Board</div>
        </div>
      </div>
      {a && (
        <div className="flex items-start gap-2 border-b border-[var(--d-line)] bg-[var(--d-maroon-soft)] px-4 py-2 text-[11px]" data-testid="mon-announce">
          <Megaphone size={12} className="mt-0.5 shrink-0 text-[var(--d-maroon)]" />
          <div className="min-w-0 flex-1">
            <div className="font-semibold">{a.text}</div>
            <div className="text-[var(--d-muted)]">{(a.acks ?? []).length ? `✓ Acknowledged by ${(a.acks ?? []).map((x) => `${x.name} (${time(x.at)})`).join(", ")}` : "On screen in the room · no chair has pressed “Got it” yet"}</div>
          </div>
          <button onClick={onClearAnnounce} className="shrink-0 text-[10px] font-bold text-[var(--d-maroon)] hover:underline">Clear</button>
        </div>
      )}
      <div ref={box} className="d-scroll max-h-[340px] min-h-[140px] flex-1 space-y-2 overflow-y-auto px-4 py-3">
        {msgs.length === 0 && <p className="py-6 text-center text-xs text-[var(--d-muted)]">No messages yet. Chairs reach you from their console’s chat → Secretariat General.</p>}
        {msgs.map((m) => {
          const mine = m.fromKey.startsWith("o:") || m.fromKey === "c:org";
          if (m.thread === "all") return <div key={m.id} className="text-center text-[10px] text-[var(--d-muted)]">📣 {m.body} · {time(m.at)}</div>;
          return (
            <div key={m.id} className={cn("flex", mine ? "justify-end" : "justify-start")} data-testid="mon-msg">
              <div className={cn("max-w-[85%] rounded-2xl px-3 py-1.5 text-[13px]", mine ? "rounded-br-md bg-[var(--d-ink)] text-white" : "rounded-bl-md bg-[var(--d-gold-soft)]")}>
                {!mine && <div className="text-[10px] font-bold text-[var(--d-gold-2)]">{m.fromName}</div>}
                <div className="whitespace-pre-wrap break-words">{m.body}</div>
                <div className={cn("text-right text-[9px]", mine ? "text-white/50" : "text-[var(--d-muted)]")}>{time(m.at)}</div>
              </div>
            </div>
          );
        })}
      </div>
      <form onSubmit={(e) => { e.preventDefault(); void send(); }} className="flex gap-2 border-t border-[var(--d-line)] p-2.5">
        <input value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} placeholder="Message the chairs…" className="d-input !py-2 text-sm" aria-label="Message the chairs" data-testid="mon-msg-input" />
        <button disabled={busy || !text.trim()} className="d-btn d-btn-maroon !px-3" aria-label="Send" data-testid="mon-msg-send">{busy ? <Spinner className="h-3 w-3" /> : <Send size={14} />}</button>
      </form>
    </section>
  );
}

// ─── Activity feed ───────────────────────────────────────────────

function Feed({ s }: { s: RoomState }) {
  const items = s.log.slice(-40).reverse();
  const line = (e: LogEntry): React.ReactNode => {
    if (e.t === "speech") {
      const remarks = Object.values(s.notes[e.id] ?? {}).map((n) => n.text).filter(Boolean);
      return (
        <>
          <b>{seatName(s, e.seat)}</b> spoke {fmt(e.ms)}{e.allot ? ` of ${fmt(e.allot)}` : ""} <span className="text-[var(--d-muted)]">({e.mode.toUpperCase()})</span>
          {remarks.map((r, i) => <span key={i} className="mt-0.5 block border-l-2 border-[var(--d-gold)] pl-2 text-[11px] italic text-[var(--d-muted)]">“{r}”</span>)}
        </>
      );
    }
    if (e.t === "motion") return <><b>{e.title}</b> {e.by ? `by ${seatName(s, e.by)} ` : ""}<span className={cn("rounded px-1 text-[9px] font-bold uppercase", e.outcome === "passed" ? "bg-emerald-700 text-white" : e.outcome === "failed" ? "bg-[var(--d-maroon)] text-white" : "bg-[var(--d-bg-2)]")}>{e.outcome}</span></>;
    if (e.t === "yield") return <>{yieldText(s, e)}</>;
    if (e.t === "point") return <>{pointText(s, e)}</>;
    if (e.t === "remark") return <>EB remark on <b>{seatName(s, e.seat)}</b> · {e.ctx}{e.pts ? ` · ${e.pts > 0 ? "+" : ""}${e.pts}` : ""}</>;
    if (e.t === "ask") return <><b>{seatName(s, e.seat)}</b> {e.follow ? "asked a follow-up to" : "asked"} <b>{seatName(s, e.target)}</b></>;
    if (e.t === "doc") return <>Document submitted{e.seats.length ? ` · ${e.seats.map((x) => seatName(s, x)).slice(0, 3).join(", ")}` : ""}</>;
    return <>Vote: <b>{e.title}</b> → <b className="uppercase">{e.outcome}</b>{e.yes != null ? ` (${e.yes}–${e.no}–${e.abs})` : ""}</>;
  };
  const icon = (e: LogEntry) => (e.t === "speech" ? Mic : e.t === "motion" ? Gavel : e.t === "doc" ? FileText : e.t === "vote" ? VoteIcon : e.t === "yield" ? CornerUpRight : e.t === "point" ? Hand : NotebookPen);
  return (
    <section className="d-deck !p-4" data-testid="mon-feed">
      <h3 className="flex items-center gap-2 text-sm font-extrabold"><MessageSquare size={14} className="text-[var(--d-gold-2)]" /> Activity</h3>
      {items.length === 0 ? <p className="mt-2 text-xs text-[var(--d-muted)]">Nothing recorded yet.</p> : (
        <ul className="d-scroll mt-2 max-h-[420px] space-y-1 overflow-y-auto">
          {items.map((e) => {
            const I = icon(e);
            return (
              <li key={e.id} className="flex items-start gap-2 rounded-lg px-1.5 py-1 text-[12px] hover:bg-[var(--d-bg)]">
                <I size={12} className="mt-0.5 shrink-0 text-[var(--d-gold-2)]" />
                <span className="min-w-0 flex-1">{line(e)}</span>
                <span className="shrink-0 text-[10px] text-[var(--d-muted)]">{time(e.at)}</span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

// ─── Appeals, impeachment, censure ───────────────────────────────
// Founder: the Secretariat General sees every appeal (and what the EB did),
// and decides an impeachment the committee passed, with that history in view.

function Discipline({ code, s, onDone }: { code: string; s: RoomState; onDone: () => void }) {
  const appeals = [...(s.appeals ?? [])].reverse();
  const impeach = [...(s.impeach ?? [])].reverse();
  const censures = [...(s.censures ?? [])].reverse();
  if (!appeals.length && !impeach.length && !censures.length && !(s.ebChanges ?? []).length) return null;
  return (
    <section className="d-deck !p-4" data-testid="mon-discipline">
      <h3 className="flex items-center gap-2 text-sm font-extrabold"><Scale size={14} className="text-[var(--d-gold-2)]" /> Appeals &amp; impeachment</h3>
      {impeach.map((im) => <ImpeachCard key={im.id} code={code} s={s} im={im} onDone={onDone} />)}
      {appeals.length > 0 && (
        <ul className="mt-3 space-y-1.5 text-xs">
          {appeals.map((a) => (
            <li key={a.id} className={cn("rounded-xl px-3 py-2", a.response ? "bg-[var(--d-bg-2)]" : "bg-[var(--d-maroon-soft)]")} data-testid="mon-appeal">
              <b>{seatName(s, a.seat)}</b> · {a.kind === "plea" ? "Plea to follow up" : "Appeal"} · Day {a.day}, {time(a.at)}
              <div>“{a.text}”</div>
              <div className="text-[var(--d-muted)]">{a.response ? `EB action: ${a.response}` : "The EB has not answered yet"}</div>
            </li>
          ))}
        </ul>
      )}
      {censures.length > 0 && (
        <ul className="mt-3 space-y-1.5 text-xs">
          {censures.map((c) => (
            <li key={c.id} className="rounded-xl bg-[var(--d-bg-2)] px-3 py-2">
              <b>Censure: {seatName(s, c.seat)}</b> · {c.status}{c.how === "motion" ? " (motion)" : " (EB)"}
              <div>“{c.reason}”</div>
            </li>
          ))}
        </ul>
      )}
      {(s.ebChanges ?? []).map((c, i) => (
        <div key={i} className="mt-2 text-xs"><b>EB change</b> Day {c.day}: {c.from} → {c.to}</div>
      ))}
    </section>
  );
}

function ImpeachCard({ code, s, im, onDone }: { code: string; s: RoomState; im: Impeachment; onDone: () => void }) {
  const [newName, setNewName] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  async function decide(accept: boolean) {
    setBusy(true);
    try {
      await daisFetch(`/api/dais/org/rooms/${code}/action`, { method: "POST", json: { type: "impeach.decide", id: im.id, accept, newName: newName.trim(), note: note.trim() } });
      toast(accept ? `${im.chairName} replaced by ${newName.trim()}` : "Impeachment declined");
      onDone();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={cn("mt-3 rounded-xl border p-3 text-xs", im.status === "sent" ? "border-[var(--d-maroon)] bg-[var(--d-maroon-soft)]" : "border-[var(--d-line)]")} data-testid="mon-impeach">
      <div className="text-sm font-extrabold">Impeach {im.chairName}</div>
      <div className="text-[var(--d-muted)]">Raised by {im.by ? seatName(s, im.by) : "the floor"}, Day {im.day} · {im.status}</div>
      <p className="mt-1">“{im.reason}”</p>
      {im.vote && <div className="mt-1">Committee vote: {im.vote.yes} for, {im.vote.no} against, {im.vote.abs} abstain (needed {im.vote.needed})</div>}
      {im.decision && <div className="mt-1 font-semibold">{im.decision.by}: {im.status === "accepted" ? `accepted, new member ${im.decision.newName}` : "declined"}{im.decision.note ? ` · ${im.decision.note}` : ""}</div>}
      {im.status === "sent" && (
        <div className="mt-2 space-y-1.5">
          <div className="font-bold">Appeal history and what the EB did is listed below. Your decision:</div>
          <input value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={60} placeholder="New member of the EB (if you accept)" className="d-input !py-1.5 text-xs" aria-label="New member" />
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="Note (optional)" className="d-input !py-1.5 text-xs" aria-label="Note" />
          <div className="flex gap-1.5">
            <button disabled={busy || newName.trim().length < 2} onClick={() => void decide(true)} className="d-btn d-btn-maroon d-btn-sm flex-1" data-testid="impeach-accept">Accept</button>
            <button disabled={busy} onClick={() => void decide(false)} className="d-btn d-btn-ghost d-btn-sm flex-1" data-testid="impeach-decline">Decline</button>
          </div>
        </div>
      )}
    </div>
  );
}
