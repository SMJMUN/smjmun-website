"use client";

import { useMemo, useState } from "react";
import { Award, BarChart3, ChevronDown, Download, FileBarChart, Grid3x3, History, Minus, Plus, Trash2, Trophy, UserSearch, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { SCORE_LABELS } from "@/lib/dais/defaults";
import { fmtSec, scoreboard, seatName, type ScoreRow } from "@/lib/dais/derive";
import type { LogEntry, RoomState } from "@/lib/dais/types";
import { Flag, Modal } from "../ui";
import { useR } from "../ctx";
import { AwardsView, RecordView } from "./Records";

const SEG_COLORS = ["#83090E", "#BB8B57", "#18171C", "#A57541", "#5A0609", "#D9B98C", "#7D7065", "#3D2A2B", "#C9A27A", "#9E1218", "#6B5E55"];

export function ScoreboardModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { state, code } = useR();
  const [tab, setTab] = useState<"rank" | "matrix" | "history" | "record" | "awards">("rank");
  const rows = useMemo(() => scoreboard(state), [state]);
  const speeches = state.log.filter((e) => e.t === "speech");
  const totalMs = speeches.reduce((a, e) => a + (e.t === "speech" ? e.ms : 0), 0);
  return (
    <Modal open={open} onClose={onClose} wide className="h-[min(760px,94vh)] max-w-5xl">
      <div className="flex h-full min-h-0 flex-col">
        <div className="flex min-w-0 items-center gap-2 border-b border-[var(--d-line)] px-4 py-3 sm:px-5">
          <span className="h-5 w-1 rounded bg-[var(--d-maroon)]" />
          <span className="text-lg font-extrabold">Scoreboard</span>
          <a href={`/chamber/r/${code}/report`} target="_blank" rel="noreferrer" className="d-btn d-btn-ink d-btn-sm ml-auto" data-testid="open-report"><FileBarChart size={12} /> Full report</a>
          <button onClick={() => downloadRecord(state, rows)} className="d-btn d-btn-gold d-btn-sm"><Download size={12} /> CSV</button>
          <button aria-label="Close" onClick={onClose} className="rounded-lg p-1.5 hover:bg-[var(--d-bg-2)]"><X size={18} /></button>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2 px-4 py-3 sm:px-5">
          {[[state.seats.length, "Delegations"], [speeches.length, "Speeches"], [fmtSec(Math.round(totalMs / 1000)), "Speaking time"]].map(([n, l]) => (
            <span key={l as string} className="d-chip !py-1"><b className="text-sm tnum">{n}</b><span className="text-[9px] uppercase tracking-wider text-[var(--d-muted)]">{l}</span></span>
          ))}
          <div className="d-scroll flex w-full max-w-full gap-1 overflow-x-auto rounded-xl bg-[var(--d-bg-2)] p-1 sm:ml-auto sm:w-auto">
            {([["rank", Trophy, "Ranking"], ["record", UserSearch, "Records"], ["awards", Award, "Awards"], ["matrix", Grid3x3, "Matrix"], ["history", History, "History"]] as const).map(([k, Icon, l]) => (
              <button key={k} data-testid={`score-tab-${k}`} onClick={() => setTab(k)} className={cn("flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold sm:px-3", tab === k ? "bg-[var(--d-ink)] text-white" : "text-[var(--d-muted)]")}><Icon size={12} />{l}</button>
            ))}
          </div>
        </div>
        <div className="d-scroll min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden px-4 pb-5 sm:px-5" data-testid="score-body">
          {tab === "rank" && <Ranking rows={rows} />}
          {tab === "matrix" && <Matrix rows={rows} />}
          {tab === "history" && <HistoryView />}
          {tab === "record" && <RecordView />}
          {tab === "awards" && <AwardsView />}
        </div>
      </div>
    </Modal>
  );
}

function Ranking({ rows }: { rows: ScoreRow[] }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="text-[9px] uppercase tracking-wider text-[var(--d-muted)]">
          <th className="w-8 py-2 text-left">#</th>
          <th className="text-left">Delegation</th>
          <th className="w-20 text-right">Speeches</th>
          <th className="w-20 text-right">Time</th>
          <th className="w-24 text-right">Score</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <RankRow key={r.seat.id} r={r} rank={i + 1} open={open === r.seat.id} toggle={() => setOpen(open === r.seat.id ? null : r.seat.id)} />
        ))}
      </tbody>
    </table>
  );
}

function RankRow({ r, rank, open, toggle }: { r: ScoreRow; rank: number; open: boolean; toggle: () => void }) {
  const { state, dispatch } = useR();
  const [adj, setAdj] = useState(0);
  const [reason, setReason] = useState("");
  const total = Math.max(1, r.breakdown.reduce((a, b) => a + Math.max(0, b.pts), 0));
  return (
    <>
      <tr onClick={toggle} className={cn("cursor-pointer border-t border-[var(--d-line)] hover:bg-[var(--d-paper)]", open && "bg-[var(--d-paper)]")}>
        <td className="py-2 text-xs font-bold text-[var(--d-muted)]">{rank}</td>
        <td><span className="flex items-center gap-2 font-semibold"><Flag iso={r.seat.iso} name={r.seat.name} size={22} />{r.seat.name}</span></td>
        <td className="text-right tnum">{r.speeches}</td>
        <td className="text-right tnum">{fmtSec(Math.round(r.ms / 1000))}</td>
        <td className="text-right"><span className="inline-flex items-center gap-1 rounded-lg bg-[var(--d-gold-soft)] px-2 py-0.5 font-black text-[var(--d-gold-2)] tnum">{r.score}<span className="text-[9px]">pts</span></span> <ChevronDown size={12} className={cn("inline transition", open && "rotate-180")} /></td>
      </tr>
      {open && (
        <tr className="bg-[var(--d-paper)]">
          <td />
          <td colSpan={4} className="pb-4 pr-2">
            <div className="text-[9px] font-bold uppercase tracking-wider text-[var(--d-muted)]">Points breakdown</div>
            <div className="mt-1 flex h-2 overflow-hidden rounded-full bg-[var(--d-line)]">
              {r.breakdown.filter((b) => b.pts > 0).map((b, i) => <div key={b.key} title={`${b.label}: ${b.pts}`} style={{ width: `${(b.pts / total) * 100}%`, background: SEG_COLORS[i % SEG_COLORS.length] }} />)}
            </div>
            <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px]">
              {r.breakdown.map((b, i) => <span key={b.key} className="flex items-center gap-1"><span className="h-2 w-2 rounded-full" style={{ background: SEG_COLORS[i % SEG_COLORS.length] }} />{b.label} <b>{b.pts > 0 ? "+" : ""}{b.pts}</b></span>)}
              {r.quality != null && <span>Quality avg <b>{r.quality}%</b></span>}
            </div>
            {r.timeline.length > 0 && (
              <>
                <div className="mt-3 text-[9px] font-bold uppercase tracking-wider text-[var(--d-muted)]">Timeline</div>
                <ul className="mt-1 space-y-0.5 text-[11px]">
                  {[...r.timeline].sort((a, b) => b.at - a.at).slice(0, 30).map((t, i) => (
                    <li key={i} className="flex justify-between gap-3"><span>{t.label}</span><span className="text-[var(--d-muted)]">{t.at ? new Date(t.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : ""} <b className="ml-2 text-[var(--d-ink)]">{t.pts > 0 ? "+" : ""}{t.pts}</b></span></li>
                  ))}
                </ul>
              </>
            )}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold">Adjust points</span>
              <button aria-label="Remove a point" onClick={() => setAdj(adj - 1)} className="rounded-lg border border-[var(--d-line)] p-1"><Minus size={11} /></button>
              <span className="w-8 text-center font-black tnum">{adj > 0 ? `+${adj}` : adj}</span>
              <button aria-label="Add a point" onClick={() => setAdj(adj + 1)} className="rounded-lg bg-[var(--d-ink)] p-1 text-white"><Plus size={11} /></button>
              <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (optional)" className="d-input !w-auto flex-1 !py-1 text-xs" />
              <button disabled={!adj} onClick={() => { if (dispatch({ type: "score.adjust", seat: r.seat.id, pts: adj, reason })) { setAdj(0); setReason(""); } }} className="d-btn d-btn-gold d-btn-sm">Apply</button>
            </div>
            {state.adj.filter((a) => a.seat === r.seat.id).map((a) => (
              <div key={a.id} className="mt-1 flex items-center gap-2 text-[11px] text-[var(--d-muted)]">
                <b className="text-[var(--d-ink)]">{a.pts > 0 ? "+" : ""}{a.pts}</b> {a.reason || "Manual adjustment"} · {state.chairs.find((c) => c.id === a.by)?.name ?? "Chair"}
                <button aria-label="Undo adjustment" onClick={() => dispatch({ type: "score.unadjust", id: a.id })} className="hover:text-[var(--d-maroon)]"><Trash2 size={11} /></button>
              </div>
            ))}
          </td>
        </tr>
      )}
    </>
  );
}

function Matrix({ rows }: { rows: ScoreRow[] }) {
  const { state } = useR();
  const keys = (Object.keys(state.settings.points.src) as (keyof typeof SCORE_LABELS)[]).filter((k) => state.settings.points.src[k].on);
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] text-xs">
        <thead>
          <tr className="text-[9px] uppercase tracking-wider text-[var(--d-muted)]">
            <th className="sticky left-0 bg-[var(--d-bg)] py-2 text-left">Delegation</th>
            {keys.map((k) => <th key={k} className="px-1 text-center font-bold">{SCORE_LABELS[k].replace(" (per min)", "").replace(" (P/PV)", "")}</th>)}
            <th className="px-1 text-center">Adj.</th>
            <th className="px-1 text-center">Quality</th>
            <th className="px-1 text-right">Total</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.seat.id} className="border-t border-[var(--d-line)]">
              <td className="sticky left-0 bg-[var(--d-bg)] py-1.5"><span className="flex items-center gap-1.5 font-semibold"><Flag iso={r.seat.iso} name={r.seat.name} size={18} />{r.seat.name}</span></td>
              {keys.map((k) => {
                const v = r.breakdown.find((b) => b.key === k)?.pts ?? 0;
                return <td key={k} className={cn("text-center tnum", v ? "font-bold" : "text-[var(--d-line-2)]")}>{v || "·"}</td>;
              })}
              <td className="text-center tnum">{r.breakdown.find((b) => b.key === "adjust")?.pts ?? "·"}</td>
              <td className="text-center tnum">{r.quality != null ? `${r.quality}%` : "·"}</td>
              <td className="text-right font-black tnum">{r.score}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function HistoryView() {
  const { state } = useR();
  const [open, setOpen] = useState<string | null>(state.segs[state.segs.length - 1]?.id ?? null);
  const bySeg = useMemo(() => {
    const m = new Map<string, LogEntry[]>();
    for (const e of state.log) if ("seg" in e) m.set(e.seg, [...(m.get(e.seg) ?? []), e]);
    return m;
  }, [state.log]);
  // hide closed segments where nothing happened (e.g. a GSL between two caucuses)
  const segs = [...state.segs].reverse().filter((g, i) => i === 0 || g.end == null || (bySeg.get(g.id)?.length ?? 0) > 0);
  const votes = state.log.filter((e) => e.t === "vote");
  if (!segs.length) return <p className="py-10 text-center text-sm text-[var(--d-muted)]">Nothing recorded yet.</p>;
  return (
    <div className="space-y-2">
      {votes.length > 0 && (
        <div className="rounded-xl border border-[var(--d-line)] bg-[var(--d-paper)] p-3 text-xs">
          <div className="mb-1 font-bold">Votes</div>
          {votes.map((v) => v.t === "vote" && <div key={v.id} className="flex justify-between"><span>{v.title}</span><b className={v.outcome === "passed" ? "text-[var(--d-gold-2)]" : "text-[var(--d-maroon)]"}>{v.outcome}</b></div>)}
        </div>
      )}
      {segs.map((sg) => {
        const items = bySeg.get(sg.id) ?? [];
        const speeches = items.filter((e) => e.t === "speech");
        const ms = speeches.reduce((a, e) => a + (e.t === "speech" ? e.ms : 0), 0);
        const isOpen = open === sg.id;
        return (
          <div key={sg.id} className={cn("rounded-xl border bg-[var(--d-paper)]", isOpen ? "border-[var(--d-gold)]" : "border-[var(--d-line)]")}>
            <button onClick={() => setOpen(isOpen ? null : sg.id)} className="flex w-full items-center gap-2 px-3 py-2 text-left">
              <BarChart3 size={13} className="text-[var(--d-gold-2)]" />
              <span className="min-w-0 flex-1"><span className="block truncate text-sm font-bold">{sg.title}</span><span className="text-[10px] text-[var(--d-muted)]">{time(sg.at)}{sg.end ? `–${time(sg.end)}` : " · now"}{sg.by ? ` · raised by ${seatName(state, sg.by)}` : ""}</span></span>
              <span className="text-[11px] text-[var(--d-muted)]">{speeches.length} speeches · {fmtSec(Math.round(ms / 1000))}</span>
              <ChevronDown size={13} className={cn("transition", isOpen && "rotate-180")} />
            </button>
            {isOpen && (
              <ul className="border-t border-[var(--d-line)] px-3 py-2 text-xs">
                {items.length === 0 && <li className="text-[var(--d-muted)]">No speeches yet.</li>}
                {items.map((e) => <HistoryItem key={e.id} e={e} />)}
              </ul>
            )}
          </div>
        );
      })}
    </div>
  );
}

function HistoryItem({ e }: { e: LogEntry }) {
  const { state } = useR();
  if (e.t === "speech") {
    const seat = state.seats.find((x) => x.id === e.seat);
    const notes = Object.entries(state.notes[e.id] ?? {});
    return (
      <li className="border-b border-[var(--d-line)] py-1.5 last:border-0">
        <div className="flex items-center gap-2">
          <Flag iso={seat?.iso} name={seat?.name ?? ""} size={18} />
          <span className="font-semibold">{seat?.name}</span>
          {e.mode !== "gsl" && <span className="text-[10px] text-[var(--d-muted)]">{e.mode === "rtr" ? "right of reply" : e.mode === "yield" ? "yielded time" : e.mode === "rights" ? "vote explanation" : ""}</span>}
          <span className="ml-auto text-[var(--d-muted)]">{time(e.at)}</span>
          <b className="w-10 text-right tnum">{fmtSec(Math.round(e.ms / 1000))}</b>
        </div>
        {notes.map(([cid, n]) => n.text && <p key={cid} className="ml-6 mt-0.5 text-[11px] text-[var(--d-ink)]/80">“{n.text}” <span className="text-[var(--d-muted)]">— {state.chairs.find((c) => c.id === cid)?.name ?? "Chair"}</span></p>)}
      </li>
    );
  }
  if (e.t === "motion") {
    return (
      <li className="flex items-center gap-2 border-b border-[var(--d-line)] py-1.5 last:border-0">
        {e.by && <Flag iso={state.seats.find((x) => x.id === e.by)?.iso} name={seatName(state, e.by)} size={18} />}
        <span><b>{e.by ? seatName(state, e.by) : "Chair"}</b> · {e.title}{e.detail ? ` · ${e.detail}` : ""}</span>
        <span className={cn("ml-auto rounded-full px-2 py-0.5 text-[9px] font-bold uppercase", e.outcome === "passed" ? "bg-[var(--d-gold-soft)] text-[var(--d-gold-2)]" : e.outcome === "pending" ? "bg-[var(--d-bg-2)]" : "bg-[var(--d-maroon-soft)] text-[var(--d-maroon)]")}>{e.outcome === "pending" ? "on the floor" : e.outcome}</span>
      </li>
    );
  }
  return null;
}

const time = (at: number) => new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

function downloadRecord(s: RoomState, rows: ScoreRow[]) {
  const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const keys = Object.keys(s.settings.points.src) as (keyof typeof SCORE_LABELS)[];
  const lines = [
    ["Rank", "Delegation", "Speeches", "Speaking time (s)", ...keys.map((k) => SCORE_LABELS[k]), "Adjustments", "Quality %", "Score"].map(esc).join(","),
    ...rows.map((r, i) => [i + 1, r.seat.name, r.speeches, Math.round(r.ms / 1000), ...keys.map((k) => r.breakdown.find((b) => b.key === k)?.pts ?? 0), r.breakdown.find((b) => b.key === "adjust")?.pts ?? 0, r.quality ?? "", r.score].map(esc).join(",")),
    "",
    ["Time", "Segment", "Delegation", "Type", "Seconds", "Chair notes"].map(esc).join(","),
    ...s.log.filter((e) => e.t === "speech").map((e) => {
      const x = e as Extract<LogEntry, { t: "speech" }>;
      const seg = s.segs.find((g) => g.id === x.seg);
      const notes = Object.entries(s.notes[x.id] ?? {}).map(([c, n]) => `${s.chairs.find((ch) => ch.id === c)?.name ?? "Chair"}: ${n.text}`).join(" | ");
      return [new Date(x.at).toISOString(), seg?.title ?? "", seatName(s, x.seat), x.mode, Math.round(x.ms / 1000), notes].map(esc).join(",");
    }),
  ];
  const blob = new Blob(["﻿" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${(s.committee.short || "committee").replace(/[^\w-]+/g, "_")}_record.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
