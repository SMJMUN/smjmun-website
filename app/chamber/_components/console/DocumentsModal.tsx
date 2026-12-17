"use client";

import { useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, ExternalLink, FilePen, FileText, Paperclip, Trash2, Vote, X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Doc, DocKind } from "@/lib/dais/types";
import { seatName } from "@/lib/dais/derive";
import { uid } from "@/lib/dais/engine";
import { Flag, Modal, SeatSearch, Spinner } from "../ui";
import { useIsModerator, useR } from "../ctx";
import { daisFetch, toast } from "../../_lib/store";
import { AmendmentsView } from "./Amendments";

export async function uploadFile(code: string, token: string, file: File) {
  const fd = new FormData();
  fd.append("file", file);
  return daisFetch<{ id: string; name: string; size: number; mime: string }>(`/api/dais/r/${code}/files`, { method: "POST", token, body: fd });
}

export const fileUrl = (code: string, token: string, id: string, download = false) => `/api/dais/r/${code}/files/${id}?t=${encodeURIComponent(token)}${download ? "&download=1" : ""}`;

const STATUS: Record<Doc["status"], [string, string]> = {
  pending: ["Awaiting approval", "bg-[var(--d-gold-soft)] text-[var(--d-gold-2)]"],
  submitted: ["Submitted", "bg-[var(--d-bg-2)] text-[var(--d-muted)]"],
  introduced: ["Introduced", "bg-[var(--d-ink)] text-white"],
  passed: ["Passed", "bg-[var(--d-gold)] text-white"],
  failed: ["Failed", "bg-[var(--d-maroon-soft)] text-[var(--d-maroon)]"],
  vetoed: ["Vetoed", "bg-[var(--d-maroon)] text-white"],
  rejected: ["Rejected", "bg-[var(--d-maroon-soft)] text-[var(--d-maroon)] line-through"],
};

export function DocumentsModal({ open, onClose, readOnly }: { open: boolean; onClose: () => void; readOnly?: boolean }) {
  const { state, dispatch, code, seat } = useR();
  const mod = useIsModerator() && !readOnly;
  const [tab, setTab] = useState<DocKind>("wp");
  const [submitting, setSubmitting] = useState(false);
  const [amendFor, setAmendFor] = useState<string | null>(null);
  const cfg = state.settings.docs;
  const docs = state.docs.filter((d) => d.kind === tab);
  const canVote = state.docs.some((d) => d.kind === "dr" && d.status === "introduced");
  // declarations belong to an Emergency Debate
  const kinds: DocKind[] = state.emergency || state.docs.some((d) => d.kind === "decl") ? ["wp", "dr", "js", "decl"] : ["wp", "dr", "js"];

  return (
    <Modal open={open} onClose={() => { setSubmitting(false); setAmendFor(null); onClose(); }} title={submitting ? undefined : amendFor ? "Amendments" : "Documents"} className="max-w-xl">
      {amendFor ? (
        <AmendmentsView docId={amendFor} onBack={() => setAmendFor(null)} onVoteOpened={() => { setAmendFor(null); onClose(); }} />
      ) : submitting ? (
        <SubmitDoc kind={tab} onBack={() => setSubmitting(false)} />
      ) : (
        <div className="p-5">
          <div className={cn("mb-4 grid gap-1.5 rounded-xl bg-[var(--d-bg-2)] p-1", kinds.length === 4 ? "grid-cols-4" : "grid-cols-3")}>
            {kinds.map((k) => {
              const n = state.docs.filter((d) => d.kind === k).length;
              return (
                <button key={k} onClick={() => setTab(k)} data-testid={`doc-tab-${k}`} className={cn("rounded-lg py-2 text-xs font-bold", tab === k ? "bg-[var(--d-ink)] text-white" : "text-[var(--d-muted)]")}>
                  {cfg[k].many} {n > 0 && <span className="ml-1 rounded-full bg-[var(--d-gold)] px-1.5 text-[10px] text-white">{n}</span>}
                </button>
              );
            })}
          </div>
          {docs.length === 0 ? (
            <div className="py-8 text-center">
              <p className="text-lg font-extrabold">No {cfg[tab].many} yet.</p>
              <p className="text-xs text-[var(--d-muted)]">Submit the first one below.</p>
            </div>
          ) : (
            <ul className="d-scroll max-h-[50vh] space-y-2 overflow-y-auto">
              {docs.map((d) => (
                <li key={d.id} className="flex gap-3 rounded-2xl border border-[var(--d-line)] bg-[var(--d-paper)] p-3">
                  <div className="flex h-16 w-12 shrink-0 flex-col items-center justify-center rounded-md border border-[var(--d-line)] bg-white text-[var(--d-muted)]">
                    <FileText size={18} />
                    <span className="mt-1 text-[8px] font-bold">{d.code}</span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-extrabold">{d.title}</div>
                        <span className={cn("mt-0.5 inline-block rounded-full px-2 py-0.5 text-[9px] font-bold uppercase", STATUS[d.status][1])}>{STATUS[d.status][0]}</span>
                      </div>
                      {mod && (
                        <button aria-label="Remove document" title="Remove" onClick={() => confirm(`Remove ${d.code}?`) && dispatch({ type: "doc.remove", id: d.id })} className="text-[var(--d-line-2)] hover:text-[var(--d-maroon)]"><Trash2 size={14} /></button>
                      )}
                    </div>
                    {d.kind === "js" && (
                      <div className="mt-1 text-[10px] text-[var(--d-muted)]">
                        {[state.event || "SMJMUN", state.committee.full || state.committee.short, `${cfg.js.one} ${d.code.replace(/^.*\//, "")}`].filter(Boolean).join(" · ")}
                        {d.subject && <div className="text-[11px] text-[var(--d-ink)]"><b>Subject:</b> {d.subject}</div>}
                      </div>
                    )}
                    <SeatLine label="Authors" ids={d.authors ?? []} />
                    <SeatLine label={cfg.sponsorsLabel} ids={d.sponsors} />
                    {d.status === "rejected" && d.reason && <div className="mt-1 text-[11px] font-semibold text-[var(--d-maroon)]">Rejected: {d.reason}</div>}
                    <div className="mt-1 flex flex-wrap gap-3 text-[11px]">
                      {d.file && <a href={fileUrl(code, seat.token, d.file.id)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-[var(--d-maroon)] hover:underline"><Paperclip size={11} />{d.file.name}</a>}
                      {d.link && <a href={d.link} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 font-semibold text-[var(--d-maroon)] hover:underline"><ExternalLink size={11} />Google Doc</a>}
                    </div>
                    {d.kind === "dr" && (() => {
                      const am = state.amends.filter((x) => x.doc === d.id);
                      const open = am.filter((x) => x.status === "pending" || x.status === "voting").length;
                      return (
                        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px]">
                          <button onClick={() => setAmendFor(d.id)} disabled={d.status === "pending"} className="inline-flex items-center gap-1 rounded-lg border border-[var(--d-line)] bg-white px-2 py-0.5 font-bold hover:border-[var(--d-gold)] disabled:opacity-50" data-testid={`amends-${d.code}`}>
                            <FilePen size={11} /> Amendments {am.length > 0 && <span className="rounded-full bg-[var(--d-maroon)] px-1.5 text-[9px] text-white">{am.length}</span>}
                            {open > 0 && <span className="text-[9px] text-[var(--d-maroon)]">{open} open</span>}
                          </button>
                          {d.final && <span className="rounded-full bg-[var(--d-gold-soft)] px-2 py-0.5 text-[9px] font-bold uppercase text-[var(--d-gold-2)]">Final draft in</span>}
                        </div>
                      );
                    })()}
                    {mod && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {d.status === "pending" && <button onClick={() => dispatch({ type: "doc.approve", id: d.id })} className="d-btn d-btn-gold d-btn-sm" data-testid={`approve-${d.code}`}><Check size={12} /> Approve</button>}
                        {(d.status === "pending" || d.status === "submitted") && (
                          <button
                            onClick={() => {
                              const reason = prompt(`Why is ${d.code} rejected? (e.g. off-topic, not relevant to the agenda)`, "Off-topic");
                              if (reason !== null) dispatch({ type: "doc.reject", id: d.id, reason });
                            }}
                            className="d-btn d-btn-ghost d-btn-sm"
                            data-testid={`reject-${d.code}`}
                          >
                            <X size={12} /> Reject
                          </button>
                        )}
                        {(d.status === "submitted" || d.status === "introduced") && (
                          <button onClick={() => { if (dispatch({ type: "intro.open", doc: d.id })) onClose(); }} className="d-btn d-btn-ink d-btn-sm">{d.status === "introduced" ? "Introduce again" : "Introduce"} <ArrowRight size={12} /></button>
                        )}
                        {d.kind === "dr" && d.status === "introduced" && (
                          <button onClick={() => { if (dispatch({ type: "vote.open", doc: d.id })) onClose(); }} className="d-btn d-btn-maroon d-btn-sm"><Vote size={12} /> Vote</button>
                        )}
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {!readOnly && (
            <div className="mt-4 flex gap-2">
              <button onClick={() => setSubmitting(true)} className="d-btn d-btn-ghost flex-1">+ Submit new {cfg[tab].one}</button>
              {mod && tab !== "js" && (
                <button
                  title={canVote ? "Open voting" : "Introduce a draft resolution first"}
                  onClick={() => {
                    const next = state.docs.find((d) => d.kind === "dr" && d.status === "introduced");
                    if (dispatch({ type: "vote.open", doc: next?.id ?? null, title: next ? undefined : "Substantive vote" })) onClose();
                  }}
                  className={cn("flex flex-col items-center rounded-xl px-3 py-1.5 text-[10px] font-bold", canVote ? "bg-[var(--d-gold)] text-white" : "bg-[var(--d-gold-soft)] text-[var(--d-gold-2)]")}
                >
                  <Vote size={14} /> Vote
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

export function SubmitDoc({ kind, onBack }: { kind: DocKind; onBack: () => void }) {
  const { state, dispatch, code, seat, actor } = useR();
  const cfg = state.settings.docs;
  const [title, setTitle] = useState("");
  const [subject, setSubject] = useState("");
  const [authors, setAuthors] = useState<string[]>(actor.kind === "delegate" ? [actor.seat] : []);
  const [sponsors, setSponsors] = useState<string[]>([]);
  const [link, setLink] = useState("");
  const [file, setFile] = useState<{ id: string; name: string; size: number } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const n = state.docs.filter((d) => d.kind === kind).length + 1;
  // a delegation can author only one draft resolution (it can still sign others)
  const authorOf = new Map<string, string>();
  if (kind === "dr") for (const d of state.docs) if (d.kind === "dr" && d.status !== "rejected") for (const x of d.authors ?? []) authorOf.set(x, d.code);
  const options = (skip: string[], forAuthors: boolean) =>
    state.seats
      .filter((x) => !skip.includes(x.id) && !(forAuthors && authorOf.has(x.id)))
      .map((x) => ({ id: x.id, name: x.name, iso: x.iso }));
  const blocked = [...authorOf.keys()];
  const minAuthors = kind === "js" ? 2 : kind === "dr" || kind === "decl" ? 1 : 0;
  const minSign = kind === "decl" ? 3 : 0;
  const valid = title.trim().length >= 2 && authors.length >= minAuthors && sponsors.length >= minSign && (kind !== "js" || subject.trim());

  async function pick(f: File | undefined) {
    if (!f) return;
    if (f.size > 4 * 1024 * 1024) return toast("PDFs must be 4 MB or smaller.", "error");
    setUploading(true);
    try {
      const r = await uploadFile(code, seat.token, f);
      setFile({ id: r.id, name: r.name, size: r.size });
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setUploading(false);
    }
  }
  function submit() {
    setBusy(true);
    const ok = dispatch({ type: "doc.submit", doc: { id: uid("d"), kind, title, subject, authors, sponsors, link: link.trim(), file } });
    if (ok && actor.kind !== "chair") toast(state.settings.docs.approve || kind === "js" || kind === "decl" ? "Submitted — waiting for the Executive Board to approve it." : "Submitted.");
    setBusy(false);
    if (ok) onBack();
  }
  return (
    <div className="p-5" data-testid="submit-doc">
      <button onClick={onBack} className="mb-2 inline-flex items-center gap-1 text-xs font-semibold text-[var(--d-muted)] hover:text-[var(--d-ink)]"><ArrowLeft size={12} /> Back</button>
      <h3 className="text-center text-lg font-black uppercase tracking-tight">Submit {cfg[kind].one}</h3>
      <div className="mt-3 rounded-lg bg-[var(--d-bg-2)] px-3 py-1.5 text-xs"><span className="text-[10px] font-bold uppercase text-[var(--d-muted)]">Document code</span> <b className="ml-2">{cfg[kind].abbr} 1/{n}</b></div>
      <label className="d-label mt-3" htmlFor="dt">Title *</label>
      <input id="dt" className="d-input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} placeholder="e.g. Strengthening international cooperation on…" />
      {kind === "js" && (
        <>
          <label className="d-label mt-3" htmlFor="ds">Subject *</label>
          <input id="ds" className="d-input" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={300} placeholder="Why the delegations are making this statement" />
        </>
      )}
      <label className="d-label mt-3">Authors {minAuthors ? `* (at least ${minAuthors})` : ""}</label>
      <div data-testid="doc-authors">
        <SeatSearch below placeholder="Type a country, Enter to add…" options={options([...authors, ...sponsors], true)} onPick={(id) => setAuthors((s) => [...s, id])} />
      </div>
      <Chips ids={authors} onRemove={(id) => setAuthors((x) => x.filter((y) => y !== id))} />
      {kind === "dr" && blocked.length > 0 && (
        <p className="mt-1 text-[10px] text-[var(--d-muted)]">Already authors of another draft (can only sign): {blocked.map((x) => `${seatName(state, x)} (${authorOf.get(x)})`).join(", ")}</p>
      )}
      {kind === "decl" && <p className="mt-2 rounded-lg bg-[var(--d-bg-2)] px-3 py-1.5 text-[11px] text-[var(--d-muted)]">Emergency Debate declaration: use the working papers and resolutions, no introductory clauses. At least 1 author and 3 signatories; the EB approves it.</p>}
      <label className="d-label mt-3">{cfg.sponsorsLabel}{minSign ? ` * (at least ${minSign})` : ""}</label>
      <div data-testid="doc-signatories">
        <SeatSearch below placeholder="Type a country, Enter to add…" options={options([...authors, ...sponsors], false)} onPick={(id) => setSponsors((s) => [...s, id])} />
      </div>
      <Chips ids={sponsors} onRemove={(id) => setSponsors((x) => x.filter((y) => y !== id))} />
      <label className="d-label mt-3" htmlFor="gl">Google Docs link <span className="normal-case tracking-normal">(optional)</span></label>
      <input id="gl" className="d-input" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://docs.google.com/…" />
      <label className="d-label mt-3">Attachment <span className="normal-case tracking-normal">(optional, recommended)</span></label>
      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          void pick(e.dataTransfer.files[0]);
        }}
        onClick={() => input.current?.click()}
        className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-[var(--d-line-2)] bg-[var(--d-paper)] py-5 text-center text-xs text-[var(--d-muted)] hover:border-[var(--d-gold)]"
      >
        {uploading ? <Spinner /> : file ? <span className="font-semibold text-[var(--d-ink)]"><Paperclip size={12} className="mr-1 inline" />{file.name}</span> : <><Paperclip size={16} className="mb-1" />Click to upload or drag and drop a PDF</>}
        <input ref={input} type="file" accept="application/pdf" hidden onChange={(e) => void pick(e.target.files?.[0])} />
      </div>
      <button onClick={submit} disabled={busy || uploading || !valid} className="d-btn d-btn-ink d-btn-lg mt-4 w-full" data-testid="doc-submit">Submit document</button>
    </div>
  );
}

function Chips({ ids, onRemove }: { ids: string[]; onRemove: (id: string) => void }) {
  const { state } = useR();
  if (!ids.length) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-1">
      {ids.map((s) => (
        <span key={s} className="d-chip">
          <Flag iso={state.seats.find((x) => x.id === s)?.iso} name={seatName(state, s)} size={14} /> {seatName(state, s)}
          <button aria-label={`Remove ${seatName(state, s)}`} onClick={() => onRemove(s)}><X size={10} /></button>
        </span>
      ))}
    </div>
  );
}

function SeatLine({ label, ids }: { label: string; ids: string[] }) {
  const { state } = useR();
  if (!ids.length) return null;
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1 text-[10px] text-[var(--d-muted)]">
      {label}:
      {ids.map((s) => (
        <span key={s} className="inline-flex items-center gap-1"><Flag iso={state.seats.find((x) => x.id === s)?.iso} name={seatName(state, s)} size={13} />{seatName(state, s)}</span>
      ))}
    </div>
  );
}
