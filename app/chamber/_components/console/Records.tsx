"use client";

import { useMemo, useRef, useState } from "react";
import { Award, CheckCircle2, ChevronDown, FileSpreadsheet, Lock, MessageSquareText, Plus, Send, Trash2, Unlock, Undo2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { findCountry } from "@/lib/dais/countries";
import { AWARD_NAMES } from "@/lib/dais/defaults";
import { BALLOT_LABEL, fmtSec, scoreboard, seatName } from "@/lib/dais/derive";
import { uid } from "@/lib/dais/engine";
import { awardsTable, delegateRecord, MODE_LABEL } from "@/lib/dais/report";
import { Flag, SeatSearch, Spinner, Toggle } from "../ui";
import { useR } from "../ctx";
import { toast } from "../../_lib/store";
import { mapMarksheet, readSheet } from "../../_lib/sheet";

const pct = (ms: number, allot: number | null) => (allot ? `${Math.round((Math.min(ms, allot) / allot) * 100)}%` : "");

// ─── Delegate record ("why you won / why you lost") ───────────────

export function RecordView({ initial }: { initial?: string | null }) {
  const { state } = useR();
  const rows = useMemo(() => scoreboard(state), [state]);
  const [seat, setSeat] = useState<string | null>(initial ?? rows[0]?.seat.id ?? null);
  const rec = useMemo(() => (seat ? delegateRecord(state, seat, rows) : null), [state, seat, rows]);
  return (
    <div className="pt-1">
      <div className="flex flex-wrap items-center gap-2">
        <SeatSearch below className="min-w-[220px] flex-1" placeholder="Find a delegation…" options={state.seats.map((x) => ({ id: x.id, name: x.name, iso: x.iso }))} onPick={setSeat} />
        <select className="d-input !w-auto !py-1.5 text-xs" value={seat ?? ""} onChange={(e) => setSeat(e.target.value)} aria-label="Delegation">
          {rows.map((r, i) => <option key={r.seat.id} value={r.seat.id}>#{i + 1} {r.seat.name}</option>)}
        </select>
      </div>
      {!rec ? <p className="py-10 text-center text-sm text-[var(--d-muted)]">Pick a delegation.</p> : <RecordBody rec={rec} />}
    </div>
  );
}

function RecordBody({ rec }: { rec: NonNullable<ReturnType<typeof delegateRecord>> }) {
  const stats: [string, string][] = [
    ["Rank", `#${rec.rank}`],
    ["Score", String(rec.score)],
    ["Speeches", String(rec.speeches.length)],
    ["Speaking time", fmtSec(Math.round(rec.totalMs / 1000))],
    ["Used of allotted", rec.usePct == null ? "—" : `${rec.usePct}%`],
    ["Spoke in", `${rec.debatesSpoke} of ${rec.debatesTotal} caucuses`],
  ];
  if (rec.marks != null) stats.push(["Marks", String(rec.marks)]);
  if (rec.quality != null) stats.push(["Quality", `${rec.quality}%`]);
  return (
    <div className="mt-4 space-y-5" data-testid="record">
      <div className="flex items-center gap-3">
        <Flag iso={rec.seat.iso} name={rec.seat.name} size={44} />
        <div>
          <div className="text-xl font-extrabold">{rec.seat.name}</div>
          <div className="text-[11px] text-[var(--d-muted)]">{rec.attended ? "Attended" : "Never marked present"}{rec.byDay.length > 0 && " · " + rec.byDay.map((d) => `Day ${d.day}: ${d.speeches} speech${d.speeches === 1 ? "" : "es"}, ${fmtSec(Math.round(d.ms / 1000))}`).join(" · ")}</div>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {stats.map(([l, v]) => (
          <div key={l} className="rounded-xl border border-[var(--d-line)] bg-[var(--d-paper)] px-3 py-2">
            <div className="text-[9px] font-bold uppercase tracking-wider text-[var(--d-muted)]">{l}</div>
            <div className="text-lg font-black tnum">{v}</div>
          </div>
        ))}
      </div>

      <Section title="Caucus by caucus">
        {rec.perDebate.length === 0 ? <Empty>No caucuses yet.</Empty> : (
          <table className="w-full text-xs">
            <tbody>
              {rec.perDebate.map((d, i) => (
                <tr key={i} className="border-t border-[var(--d-line)]">
                  <td className="w-12 py-1.5 text-[10px] text-[var(--d-muted)]">Day {d.day}</td>
                  <td className="py-1.5">{d.title}{d.raisedBy && <span className="ml-1 rounded bg-[var(--d-gold-soft)] px-1 text-[9px] font-bold text-[var(--d-gold-2)]">RAISED</span>}</td>
                  <td className={cn("w-40 text-right font-semibold tnum", !d.spoke && "text-[var(--d-maroon)]")}>{d.spoke ? `${fmtSec(Math.round(d.ms / 1000))}${d.allot ? ` of ${fmtSec(Math.round(d.allot / 1000))} (${pct(d.ms, d.allot)})` : ""}` : "Did not speak"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>

      <Section title="Every speech, with chair remarks">
        {rec.speeches.length === 0 ? <Empty>No speeches recorded.</Empty> : (
          <ul className="space-y-1.5">
            {rec.speeches.map((x) => (
              <li key={x.id} className="rounded-xl border border-[var(--d-line)] bg-[var(--d-paper)] px-3 py-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded bg-[var(--d-ink)] px-1.5 text-[9px] font-bold text-white">{MODE_LABEL[x.mode]}</span>
                  <span className="min-w-0 flex-1 truncate text-[var(--d-muted)]">Day {x.day} · {x.where} · {new Date(x.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
                  <b className="tnum">{fmtSec(Math.round(x.ms / 1000))}{x.allot ? <span className="font-normal text-[var(--d-muted)]"> / {fmtSec(Math.round(x.allot / 1000))}</span> : null}</b>
                </div>
                {x.remarks.map((r, i) => (
                  <div key={i} className="mt-1 text-[11px]"><MessageSquareText size={10} className="mr-1 inline text-[var(--d-gold-2)]" /><b>{r.chair}:</b> {r.text || <i className="text-[var(--d-muted)]">rated only</i>}{r.ratings.length > 0 && <span className="text-[var(--d-muted)]"> · {r.ratings.map((q) => `${q.name} ${q.v}`).join(", ")}</span>}</div>
                ))}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Yields, points & EB remarks">
        {rec.floor.length === 0 ? <Empty>None.</Empty> : (
          <ul className="space-y-1.5" data-testid="record-floor">
            {rec.floor.map((x, i) => (
              <li key={i} className="rounded-lg bg-[var(--d-bg-2)] px-2.5 py-1.5 text-xs">
                <div className="flex gap-2">
                  <span className="flex-1">Day {x.day} · {x.what}</span>
                  {x.pts !== 0 && <b className={x.pts > 0 ? "text-[var(--d-gold-2)]" : "text-[var(--d-maroon)]"}>{x.pts > 0 ? "+" : ""}{x.pts}</b>}
                </div>
                {x.remarks.filter((r) => r.text).map((r, j) => <div key={j} className="mt-0.5 border-l-2 border-[var(--d-gold)] pl-2 italic text-[var(--d-muted)]">“{r.text}” · {r.by}</div>)}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <div className="grid gap-5 sm:grid-cols-2">
        <Section title="Motions raised">
          {rec.motionsRaised.length === 0 ? <Empty>None.</Empty> : rec.motionsRaised.map((m, i) => <Line key={i} left={`Day ${m.day} · ${m.title}${m.detail ? ` · ${m.detail}` : ""}`} right={m.outcome} />)}
        </Section>
        <Section title="Documents">
          {rec.docs.length === 0 ? <Empty>None.</Empty> : rec.docs.map((d, i) => <Line key={i} left={`${d.code} · ${d.title} (${d.role})`} right={d.status} />)}
        </Section>
        <Section title="Amendments raised">
          {rec.amends.length === 0 ? <Empty>None.</Empty> : rec.amends.map((a, i) => <Line key={i} left={`${a.code} to ${a.doc} · clause ${a.clause} · ${a.op}`} right={a.status} />)}
        </Section>
        <Section title="Votes cast">
          {rec.votes.length === 0 ? <Empty>No recorded votes.</Empty> : rec.votes.map((v, i) => <Line key={i} left={`Day ${v.day} · ${v.title}`} right={v.ballot ? BALLOT_LABEL[v.ballot] : "—"} />)}
        </Section>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-[var(--d-muted)]">{title}</div>
      {children}
    </div>
  );
}
const Empty = ({ children }: { children: React.ReactNode }) => <p className="text-xs text-[var(--d-muted)]">{children}</p>;
const Line = ({ left, right }: { left: string; right: string }) => (
  <div className="flex items-center gap-2 border-t border-[var(--d-line)] py-1 text-xs"><span className="min-w-0 flex-1">{left}</span><b className="shrink-0 text-[10px] uppercase">{right}</b></div>
);

// ─── Awards: marks, top five, winners, approval ───────────────────

const STATUS_TEXT: Record<string, [string, string]> = {
  draft: ["Draft — not sent", "bg-[var(--d-bg-2)] text-[var(--d-muted)]"],
  submitted: ["Sent to the Secretariat General for approval", "bg-[var(--d-gold-soft)] text-[var(--d-gold-2)]"],
  approved: ["Approved by the Secretariat General", "bg-[var(--d-gold)] text-white"],
  returned: ["Returned by the Secretariat General", "bg-[var(--d-maroon-soft)] text-[var(--d-maroon)]"],
};

export function AwardsView() {
  const { state, dispatch } = useR();
  const aw = state.awards;
  const rows = useMemo(() => awardsTable(state), [state]);
  const sent = aw.status === "submitted" || aw.status === "approved";
  const [importing, setImporting] = useState(false);
  const [newCol, setNewCol] = useState("");
  const [showAll, setShowAll] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const anyMarks = rows.some((r) => r.marks != null);

  async function onFile(f: File | undefined) {
    if (!f) return;
    setImporting(true);
    try {
      const grid = await readSheet(f);
      const res = mapMarksheet(grid, state.seats, (name) => {
        const c = findCountry(name);
        return state.seats.find((x) => x.name.toLowerCase() === name.toLowerCase() || (c && (x.iso === c.iso || x.name === c.name)))?.id ?? null;
      });
      if (!res.rows.length) throw new Error("None of the names in the sheet match a delegation in this committee.");
      const replace = Object.keys(aw.marks).length > 0 ? confirm("Replace the marks already entered? (Cancel keeps them and adds the sheet's columns.)") : true;
      if (dispatch({ type: "awards.import", cols: res.cols, rows: res.rows.map((r) => ({ seat: r.seat, values: r.values })), replace })) {
        toast(`Imported ${res.rows.length} delegations · ${res.cols.length} column${res.cols.length === 1 ? "" : "s"}${res.unmatched.length ? ` · not matched: ${res.unmatched.slice(0, 5).join(", ")}${res.unmatched.length > 5 ? "…" : ""}` : ""}`);
      }
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setImporting(false);
      if (file.current) file.current.value = "";
    }
  }

  const visible = showAll ? rows : rows.slice(0, Math.max(10, rows.findIndex((r) => r.marks == null && anyMarks) + 1));
  return (
    <div className="space-y-5 pt-1" data-testid="awards">
      <div className={cn("flex flex-wrap items-center gap-2 rounded-xl px-3 py-2 text-xs font-bold", STATUS_TEXT[aw.status][1])} data-testid="awards-status">
        <Award size={14} /> {STATUS_TEXT[aw.status][0]}
        {aw.reviewedBy && aw.status !== "submitted" && <span className="font-normal">· {aw.reviewedBy}</span>}
        {aw.note && <span className="w-full font-normal italic">“{aw.note}”</span>}
      </div>

      {/* Top five */}
      <div>
        <div className="mb-2 text-[10px] font-bold uppercase tracking-wider text-[var(--d-muted)]">Top 5 {anyMarks ? "by total marks" : "by live score (no marks entered yet)"}</div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-5" data-testid="top5">
          {rows.slice(0, 5).map((r, i) => (
            <div key={r.seat.id} className={cn("flex items-center gap-2 rounded-xl border p-2 sm:flex-col sm:text-center", i === 0 ? "border-[var(--d-gold)] bg-[var(--d-gold-soft)]" : "border-[var(--d-line)] bg-[var(--d-paper)]")}>
              <span className="text-[10px] font-black text-[var(--d-gold-2)]">#{r.rank}</span>
              <Flag iso={r.seat.iso} name={r.seat.name} size={30} />
              <span className="min-w-0 flex-1 truncate text-xs font-bold sm:w-full">{r.seat.name}</span>
              <span className="text-sm font-black tnum">{anyMarks ? r.total : r.score}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Marks sheet */}
      <div>
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--d-muted)]">Marksheet</span>
          {aw.locked && <span className="inline-flex items-center gap-1 rounded-full bg-[var(--d-ink)] px-2 py-0.5 text-[9px] font-bold uppercase text-white"><Lock size={9} /> Final</span>}
          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            {!aw.locked && (
              <>
                <button onClick={() => file.current?.click()} disabled={importing} className="d-btn d-btn-gold d-btn-sm" data-testid="marks-import">{importing ? <Spinner className="h-3 w-3" /> : <FileSpreadsheet size={12} />} Import Excel / CSV</button>
                <input ref={file} type="file" hidden accept=".xlsx,.csv,.tsv,.txt,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" onChange={(e) => void onFile(e.target.files?.[0])} data-testid="marks-file" />
                <input className="d-input !w-28 !py-1 text-xs" value={newCol} onChange={(e) => setNewCol(e.target.value)} placeholder="New column" aria-label="New column name" onKeyDown={(e) => { if (e.key === "Enter" && newCol.trim() && dispatch({ type: "awards.cols", cols: [...aw.cols, newCol.trim()] })) setNewCol(""); }} />
                <button className="d-btn d-btn-ghost d-btn-sm" disabled={!newCol.trim()} onClick={() => { if (dispatch({ type: "awards.cols", cols: [...aw.cols, newCol.trim()] })) setNewCol(""); }}><Plus size={11} /></button>
              </>
            )}
            {!sent && (
              <button onClick={() => dispatch({ type: "awards.lock", on: !aw.locked })} className="d-btn d-btn-ghost d-btn-sm" data-testid="marks-lock">{aw.locked ? <><Unlock size={11} /> Unlock</> : <><Lock size={11} /> Finalise marks</>}</button>
            )}
          </div>
        </div>
        <div className="mb-2 flex items-center gap-2 text-[11px] text-[var(--d-muted)]">
          <Toggle on={aw.useScore} onChange={(on) => dispatch({ type: "awards.useScore", on })} disabled={aw.locked} label="Add live score to total" /> Add the live scoreboard score to the total
        </div>
        <div className="d-scroll overflow-x-auto rounded-xl border border-[var(--d-line)]">
          <table className="w-full min-w-[520px] text-xs" data-testid="marks-table">
            <thead className="bg-[var(--d-bg-2)] text-[9px] uppercase tracking-wider text-[var(--d-muted)]">
              <tr>
                <th className="w-8 py-2 pl-2 text-left">#</th>
                <th className="text-left">Delegation</th>
                {aw.cols.map((c) => (
                  <th key={c} className="w-20 text-right">
                    <span className="inline-flex items-center gap-0.5">{c}{!aw.locked && aw.cols.length > 1 && <button aria-label={`Remove column ${c}`} title="Remove column" onClick={() => confirm(`Remove the "${c}" column and its marks?`) && dispatch({ type: "awards.cols", cols: aw.cols.filter((x) => x !== c) })} className="text-[var(--d-line-2)] hover:text-[var(--d-maroon)]"><Trash2 size={9} /></button>}</span>
                  </th>
                ))}
                {aw.useScore && <th className="w-16 text-right">Score</th>}
                <th className="w-16 pr-2 text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((r) => (
                <tr key={r.seat.id} className="border-t border-[var(--d-line)]">
                  <td className="py-1 pl-2 font-bold text-[var(--d-muted)]">{r.rank}</td>
                  <td><span className="flex items-center gap-1.5 font-semibold"><Flag iso={r.seat.iso} name={r.seat.name} size={16} />{r.seat.name}</span></td>
                  {aw.cols.map((c) => (
                    <td key={c} className="text-right">
                      <MarkCell value={r.cells[c]} disabled={aw.locked} label={`${r.seat.name} ${c}`} onSave={(v) => dispatch({ type: "awards.mark", seat: r.seat.id, col: c, v })} />
                    </td>
                  ))}
                  {aw.useScore && <td className="text-right tnum text-[var(--d-muted)]">{r.score}</td>}
                  <td className="pr-2 text-right font-black tnum">{r.marks == null && !aw.useScore ? "—" : r.total}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {rows.length > visible.length && <button onClick={() => setShowAll(true)} className="mt-1 text-[11px] font-bold text-[var(--d-maroon)]">Show all {rows.length} delegations <ChevronDown size={11} className="inline" /></button>}
        <p className="mt-1 text-[10px] text-[var(--d-muted)]">Enter marks after each day (Day 1, Day 2…) and finalise them on the last day. The sheet’s first text column should hold the country names.</p>
      </div>

      <Winners sent={sent} />
    </div>
  );
}

function MarkCell({ value, onSave, disabled, label }: { value: number | null; onSave: (v: number | null) => boolean; disabled: boolean; label: string }) {
  const [v, setV] = useState<string | null>(null);
  const shown = v ?? (value == null ? "" : String(value));
  return (
    <input
      aria-label={label}
      inputMode="decimal"
      disabled={disabled}
      value={shown}
      onChange={(e) => setV(e.target.value.replace(/[^\d.\-]/g, ""))}
      onBlur={() => {
        if (v === null) return;
        const n = v.trim() === "" ? null : Number(v);
        if (n !== value && (n === null || Number.isFinite(n))) onSave(n);
        setV(null);
      }}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
      className="w-16 rounded-md border border-transparent bg-transparent px-1 py-0.5 text-right tnum hover:border-[var(--d-line)] focus:border-[var(--d-gold)] focus:bg-white focus:outline-none disabled:hover:border-transparent"
    />
  );
}

function Winners({ sent }: { sent: boolean }) {
  const { state, dispatch, code } = useR();
  const aw = state.awards;
  const rows = useMemo(() => awardsTable(state), [state]);
  const rankOf = new Map(rows.map((r) => [r.seat.id, r.rank]));
  const [award, setAward] = useState(AWARD_NAMES[0]);
  const [custom, setCustom] = useState("");
  const [seat, setSeat] = useState<string | null>(null);
  const [remark, setRemark] = useState("");
  const pickedName = seat ? seatName(state, seat) : "";
  function add() {
    const name = award === "__custom" ? custom.trim() : award;
    if (!seat || !name) return;
    if (dispatch({ type: "awards.nominate", nom: { id: uid("n"), award: name, seat, remark } })) {
      setSeat(null);
      setRemark("");
    }
  }
  return (
    <div>
      <div className="mb-2 text-[10px] font-bold uppercase tracking-wider text-[var(--d-muted)]">Winners (the chairs’ decision — can differ from the marks)</div>
      {aw.noms.length === 0 ? <p className="text-xs text-[var(--d-muted)]">No winners named yet.</p> : (
        <ul className="space-y-1.5" data-testid="winners">
          {aw.noms.map((n) => {
            const s = state.seats.find((x) => x.id === n.seat);
            const rk = rankOf.get(n.seat);
            return (
              <li key={n.id} className="flex items-start gap-2 rounded-xl border border-[var(--d-line)] bg-[var(--d-paper)] p-2.5 text-xs">
                <Award size={15} className="mt-0.5 shrink-0 text-[var(--d-gold-2)]" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5"><b>{n.award}</b> · <Flag iso={s?.iso} name={s?.name ?? ""} size={15} /> <b>{s?.name}</b>{rk && <span className="text-[10px] text-[var(--d-muted)]">(#{rk} on marks)</span>}</div>
                  {n.remark && <div className="mt-0.5 italic text-[var(--d-muted)]">{n.remark}</div>}
                </div>
                {!sent && <button aria-label="Remove winner" onClick={() => dispatch({ type: "awards.unnominate", id: n.id })} className="text-[var(--d-line-2)] hover:text-[var(--d-maroon)]"><Trash2 size={13} /></button>}
              </li>
            );
          })}
        </ul>
      )}
      {!sent && (
        <div className="mt-3 rounded-xl border border-dashed border-[var(--d-line-2)] p-3">
          <div className="flex flex-wrap gap-2">
            <select className="d-input !w-auto !py-1.5 text-xs" value={award} onChange={(e) => setAward(e.target.value)} aria-label="Award">
              {AWARD_NAMES.map((a) => <option key={a}>{a}</option>)}
              <option value="__custom">Other…</option>
            </select>
            {award === "__custom" && <input className="d-input !w-40 !py-1.5 text-xs" value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="Award name" aria-label="Custom award" />}
            {seat ? (
              <span className="d-chip">{pickedName}<button aria-label="Change winner" onClick={() => setSeat(null)}>×</button></span>
            ) : (
              <SeatSearch below className="min-w-[180px] flex-1" placeholder="Winner's delegation…" options={state.seats.map((x) => ({ id: x.id, name: x.name, iso: x.iso, hint: rankOf.get(x.id) ? `#${rankOf.get(x.id)}` : undefined }))} onPick={setSeat} />
            )}
          </div>
          <textarea className="d-input mt-2 min-h-[52px] text-xs" value={remark} onChange={(e) => setRemark(e.target.value)} maxLength={1000} placeholder="Remark for the Secretariat General — why this delegate (letters and numbers both fine)" aria-label="Winner remark" />
          <div className="mt-2 flex justify-end gap-2">
            <button onClick={add} disabled={!seat || (award === "__custom" && !custom.trim())} className="d-btn d-btn-ink d-btn-sm" data-testid="winner-add"><Plus size={11} /> Add winner</button>
          </div>
        </div>
      )}
      <div className="mt-3 flex justify-end gap-2">
        {!sent ? (
          <button onClick={() => confirm("Send the winners and final marks to the Secretariat General for approval? Marks are locked once sent.") && dispatch({ type: "awards.submit" })} disabled={!aw.noms.length} className="d-btn d-btn-maroon" data-testid="awards-submit"><Send size={13} /> Send to Secretariat General for approval</button>
        ) : aw.status === "approved" ? (
          <span className="inline-flex flex-wrap items-center gap-2 text-xs font-bold text-[var(--d-gold-2)]"><CheckCircle2 size={14} /> Approved
            <a href={`/chamber/r/${code}/certificates`} target="_blank" rel="noreferrer" className="d-btn d-btn-gold d-btn-sm" data-testid="open-certs">Certificates</a>
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 text-xs text-[var(--d-muted)]"><Undo2 size={12} /> Waiting for the Secretariat General. They can return it to you for changes.</span>
        )}
      </div>
    </div>
  );
}
