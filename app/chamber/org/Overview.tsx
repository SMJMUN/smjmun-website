"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Activity, Award, CheckCircle2, Clock, Eye, FileBarChart, Megaphone, MessageSquare, Mic, Radio, RefreshCw, Send, Undo2, Users, Vote, Wand2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { fmt } from "@/lib/dais/derive";
import type { Announcement, Awards, RoomState } from "@/lib/dais/types";
import { CommitteeIcon, Flag, Modal, PageLoader, Spinner } from "../_components/ui";
import { daisFetch, toast } from "../_lib/store";

interface LiveRoom {
  code: string;
  committee: RoomState["committee"];
  event: string;
  lastOrg: { fromChair: boolean; from: string; body: string; at: number } | null;
  chairs: string[];
  conference: string | null;
  updatedAt: number;
  live: {
    phase: RoomState["phase"];
    day: number;
    floor: string;
    speaker: string | null;
    running: boolean;
    left: number | null;
    present: number;
    seats: number;
    motionsPending: number;
    speeches: number;
    ms: number;
    docs: number;
    amendsPending: number;
    awards: Awards["status"];
    announce: Announcement | null;
    rec: boolean;
    mic: { on: boolean; by: string; at: number; req: boolean };
    vote: { title: string; cast: number; of: number; phase: string } | null;
    lastAt: number;
  };
  awardNoms: number;
  canApprove: boolean;
  canBroadcast: boolean;
}

const PHASE: Record<string, [string, string]> = {
  setup: ["Setting up", "bg-[var(--d-bg-2)] text-[var(--d-muted)]"],
  rollcall: ["Roll call", "bg-[var(--d-gold-soft)] text-[var(--d-gold-2)]"],
  live: ["In session", "bg-[var(--d-maroon)] text-white"],
  ended: ["Ended", "bg-[var(--d-ink)] text-white"],
};

/** Founder / Committee Head view: every committee at a glance, broadcast, awards approval. */
export function Overview({ onSetup }: { onSetup: () => void }) {
  const [rooms, setRooms] = useState<LiveRoom[] | null>(null);
  const [at, setAt] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [review, setReview] = useState<string | null>(null);
  const [pick, setFilter] = useState<"active" | "all" | null>(null);
  const [event, setEvent] = useState<string>("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await daisFetch<{ rooms: LiveRoom[]; now: number }>("/api/dais/org/overview");
      setRooms(r.rooms);
      setAt(r.now);
      setLoadError("");
    } catch (e) {
      const msg = (e as Error).message || "Could not load committees.";
      setLoadError(msg);
      toast(msg, "error");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    const id = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 4000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [load]);

  const events = useMemo(() => [...new Set((rooms ?? []).map((r) => r.event).filter(Boolean))], [rooms]);
  const inEvent = useMemo(() => (rooms ?? []).filter((r) => !event || r.event === event), [rooms, event]);
  const active = inEvent.filter((r) => r.live.phase === "live" || r.live.phase === "rollcall");
  // Until the organizer picks a view: show what is in session, or every room
  // when nothing has started yet (new committees must not look missing).
  const filter = pick ?? (active.length ? "active" : "all");
  const shown = useMemo(() => inEvent.filter((r) => filter === "all" || r.live.phase === "live" || r.live.phase === "rollcall" || r.live.awards === "submitted"), [inEvent, filter]);
  const hidden = inEvent.length - shown.length;
  const pendingAwards = inEvent.filter((r) => r.live.awards === "submitted" && r.canApprove);
  const kpi = {
    live: active.length,
    present: active.reduce((a, r) => a + r.live.present, 0),
    seats: active.reduce((a, r) => a + r.live.seats, 0),
    onAir: inEvent.filter((r) => r.live.mic.on).length,
    waiting: inEvent.filter((r) => r.lastOrg?.fromChair).length,
    voting: active.filter((r) => r.live.vote).length,
  };
  const tiles: [typeof Activity, string | number, string][] = [
    [Activity, kpi.live, "in session"],
    [Users, `${kpi.present}/${kpi.seats}`, "present"],
    [Vote, kpi.voting, "voting now"],
    [Radio, kpi.onAir, "mics on air"],
    [MessageSquare, kpi.waiting, "chair messages"],
    [Award, pendingAwards.length, "awards to OK"],
  ];

  return (
    <section data-testid="overview">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-[var(--d-gold-2)]">Live floor</p>
          <h1 className="mt-1 text-3xl font-extrabold tracking-tight">What’s happening in every committee</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {events.length > 0 && (
            <select className="d-input !w-auto !py-2 text-xs font-bold" value={event} onChange={(e) => setEvent(e.target.value)} aria-label="Conference">
              <option value="">All conferences</option>
              {events.map((x) => <option key={x} value={x}>{x}</option>)}
            </select>
          )}
          <div className="d-tray">
            {(["active", "all"] as const).map((k) => <button key={k} onClick={() => setFilter(k)} className={cn("h-8 rounded-[0.7rem] px-3 text-xs font-bold", filter === k ? "bg-[var(--d-ink)] text-white" : "text-[var(--d-muted)] hover:bg-[var(--d-paper)]")}>{k === "active" ? "In session" : "All rooms"}</button>)}
            <button onClick={() => void load()} className="d-tool d-tool-sm" aria-label="Refresh">{loading ? <Spinner className="h-3 w-3" /> : <RefreshCw size={12} />}</button>
          </div>
        </div>
      </div>

      <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6" data-testid="kpis">
        {tiles.map(([Icon, v, l]) => (
          <div key={l} className="d-deck flex items-center gap-3 !p-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--d-gold-soft)] text-[var(--d-gold-2)]"><Icon size={16} /></span>
            <div className="min-w-0"><div className="text-xl font-black leading-none">{v}</div><div className="mt-0.5 text-[10px] font-bold uppercase leading-tight tracking-wide text-[var(--d-muted)]">{l}</div></div>
          </div>
        ))}
      </div>

      {pendingAwards.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl bg-[var(--d-gold-soft)] px-4 py-2.5 text-sm font-semibold text-[var(--d-gold-2)]" data-testid="awards-pending">
          <Award size={16} /> {pendingAwards.length} committee{pendingAwards.length === 1 ? " has" : "s have"} sent winners for your approval:
          {pendingAwards.map((r) => <button key={r.code} onClick={() => setReview(r.code)} className="rounded-lg bg-white px-2 py-0.5 text-xs font-bold text-[var(--d-ink)] hover:ring-1 hover:ring-[var(--d-gold)]">{r.committee.short || r.code}</button>)}
        </div>
      )}

      <Broadcast rooms={inEvent} onSent={load} />

      {rooms === null && loadError ? (
        <div className="d-deck p-10 text-center">
          <p className="text-sm font-semibold text-[var(--d-ink)]">Could not load committees</p>
          <p className="mt-1 text-xs text-[var(--d-muted)]">{loadError}</p>
          <button onClick={() => void load()} className="d-btn d-btn-maroon mt-4">Retry</button>
        </div>
      ) : rooms === null ? (
        <PageLoader label="Loading committees" />
      ) : rooms.length === 0 ? (
        <div className="d-deck p-10 text-center">
          <p className="text-sm text-[var(--d-muted)]">No committees yet.</p>
          <button onClick={onSetup} className="d-btn d-btn-maroon mt-4"><Wand2 size={14} /> Set up your conference</button>
        </div>
      ) : shown.length === 0 ? (
        <div className="d-deck p-8 text-center text-sm text-[var(--d-muted)]">{filter === "active" ? "No committee is in session right now." : "No committees here."} {filter === "active" && inEvent.length > 0 && <button className="font-bold text-[var(--d-maroon)] underline" onClick={() => setFilter("all")}>Show all {inEvent.length}</button>}</div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {shown.map((r) => <LiveCard key={r.code} r={r} now={at} onReview={() => setReview(r.code)} />)}
          {filter === "active" && hidden > 0 && (
            <button onClick={() => setFilter("all")} className="d-deck flex items-center justify-center !p-4 text-sm font-bold text-[var(--d-maroon)] hover:ring-1 hover:ring-[var(--d-gold)]" data-testid="show-not-started">
              + {hidden} committee{hidden === 1 ? "" : "s"} not in session · Show all
            </button>
          )}
        </div>
      )}
      <AwardsReview code={review} onClose={() => setReview(null)} onDone={load} />
    </section>
  );
}

function LiveCard({ r, now, onReview }: { r: LiveRoom; now: number; onReview: () => void }) {
  const l = r.live;
  const idle = l.phase === "live" && now - l.lastAt > 20 * 60_000;
  const acks = l.announce?.acks ?? [];
  const stats: [React.ReactNode, string, string][] = [
    [<Users key="u" size={11} />, `${l.present}/${l.seats}`, "present"],
    ["", String(l.speeches), "speeches"],
    ["", String(l.motionsPending), "motions"],
    ["", String(l.docs), "docs"],
  ];
  return (
    <div className="d-deck flex min-w-0 flex-col !p-4" data-testid={`live-${r.code}`}>
      <div className="flex items-start gap-3">
        <CommitteeIcon icon={r.committee.icon} size={38} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="truncate text-base font-extrabold">{r.committee.short || "Untitled"}</span>
            <span className={cn("rounded-full px-2 py-0.5 text-[9px] font-bold uppercase", PHASE[l.phase]?.[1])}>{PHASE[l.phase]?.[0] ?? l.phase}</span>
            <span className="rounded-full bg-[var(--d-bg-2)] px-2 py-0.5 text-[9px] font-bold uppercase">Day {l.day}</span>
            {l.mic.on && <span className="d-onair !py-0.5 !text-[8px]">On air</span>}
            {l.rec && <span className="d-onair !py-0.5 !text-[8px]">Rec</span>}
            {l.phase === "live" && !l.rec && <span className="rounded-full bg-[var(--d-gold-soft)] px-2 py-0.5 text-[9px] font-bold uppercase text-[var(--d-gold-2)]" data-testid="not-recording" title="Google Drive is not connected, or the Executive Board's laptop refused the microphone">Not recording</span>}
          </div>
          <div className="truncate text-xs text-[var(--d-muted)]">{r.committee.topic || "No agenda set"}</div>
          <div className="truncate text-[10px] text-[var(--d-muted)]">{r.chairs.join(", ") || "No Executive Board"} · {r.code}</div>
        </div>
      </div>
      {(l.phase === "live" || l.phase === "rollcall") && (
        <div className="mt-3 rounded-xl bg-[var(--d-side)] px-3 py-2 text-white">
          <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[var(--d-side-muted)]"><Activity size={11} /> {l.phase === "rollcall" ? "Roll call" : "On the floor"}</div>
          <div className="truncate text-sm font-bold">{l.phase === "rollcall" ? `${l.present} of ${l.seats} marked present` : l.floor}</div>
          {l.vote && (
            <div className="mt-1 flex items-center gap-2 text-xs">
              <Vote size={11} /> {l.vote.cast}/{l.vote.of} voted
              <span className="h-1 flex-1 overflow-hidden rounded-full bg-white/15"><span className="block h-full bg-[var(--d-gold)]" style={{ width: `${l.vote.of ? (l.vote.cast / l.vote.of) * 100 : 0}%` }} /></span>
            </div>
          )}
          {l.speaker && !l.vote && <div className="mt-0.5 flex items-center gap-1.5 text-xs"><Mic size={11} className={cn(l.running && "text-[var(--d-gold)]")} /> {l.speaker}{l.left != null && <span className="ml-auto font-mono text-[var(--d-gold)]">{fmt(l.left)}</span>}</div>}
        </div>
      )}
      {idle && <div className="mt-2 flex items-center gap-1 rounded-lg bg-[var(--d-maroon-soft)] px-2 py-1 text-[11px] font-semibold text-[var(--d-maroon)]"><Clock size={11} /> No activity for {Math.round((now - l.lastAt) / 60000)} min</div>}
      {r.lastOrg?.fromChair && (
        <a href={`/chamber/org/${r.code}#messages`} className="mt-2 flex items-start gap-1.5 rounded-lg bg-[var(--d-gold-soft)] px-2 py-1.5 text-[11px] text-[var(--d-ink)]" data-testid={`chair-msg-${r.code}`}>
          <MessageSquare size={12} className="mt-0.5 shrink-0 text-[var(--d-gold-2)]" />
          <span className="min-w-0"><b>{r.lastOrg.from}:</b> <span className="line-clamp-2">{r.lastOrg.body}</span></span>
        </a>
      )}
      {l.announce && (
        <div className="mt-2 flex items-center gap-1.5 text-[11px] text-[var(--d-maroon)]" data-testid={`ack-${r.code}`}>
          <Megaphone size={11} className="shrink-0" /> <span className="min-w-0 truncate">{l.announce.text}</span>
          <span className={cn("ml-auto shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-bold", acks.length ? "bg-[var(--d-gold-soft)] text-[var(--d-gold-2)]" : "bg-[var(--d-bg-2)] text-[var(--d-muted)]")}>
            {acks.length ? `✓ Seen by ${acks.map((x) => x.name).join(", ")}` : "Delivered · awaiting “Got it”"}
          </span>
        </div>
      )}
      <div className="mt-auto grid grid-cols-4 gap-1 pt-3 text-center">
        {stats.map(([i, n, label]) => (
          <div key={label} className="rounded-lg bg-[var(--d-bg-2)] py-1"><div className="flex items-center justify-center gap-0.5 text-sm font-black">{i}{n}</div><div className="text-[8px] font-bold uppercase text-[var(--d-muted)]">{label}</div></div>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <div className="d-tray">
          <a href={`/chamber/r/${r.code}/report`} target="_blank" rel="noreferrer" className="d-tool d-tool-sm !px-2.5" data-testid={`report-${r.code}`}><FileBarChart size={12} /> Report</a>
          {(l.awards === "submitted" || l.awards === "approved") && (
            <button onClick={onReview} className={cn("d-tool d-tool-sm !px-2.5", l.awards === "submitted" && "!bg-[var(--d-gold)] !text-white")} data-testid={`review-${r.code}`}><Award size={12} /> {l.awards === "submitted" ? "Approve" : "Winners"}</button>
          )}
        </div>
        <a href={`/chamber/org/${r.code}`} className="d-btn d-btn-ink d-btn-sm ml-auto" data-testid={`watch-${r.code}`}><Eye size={12} /> Monitor</a>
      </div>
    </div>
  );
}

function Broadcast({ rooms, onSent }: { rooms: LiveRoom[]; onSent: () => void }) {
  const [text, setText] = useState("");
  const [target, setTarget] = useState<"active" | string>("active");
  const [busy, setBusy] = useState(false);
  const can = rooms.filter((r) => r.canBroadcast);
  const active = can.filter((r) => r.live.phase === "live" || r.live.phase === "rollcall");
  if (!can.length) return null;
  async function send() {
    setBusy(true);
    try {
      const codes = target === "active" ? undefined : [target];
      const r = await daisFetch<{ sent: string[]; failed: string[] }>("/api/dais/org/broadcast", { method: "POST", json: { text, codes } });
      toast(`Sent to ${r.sent.length} committee${r.sent.length === 1 ? "" : "s"}${r.failed.length ? ` · failed: ${r.failed.join(", ")}` : ""}`);
      setText("");
      onSent();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }
  const quick = ["Lunch break in 10 minutes", "Please return to your committees — session resumes in 5 minutes", "Committee session ends in 15 minutes"];
  return (
    <div className="d-deck mb-4 !p-4" data-testid="broadcast">
      <div className="mb-2 flex items-center gap-2 text-sm font-extrabold"><Megaphone size={15} className="text-[var(--d-maroon)]" /> Announce to committees</div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <select className="d-input sm:!w-60" value={target} onChange={(e) => setTarget(e.target.value)} aria-label="Send to">
          <option value="active">All in session ({active.length})</option>
          {can.map((r) => <option key={r.code} value={r.code}>{r.committee.short || r.code} only</option>)}
        </select>
        <input className="d-input flex-1" value={text} maxLength={500} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && text.trim() && !busy && void send()} placeholder="e.g. Lunch break in 10 minutes" aria-label="Announcement" />
        <button onClick={() => void send()} disabled={busy || !text.trim() || (target === "active" && !active.length)} className="d-btn d-btn-maroon" data-testid="broadcast-send">{busy ? <Spinner className="h-3 w-3" /> : <Send size={13} />} Send</button>
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {quick.map((q) => <button key={q} onClick={() => setText(q)} className="rounded-full border border-[var(--d-line)] px-2.5 py-0.5 text-[11px] text-[var(--d-muted)] hover:border-[var(--d-gold)] hover:text-[var(--d-ink)]">{q}</button>)}
      </div>
      <p className="mt-2 text-[10px] text-[var(--d-muted)]">Shows as a banner (with a knock sound) on every chair’s console and delegate’s device in the chosen committees, and is posted in their “Everyone” chat. Each committee card shows when its chairs press “Got it”.</p>
    </div>
  );
}

function AwardsReview({ code, onClose, onDone }: { code: string | null; onClose: () => void; onDone: () => void }) {
  const [data, setData] = useState<{ state: RoomState; canApprove: boolean } | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!code) return;
    let dead = false;
    daisFetch<{ state: RoomState; canApprove: boolean }>(`/api/dais/org/rooms/${code}`)
      .then((r) => !dead && setData(r))
      .catch((e) => toast((e as Error).message, "error"));
    return () => {
      dead = true;
      setData(null);
      setNote("");
    };
  }, [code]);
  async function decide(status: "approved" | "returned") {
    if (!code) return;
    if (status === "returned" && !note.trim()) return toast("Write a note telling the chairs what to change.", "error");
    setBusy(true);
    try {
      await daisFetch(`/api/dais/org/rooms/${code}/awards`, { method: "POST", json: { status, note } });
      toast(status === "approved" ? "Winners approved." : "Returned to the chairs.");
      onDone();
      onClose();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }
  const s = data?.state;
  const aw = s?.awards;
  return (
    <Modal open={!!code} onClose={onClose} title={s ? `Winners · ${s.committee.short}` : "Winners"} className="max-w-2xl">
      {!s || !aw ? <div className="flex justify-center p-10"><Spinner /></div> : (
        <div className="p-5" data-testid="awards-review">
          <p className="text-xs text-[var(--d-muted)]">The chairs’ choice of winners, with their remarks. Marks are shown so you can see where the chairs differ from the numbers.</p>
          <ul className="mt-3 space-y-2">
            {aw.noms.map((n) => {
              const seat = s.seats.find((x) => x.id === n.seat);
              const m = aw.marks[n.seat] ?? {};
              const total = Object.values(m).reduce((a, b) => a + b, 0);
              return (
                <li key={n.id} className="rounded-xl border border-[var(--d-line)] bg-[var(--d-paper)] p-3">
                  <div className="flex flex-wrap items-center gap-2 text-sm"><Award size={15} className="text-[var(--d-gold-2)]" /><b>{n.award}</b> · <Flag iso={seat?.iso} name={seat?.name ?? ""} size={16} /> <b>{seat?.name}</b><span className="ml-auto text-[11px] text-[var(--d-muted)]">{Object.keys(m).length ? `marks ${Math.round(total * 100) / 100}` : "no marks"}</span></div>
                  {n.remark && <p className="mt-1 text-xs italic text-[var(--d-muted)]">“{n.remark}”</p>}
                </li>
              );
            })}
          </ul>
          <a href={`/chamber/r/${code}/report`} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-[var(--d-maroon)] hover:underline"><FileBarChart size={12} /> Open the full committee report</a>
          {aw.status === "approved" ? (
            <div className="mt-4 flex items-center justify-between gap-2 rounded-xl bg-[var(--d-gold-soft)] p-3 text-sm font-bold text-[var(--d-gold-2)]">
              <span className="flex items-center gap-1"><CheckCircle2 size={15} /> Approved{aw.reviewedBy ? ` by ${aw.reviewedBy}` : ""}</span>
              <a href={`/chamber/r/${code}/certificates`} target="_blank" rel="noreferrer" className="d-btn d-btn-gold d-btn-sm ml-auto" data-testid="org-certs">Certificates</a>
              {data.canApprove && <button disabled={busy} onClick={() => void decide("returned")} className="d-btn d-btn-ghost d-btn-sm"><Undo2 size={12} /> Re-open</button>}
            </div>
          ) : data.canApprove ? (
            <>
              <textarea className="d-input mt-4 min-h-[60px] text-sm" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note to the chairs (required when returning)" aria-label="Note to chairs" />
              <div className="mt-3 flex justify-end gap-2">
                <button disabled={busy} onClick={() => void decide("returned")} className="d-btn d-btn-ghost"><Undo2 size={13} /> Return for changes</button>
                <button disabled={busy} onClick={() => void decide("approved")} className="d-btn d-btn-maroon" data-testid="approve"><CheckCircle2 size={13} /> Approve winners</button>
              </div>
            </>
          ) : (
            <p className="mt-4 text-xs text-[var(--d-muted)]">Only the Secretariat General can approve these.</p>
          )}
        </div>
      )}
    </Modal>
  );
}
