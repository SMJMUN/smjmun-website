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

  return (
    <Modal open={open} onClose={() => { setSubmitting(false); setAmendFor(null); onClose(); }} title={submitting ? undefined : amendFor ? "Amendments" : "Documents"} className="max-w-xl">
      {amendFor ? (
        <AmendmentsView docId={amendFor} onBack={() => setAmendFor(null)} onVoteOpened={() => { setAmendFor(null); onClose(); }} />
      ) : submitting ? (
        <SubmitDoc kind={tab} onBack={() => setSubmitting(false)} />
      ) : (
        <div className="p-5">
          <div className="mb-4 grid grid-cols-2 gap-1.5 rounded-xl bg-[var(--d-bg-2)] p-1">
            {(["wp", "dr"] as const).map((k) => {
              const n = state.docs.filter((d) => d.kind === k).length;
              return (
                <button key={k} onClick={() => setTab(k)} className={cn("rounded-lg py-2 text-xs font-bold", tab === k ? "bg-[var(--d-ink)] text-white" : "text-[var(--d-muted)]")}>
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
                    {d.sponsors.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap items-center gap-1 text-[10px] text-[var(--d-muted)]">
                        {cfg.sponsorsLabel}:
                        {d.sponsors.map((s) => (
                          <span key={s} className="inline-flex items-center gap-1"><Flag iso={state.seats.find((x) => x.id === s)?.iso} name={seatName(state, s)} size={13} />{seatName(state, s)}</span>
                        ))}
                      </div>
                    )}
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
                        {d.status === "pending" && <button onClick={() => dispatch({ type: "doc.approve", id: d.id })} className="d-btn d-btn-gold d-btn-sm"><Check size={12} /> Approve</button>}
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
              {mod && (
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
  const [sponsors, setSponsors] = useState<string[]>(actor.kind === "delegate" ? [actor.seat] : []);
  const [link, setLink] = useState("");
  const [file, setFile] = useState<{ id: string; name: string; size: number } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const n = state.docs.filter((d) => d.kind === kind).length + 1;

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
    const ok = dispatch({ type: "doc.submit", doc: { id: uid("d"), kind, title, sponsors, link: link.trim(), file } });
    if (actor.kind !== "chair") toast(state.settings.docs.approve ? "Submitted — waiting for the chairs to approve it." : "Submitted.");
    setBusy(false);
    if (ok) onBack();
  }
  return (
    <div className="p-5">
      <button onClick={onBack} className="mb-2 inline-flex items-center gap-1 text-xs font-semibold text-[var(--d-muted)] hover:text-[var(--d-ink)]"><ArrowLeft size={12} /> Back</button>
      <h3 className="text-center text-lg font-black uppercase tracking-tight">Submit {cfg[kind].one}</h3>
      <div className="mt-3 rounded-lg bg-[var(--d-bg-2)] px-3 py-1.5 text-xs"><span className="text-[10px] font-bold uppercase text-[var(--d-muted)]">Document code</span> <b className="ml-2">{cfg[kind].abbr} 1/{n}</b></div>
      <label className="d-label mt-3" htmlFor="dt">Title *</label>
      <input id="dt" className="d-input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} placeholder="e.g. Strengthening international cooperation on…" />
      <label className="d-label mt-3">{cfg.sponsorsLabel}</label>
      <SeatSearch below placeholder="Type to filter delegates, Enter to add…" options={state.seats.filter((x) => !sponsors.includes(x.id)).map((x) => ({ id: x.id, name: x.name, iso: x.iso }))} onPick={(id) => setSponsors((s) => [...s, id])} />
      {sponsors.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {sponsors.map((s) => (
            <span key={s} className="d-chip">
              <Flag iso={state.seats.find((x) => x.id === s)?.iso} name={seatName(state, s)} size={14} /> {seatName(state, s)}
              <button aria-label="Remove sponsor" onClick={() => setSponsors((x) => x.filter((y) => y !== s))}><X size={10} /></button>
            </span>
          ))}
        </div>
      )}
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
      <button onClick={submit} disabled={busy || uploading || title.trim().length < 2} className="d-btn d-btn-ink d-btn-lg mt-4 w-full">Submit document</button>
    </div>
  );
}
