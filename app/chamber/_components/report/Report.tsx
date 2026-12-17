"use client";

import { useMemo, useState } from "react";
import { Award, Printer } from "lucide-react";
import { BALLOT_LABEL, fmtSec, seatName } from "@/lib/dais/derive";
import { committeeReport, MODE_LABEL, OP_LABEL, UNIT_LABEL, type DelegateRecord } from "@/lib/dais/report";
import type { RoomState } from "@/lib/dais/types";
import { CommitteeIcon, Flag } from "../ui";

const t = (ms: number) => fmtSec(Math.round(ms / 1000));
const dt = (at: number | null) => (at ? new Date(at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "—");
const tm = (at: number) => new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const sharePct = (ms: number, allot?: number | null) => (allot ? ` (${Math.round((Math.min(ms, allot) / allot) * 100)}%)` : "");

/** The A-to-Z committee report: one page to print or save as PDF. */
export function Report({ state, code, children }: { state: RoomState; code: string; children?: React.ReactNode }) {
  const r = useMemo(() => committeeReport(state), [state]);
  const [detail, setDetail] = useState(true);
  const [generated] = useState(() => Date.now());
  const s = state;
  const name = (id: string | null | undefined) => (id ? seatName(s, id) : "Chair");
  const flag = (id: string | null | undefined, size = 14) => {
    const seat = id ? s.seats.find((x) => x.id === id) : null;
    return seat ? <Flag iso={seat.iso} name={seat.name} size={size} className="inline-block align-[-3px]" /> : null;
  };
  const remarksOf = (sp: string) =>
    Object.entries(s.notes[sp] ?? {})
      .filter(([, n]) => n.text.trim())
      .map(([c, n]) => `${s.chairs.find((x) => x.id === c)?.name ?? "Chair"}: ${n.text.trim()}`);

  return (
    <div className="d-report mx-auto max-w-[980px] bg-white px-5 py-8 text-[13px] text-[var(--d-ink)] print:max-w-none print:px-0 print:py-0" data-testid="report">
      <style>{`
        @media print {
          @page { margin: 14mm 12mm; }
          body, .d-stage { background: #fff !important; }
          .no-print { display: none !important; }
          .d-report section { break-inside: auto; }
          .d-report .keep { break-inside: avoid; }
          .d-report .page { break-before: page; }
        }
        .d-report h2 { font-size: 17px; font-weight: 800; margin: 26px 0 8px; padding-bottom: 4px; border-bottom: 2px solid var(--d-maroon); }
        .d-report h3 { font-size: 14px; font-weight: 800; margin: 16px 0 6px; }
        .d-report table { width: 100%; border-collapse: collapse; }
        .d-report th { text-align: left; font-size: 10px; text-transform: uppercase; letter-spacing: .05em; color: var(--d-muted); padding: 4px 6px; border-bottom: 1px solid var(--d-line); }
        .d-report td { padding: 4px 6px; border-bottom: 1px solid var(--d-line); vertical-align: top; }
        .d-report .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
        .d-report .muted { color: var(--d-muted); }
        .d-report .pill { display: inline-block; border-radius: 999px; padding: 0 7px; font-size: 10px; font-weight: 700; text-transform: uppercase; background: var(--d-bg-2); }
        .d-report .ok { background: var(--d-gold); color: #fff; }
        .d-report .bad { background: var(--d-maroon-soft); color: var(--d-maroon); }
      `}</style>

      <div className="no-print mb-6 flex flex-wrap items-center gap-2 rounded-xl bg-[var(--d-bg-2)] p-3">
        <button onClick={() => window.print()} className="d-btn d-btn-maroon d-btn-sm" data-testid="print"><Printer size={13} /> Print / Save as PDF</button>
        <label className="ml-2 flex items-center gap-1.5 text-xs font-semibold"><input type="checkbox" checked={detail} onChange={(e) => setDetail(e.target.checked)} /> Include every delegate’s detailed record</label>
        {children}
      </div>

      {/* Header */}
      <header className="flex items-center gap-4 border-b-4 border-[var(--d-maroon)] pb-4">
        <CommitteeIcon icon={s.committee.icon} size={56} />
        <div className="min-w-0 flex-1">
          <div className="text-[11px] font-bold uppercase tracking-[0.2em] text-[var(--d-gold-2)]">SMJMUN · Committee report</div>
          <h1 className="text-2xl font-black leading-tight">{s.committee.full || s.committee.short} {s.committee.full && s.committee.short ? <span className="text-[var(--d-muted)]">({s.committee.short})</span> : null}</h1>
          <div className="mt-0.5 font-semibold">Agenda: {s.committee.topic || "—"}</div>
          <div className="muted mt-0.5 text-xs">Chairs: {r.chairs.join(", ") || "—"}{r.ebChanges.length > 0 && ` (replaced: ${r.ebChanges.map((c) => `${c.from} → ${c.to}, Day ${c.day}`).join("; ")})`} · Session {code} · {r.phase === "ended" ? "Ended" : "In progress"} · {dt(r.startedAt)}{r.endedAt ? ` → ${dt(r.endedAt)}` : ""}</div>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <span className="hidden h-[60px] w-[60px] shrink-0 overflow-hidden rounded-full sm:block print:block"><img src="/smjmunlogo-6.jpeg" alt="SMJMUN" width={60} height={60} className="h-full w-full scale-[1.85] object-cover" /></span>
      </header>
      <div className="muted mt-1 text-right text-[10px]">Generated {dt(generated)}</div>

      {/* Totals */}
      <section className="keep mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          ["Delegations", `${r.totals.attended} of ${r.totals.seats} attended`],
          ["Speeches", `${r.totals.speeches} · ${t(r.totals.ms)}`],
          ["Motions", `${r.totals.motionsPassed} passed of ${r.totals.motions}`],
          ["Draft resolutions", `${r.totals.drsPassed} passed of ${r.totals.drs}`],
          ["Amendments", `${r.totals.amendsPassed} passed of ${r.totals.amends}`],
          ["Votes", String(r.totals.votes)],
          ["Days", r.days.map((d) => `Day ${d.day}`).join(", ")],
          ["Never spoke", r.silent.length ? String(r.silent.length) : "Everyone spoke"],
        ].map(([l, v]) => (
          <div key={l} className="rounded-lg border border-[var(--d-line)] px-3 py-2">
            <div className="text-[9px] font-bold uppercase tracking-wider text-[var(--d-muted)]">{l}</div>
            <div className="font-black">{v}</div>
          </div>
        ))}
      </section>

      {/* Awards */}
      <section className="keep">
        <h2><Award size={16} className="mr-1 inline" />Awards</h2>
        <div className="mb-2 text-xs">Status: <span className={`pill ${r.awards.status === "approved" ? "ok" : r.awards.status === "returned" ? "bad" : ""}`}>{r.awards.status}</span>{r.awards.note && <span className="muted"> · Organizer’s note: “{r.awards.note}”</span>}</div>
        {r.awards.noms.length > 0 ? (
          <table>
            <thead><tr><th>Award</th><th>Delegation</th><th>Chairs’ remark</th><th className="num">Marks rank</th></tr></thead>
            <tbody>
              {r.awards.noms.map((n) => (
                <tr key={n.id}><td className="font-bold">{n.award}</td><td>{flag(n.seat)} {n.name}</td><td>{n.remark || "—"}</td><td className="num">#{r.awards.table.find((x) => x.seat.id === n.seat)?.rank ?? "—"}</td></tr>
              ))}
            </tbody>
          </table>
        ) : <p className="muted text-xs">The chairs have not named winners yet.</p>}
        <h3>Top 5 {r.awards.table.some((x) => x.marks != null) ? "by marks" : "by live score"}</h3>
        <table>
          <thead><tr><th>#</th><th>Delegation</th>{r.awards.cols.map((c) => <th key={c} className="num">{c}</th>)}<th className="num">Total</th><th className="num">Score</th></tr></thead>
          <tbody>
            {r.awards.table.slice(0, 5).map((x) => (
              <tr key={x.seat.id}><td>{x.rank}</td><td>{flag(x.seat.id)} {x.seat.name}</td>{r.awards.cols.map((c) => <td key={c} className="num">{x.cells[c] ?? "—"}</td>)}<td className="num font-bold">{x.marks == null ? "—" : x.total}</td><td className="num">{x.score}</td></tr>
            ))}
          </tbody>
        </table>
      </section>

      {/* Day by day */}
      {r.days.map((d) => (
        <section key={d.day}>
          <h2>Day {d.day} <span className="text-xs font-semibold text-[var(--d-muted)]">{d.from ? `${dt(d.from)} – ${d.to ? tm(d.to) : "…"}` : ""} · {d.speeches} speeches · {t(d.ms)} · {d.present} delegations spoke</span></h2>
          <h3>Motions</h3>
          {d.motions.length === 0 ? <p className="muted text-xs">No motions.</p> : (
            <table>
              <thead><tr><th>Time</th><th>Motion</th><th>Raised by</th><th>Total / per speaker</th><th>Outcome</th></tr></thead>
              <tbody>
                {d.motions.map((m) => (
                  <tr key={m.id} className="keep"><td className="muted">{tm(m.at)}</td><td><b>{m.title}</b>{m.topic ? ` · ${m.topic}` : ""}</td><td>{flag(m.by)} {m.by ? name(m.by) : "—"}</td><td className="num">{m.total ? fmtSec(m.total) : "—"}{m.per ? ` / ${fmtSec(m.per)}` : ""}{m.type === "mod" && m.total && m.per ? ` · ${Math.ceil(m.total / m.per)} speakers` : ""}</td><td><span className={`pill ${m.outcome === "passed" ? "ok" : m.outcome === "failed" ? "bad" : ""}`}>{m.outcome}</span></td></tr>
                ))}
              </tbody>
            </table>
          )}
          {d.debates.map((g) => (
            <div key={g.seg.id} className="keep">
              <h3>{g.seg.title} <span className="text-xs font-normal text-[var(--d-muted)]">{tm(g.seg.at)}{g.seg.end ? `–${tm(g.seg.end)}` : ""}{g.seg.by ? ` · raised by ${name(g.seg.by)}` : ""} · {g.speeches.length} speakers</span></h3>
              {g.speeches.length === 0 ? <p className="muted text-xs">No one spoke.</p> : (
                <table>
                  <thead><tr><th>#</th><th>Speaker</th><th className="num">Spoke / allotted</th><th>Chair remarks</th></tr></thead>
                  <tbody>
                    {g.speeches.map((x, i) => (
                      <tr key={x.id}><td>{i + 1}</td><td>{flag(x.seat)} {name(x.seat)}</td><td className="num">{t(x.ms)}{x.allot ? ` / ${t(x.allot)}${sharePct(x.ms, x.allot)}` : ""}</td><td>{remarksOf(x.id).join(" · ") || <span className="muted">—</span>}</td></tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          ))}
          {d.amends.length > 0 && (
            <>
              <h3>Amendments raised</h3>
              <AmendTable state={s} list={d.amends} flag={flag} name={name} />
            </>
          )}
          {d.votes.length > 0 && (
            <>
              <h3>Votes</h3>
              <table>
                <thead><tr><th>Time</th><th>On</th><th className="num">For</th><th className="num">Against</th><th className="num">Abstain</th><th>Result</th></tr></thead>
                <tbody>{d.votes.map((v) => <tr key={v.id}><td className="muted">{tm(v.at)}</td><td>{v.title}</td><td className="num">{v.yes ?? "—"}</td><td className="num">{v.no ?? "—"}</td><td className="num">{v.abs ?? "—"}</td><td><span className={`pill ${v.outcome === "passed" ? "ok" : "bad"}`}>{v.outcome}</span></td></tr>)}</tbody>
              </table>
            </>
          )}
        </section>
      ))}

      {/* Documents */}
      <section>
        <h2>Documents</h2>
        {r.docs.length === 0 ? <p className="muted text-xs">No documents submitted.</p> : r.docs.map((d) => (
          <div key={d.id} className="keep mb-3">
            <h3>{d.code} · {d.title} <span className={`pill ${d.status === "passed" ? "ok" : d.status === "failed" || d.status === "vetoed" ? "bad" : ""}`}>{d.status}</span></h3>
            {d.kind === "js" && <div className="text-xs">{[s.event || "SMJMUN", s.committee.full || s.committee.short].join(" · ")}{d.subject ? ` · Subject: ${d.subject}` : ""}</div>}
            <div className="text-xs">Authors: {(d.authors ?? []).map((x) => name(x)).join(", ") || "—"}{d.by ? ` · raised by ${name(d.by)}` : ""}</div>
            <div className="text-xs">{s.settings.docs.sponsorsLabel}: {d.sponsors.map((x) => name(x)).join(", ") || "—"}</div>
            {d.status === "rejected" && <div className="text-xs">Rejected by the Executive Board: {d.reason}</div>}
            <div className="text-xs">Original: {d.file?.name ?? (d.link ? "Google Doc link" : "—")} · Submitted {dt(d.at)}</div>
            {d.kind === "dr" && <div className="text-xs">Final draft after amendments: {d.final ? `${d.final.file?.name ?? "link"} · ${dt(d.final.at)}` : <span className="muted">not uploaded</span>}</div>}
            {d.amends.length > 0 && <AmendTable state={s} list={d.amends} flag={flag} name={name} />}
          </div>
        ))}
      </section>

      {/* Appeals, impeachment, censure */}
      {(r.appeals.length > 0 || r.impeach.length > 0 || r.censures.length > 0 || r.ebChanges.length > 0) && (
        <section>
          <h2>Appeals, impeachment and censure</h2>
          {r.ebChanges.length > 0 && (
            <p className="text-xs"><b>Executive Board changes:</b> {r.ebChanges.map((c) => `Day ${c.day}, ${tm(c.at)}: ${c.from} replaced by ${c.to}`).join("; ")}</p>
          )}
          {r.appeals.length > 0 && (
            <table>
              <thead><tr><th>Day</th><th>Delegation</th><th>Kind</th><th>What was said</th><th>Action taken by the EB</th></tr></thead>
              <tbody>
                {r.appeals.map((a) => (
                  <tr key={a.id}><td>{a.day}, {tm(a.at)}</td><td>{flag(a.seat)} {a.name}</td><td>{a.kind === "plea" ? "Plea to follow up" : "Appeal"}</td><td>{a.text}</td><td>{a.response ? `${a.response}${a.respondedByName ? ` (${a.respondedByName})` : ""}` : <span className="muted">not answered</span>}</td></tr>
                ))}
              </tbody>
            </table>
          )}
          {r.impeach.map((im) => (
            <p key={im.id} className="mt-2 text-xs">
              <b>Impeachment of {im.chairName}</b> (Day {im.day}{im.by ? `, raised by ${name(im.by)}` : ""}): {im.reason}.{" "}
              {im.vote ? `Committee vote ${im.vote.yes}–${im.vote.no}–${im.vote.abs} (needed ${im.vote.needed}). ` : ""}
              Status: {im.status}{im.decision ? ` · ${im.decision.by}${im.decision.newName ? `, new member ${im.decision.newName}` : ""}${im.decision.note ? `: ${im.decision.note}` : ""}` : ""}
            </p>
          ))}
          {r.censures.map((c) => (
            <p key={c.id} className="mt-2 text-xs">
              <b>Censure of {c.name}</b> (Day {c.day}, {c.how === "motion" ? `motion by ${c.by ? name(c.by) : "a delegate"}` : "by the Executive Board"}): {c.reason}.{" "}
              {c.vote ? `Vote ${c.vote.yes}–${c.vote.no}–${c.vote.abs} (needed ${c.vote.needed}). ` : ""}Status: {c.status}{c.status === "active" ? (c.until == null ? ", until lifted" : `, until the end of Day ${c.until}`) : ""}
            </p>
          ))}
        </section>
      )}

      {/* Delegates */}
      <section className="page">
        <h2>Delegations — ranking and participation</h2>
        <table>
          <thead><tr><th>#</th><th>Delegation</th><th className="num">Speeches</th><th className="num">Time</th><th className="num">Used</th><th className="num">Caucuses</th><th className="num">Motions</th><th className="num">Amend.</th><th className="num">Docs</th><th className="num">Marks</th><th className="num">Score</th></tr></thead>
          <tbody>
            {r.delegates.map((x) => (
              <tr key={x.seat.id}>
                <td>{x.rank}</td><td>{flag(x.seat.id)} {x.seat.name}{!x.attended && <span className="muted"> (absent)</span>}</td>
                <td className="num">{x.speeches.length}</td><td className="num">{t(x.totalMs)}</td><td className="num">{x.usePct == null ? "—" : `${x.usePct}%`}</td>
                <td className="num">{x.debatesSpoke}/{x.debatesTotal}</td><td className="num">{x.motionsRaised.length}</td><td className="num">{x.amends.filter((a) => a.status === "passed").length}/{x.amends.length}</td>
                <td className="num">{x.docs.length}</td><td className="num">{x.marks ?? "—"}</td><td className="num font-bold">{x.score}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {r.silent.length > 0 && <p className="mt-2 text-xs"><b>Attended but never spoke:</b> {r.silent.join(", ")}</p>}
      </section>

      {detail && (
        <section>
          <h2>Delegate records</h2>
          {r.delegates.filter((x) => x.attended || x.speeches.length).map((x) => <DelegateBlock key={x.seat.id} x={x} />)}
        </section>
      )}
      <footer className="muted mt-10 border-t border-[var(--d-line)] pt-2 text-center text-[10px]">SMJMUN Chamber · {s.committee.short} · {code}</footer>
    </div>
  );
}

function AmendTable({ state, list, flag, name }: { state: RoomState; list: RoomState["amends"]; flag: (id: string | null) => React.ReactNode; name: (id: string | null) => string }) {
  const docCode = new Map(state.docs.map((d) => [d.id, d.code]));
  return (
    <table>
      <thead><tr><th>Code</th><th>Raised by</th><th>Clause</th><th>Change</th><th>Authors</th><th className="num">Vote</th><th>Result</th><th>Remark</th></tr></thead>
      <tbody>
        {list.map((a) => (
          <tr key={a.id} className="keep">
            <td className="font-bold">{a.code}<div className="muted text-[10px]">{docCode.get(a.doc)}</div></td>
            <td>{flag(a.by)} {a.by ? name(a.by) : "Chair"}</td>
            <td>{a.clause}</td>
            <td>{OP_LABEL[a.op]} {UNIT_LABEL[a.unit]}{a.from && <div className="text-[11px] text-[var(--d-maroon)] line-through">{a.from}</div>}{a.to && <div className="text-[11px] text-[#2f5a1f]">{a.to}</div>}</td>
            <td>{a.kind === "friendly" ? "Accepted (friendly)" : a.kind === "normal" ? "Refused (vote)" : "—"}{a.answeredBy && <div className="muted text-[10px]">answered by {name(a.answeredBy)}</div>}</td>
            <td className="num">{a.result ? `${a.result.yes}–${a.result.no}${a.result.abs ? `–${a.result.abs}` : ""}` : "—"}</td>
            <td><span className={`pill ${a.status === "passed" ? "ok" : a.status === "failed" ? "bad" : ""}`}>{a.status}</span></td>
            <td>{a.remark || <span className="muted">—</span>}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function DelegateBlock({ x }: { x: DelegateRecord }) {
  return (
    <div className="keep mb-4 rounded-lg border border-[var(--d-line)] p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Flag iso={x.seat.iso} name={x.seat.name} size={22} />
        <b className="text-sm">{x.seat.name}</b>
        <span className="muted text-xs">#{x.rank} · score {x.score}{x.marks != null ? ` · marks ${x.marks}` : ""} · {x.speeches.length} speeches · {t(x.totalMs)}{x.usePct != null ? ` · used ${x.usePct}% of allotted time` : ""} · spoke in {x.debatesSpoke} of {x.debatesTotal} caucuses</span>
      </div>
      {x.byDay.length > 0 && <div className="muted mt-1 text-[11px]">{x.byDay.map((d) => `Day ${d.day}: ${d.speeches} speeches, ${t(d.ms)}`).join(" · ")}</div>}
      {x.speeches.length > 0 && (
        <table className="mt-1">
          <tbody>
            {x.speeches.map((sp) => (
              <tr key={sp.id}>
                <td className="w-14 text-[11px] text-[var(--d-muted)]">Day {sp.day}</td>
                <td className="w-32 text-[11px]">{MODE_LABEL[sp.mode]}</td>
                <td className="text-[11px]">{sp.where}{sp.remarks.map((rm, i) => <div key={i}><b>{rm.chair}:</b> {rm.text || <i>rated</i>}{rm.ratings.length ? ` (${rm.ratings.map((q) => `${q.name} ${q.v}`).join(", ")})` : ""}</div>)}</td>
                <td className="num text-[11px]">{t(sp.ms)}{sp.allot ? ` / ${t(sp.allot)}` : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {(x.motionsRaised.length > 0 || x.amends.length > 0 || x.votes.some((v) => v.ballot) || x.floor.length > 0) && (
        <div className="mt-1 text-[11px]">
          {x.floor.length > 0 && (
            <div>
              <b>Yields, points &amp; EB remarks:</b>{" "}
              {x.floor.map((f) => `Day ${f.day}: ${f.what}${f.pts ? ` (${f.pts > 0 ? "+" : ""}${f.pts})` : ""}${f.remarks.filter((r) => r.text).map((r) => ` “${r.text}”`).join("")}`).join("; ")}
            </div>
          )}
          {x.motionsRaised.length > 0 && <div><b>Motions raised:</b> {x.motionsRaised.map((m) => `${m.title} (${m.outcome})`).join("; ")}</div>}
          {x.amends.length > 0 && <div><b>Amendments:</b> {x.amends.map((a) => `${a.code} ${a.doc} §${a.clause} (${a.status})`).join("; ")}</div>}
          {x.votes.some((v) => v.ballot) && <div><b>Votes:</b> {x.votes.filter((v) => v.ballot).map((v) => `${v.title}: ${BALLOT_LABEL[v.ballot!]}`).join("; ")}</div>}
        </div>
      )}
    </div>
  );
}
