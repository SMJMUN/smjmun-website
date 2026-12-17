"use client";

import { useRef, useState } from "react";
import { ArrowLeft, Check, ExternalLink, FilePlus2, Hash, MessageSquareText, Paperclip, RotateCcw, Trash2, Undo2, Vote, X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Amendment, AmendOp, AmendUnit, Doc } from "@/lib/dais/types";
import { seatName } from "@/lib/dais/derive";
import { uid } from "@/lib/dais/engine";
import { OP_LABEL, UNIT_LABEL } from "@/lib/dais/report";
import { Flag, Seg, SeatSearch, Spinner } from "../ui";
import { useIsModerator, useR } from "../ctx";
import { toast } from "../../_lib/store";
import { fileUrl, uploadFile } from "./DocumentsModal";
import { openRemark } from "./FloorRemarks";

export const AMEND_STATUS: Record<Amendment["status"], [string, string]> = {
  pending: ["Pending", "bg-[var(--d-bg-2)] text-[var(--d-muted)]"],
  voting: ["Voting", "bg-[var(--d-ink)] text-white"],
  passed: ["Passed", "bg-[var(--d-gold)] text-white"],
  failed: ["Failed", "bg-[var(--d-maroon-soft)] text-[var(--d-maroon)]"],
  withdrawn: ["Withdrawn", "bg-[var(--d-bg-2)] text-[var(--d-line-2)] line-through"],
};

/** Amendments to one draft resolution, plus its original and final versions. */
export function AmendmentsView({ docId, onBack, onVoteOpened }: { docId: string; onBack?: () => void; onVoteOpened?: () => void }) {
  const { state, actor } = useR();
  const mod = useIsModerator();
  const [adding, setAdding] = useState<Amendment | "new" | null>(null);
  const doc = state.docs.find((d) => d.id === docId);
  if (!doc) return <p className="p-6 text-center text-sm text-[var(--d-muted)]">That draft resolution was removed.</p>;
  const list = state.amends.filter((a) => a.doc === doc.id);
  const passed = list.filter((a) => a.status === "passed").length;
  const canPropose = actor.kind === "chair" || (actor.kind === "delegate" && state.settings.access.delegateDocs);

  if (adding) return <AmendmentForm doc={doc} edit={adding === "new" ? null : adding} onDone={() => setAdding(null)} />;

  return (
    <div className="p-5">
      {onBack && <button onClick={onBack} className="mb-2 inline-flex items-center gap-1 text-xs font-semibold text-[var(--d-muted)] hover:text-[var(--d-ink)]"><ArrowLeft size={12} /> Back</button>}
      <div className="flex items-start gap-2">
        <span className="rounded bg-[var(--d-ink)] px-1.5 py-0.5 text-[10px] font-bold text-white">{doc.code}</span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-base font-extrabold">{doc.title}</div>
          <div className="text-[11px] text-[var(--d-muted)]">{list.length} amendment{list.length === 1 ? "" : "s"} · {passed} passed</div>
        </div>
      </div>
      <Versions doc={doc} />
      <div className="mt-4 flex items-center justify-between">
        <span className="d-label !mb-0">Amendments</span>
        {canPropose && <button onClick={() => setAdding("new")} className="d-btn d-btn-ink d-btn-sm" data-testid="amend-new"><FilePlus2 size={12} /> Propose amendment</button>}
      </div>
      {list.length === 0 ? (
        <p className="py-6 text-center text-xs text-[var(--d-muted)]">No amendments yet. Delegates raise them during debate on the draft.</p>
      ) : (
        <ul className="mt-2 space-y-2">
          {list.map((a) => <AmendmentCard key={a.id} a={a} mod={mod} onEdit={() => setAdding(a)} onVoteOpened={onVoteOpened} />)}
        </ul>
      )}
    </div>
  );
}

function Versions({ doc }: { doc: Doc }) {
  const { state, dispatch, code, seat, actor } = useR();
  const mod = useIsModerator();
  const [uploading, setUploading] = useState(false);
  const [link, setLink] = useState("");
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const canFinal = mod || (actor.kind === "delegate" && (doc.sponsors.includes(actor.seat) || (doc.authors ?? []).includes(actor.seat)) && state.settings.access.delegateDocs);
  async function pick(f: File | undefined) {
    if (!f) return;
    if (f.size > 4 * 1024 * 1024) return toast("PDFs must be 4 MB or smaller.", "error");
    setUploading(true);
    try {
      const r = await uploadFile(code, seat.token, f);
      if (dispatch({ type: "doc.final", id: doc.id, file: { id: r.id, name: r.name, size: r.size } })) {
        toast("Final draft saved.");
        setOpen(false);
      }
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setUploading(false);
    }
  }
  return (
    <div className="mt-3 grid gap-2 sm:grid-cols-2">
      <div className="rounded-xl border border-[var(--d-line)] bg-[var(--d-paper)] p-2.5">
        <div className="text-[9px] font-bold uppercase tracking-wider text-[var(--d-muted)]">Original draft</div>
        <div className="mt-1 flex flex-wrap gap-2 text-[11px]">
          {doc.file && <a href={fileUrl(code, seat.token, doc.file.id)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-[var(--d-maroon)] hover:underline"><Paperclip size={11} />{doc.file.name}</a>}
          {doc.link && <a href={doc.link} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 font-semibold text-[var(--d-maroon)] hover:underline"><ExternalLink size={11} />Link</a>}
          {!doc.file && !doc.link && <span className="text-[var(--d-muted)]">No file attached</span>}
        </div>
      </div>
      <div className={cn("rounded-xl border p-2.5", doc.final ? "border-[var(--d-gold)] bg-[var(--d-gold-soft)]" : "border-dashed border-[var(--d-line-2)]")}>
        <div className="flex items-center justify-between text-[9px] font-bold uppercase tracking-wider text-[var(--d-muted)]">
          Final draft (after amendments)
          {doc.final && mod && <button aria-label="Remove final draft" onClick={() => confirm("Remove the final draft?") && dispatch({ type: "doc.final", id: doc.id, clear: true })}><X size={11} /></button>}
        </div>
        {doc.final ? (
          <div className="mt-1 flex flex-wrap gap-2 text-[11px]" data-testid="final-dr">
            {doc.final.file && <a href={fileUrl(code, seat.token, doc.final.file.id)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-[var(--d-maroon)] hover:underline"><Paperclip size={11} />{doc.final.file.name}</a>}
            {doc.final.link && <a href={doc.final.link} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 font-semibold text-[var(--d-maroon)] hover:underline"><ExternalLink size={11} />Link</a>}
            <span className="text-[var(--d-muted)]">{new Date(doc.final.at).toLocaleString([], { dateStyle: "short", timeStyle: "short" })}{doc.final.by ? ` · ${seatName(state, doc.final.by)}` : ""}</span>
          </div>
        ) : !canFinal ? (
          <div className="mt-1 text-[11px] text-[var(--d-muted)]">Not uploaded yet</div>
        ) : null}
        {canFinal && (open ? (
          <div className="mt-2 space-y-1.5">
            <button onClick={() => input.current?.click()} disabled={uploading} className="d-btn d-btn-gold d-btn-sm w-full">{uploading ? <Spinner className="h-3 w-3" /> : <Paperclip size={11} />} Upload final PDF</button>
            <input ref={input} type="file" accept="application/pdf" hidden onChange={(e) => void pick(e.target.files?.[0])} data-testid="final-file" />
            <div className="flex gap-1">
              <input className="d-input !py-1 text-xs" value={link} onChange={(e) => setLink(e.target.value)} placeholder="or https:// link" aria-label="Final draft link" />
              <button className="d-btn d-btn-ink d-btn-sm" disabled={!link.trim()} onClick={() => { if (dispatch({ type: "doc.final", id: doc.id, link: link.trim() })) { setOpen(false); setLink(""); } }}>Save</button>
            </div>
          </div>
        ) : (
          <button onClick={() => setOpen(true)} className="mt-1.5 text-[11px] font-bold text-[var(--d-maroon)] hover:underline" data-testid="final-open">{doc.final ? "Replace final draft" : "+ Submit final draft"}</button>
        ))}
      </div>
    </div>
  );
}

function AmendmentCard({ a, mod, onEdit, onVoteOpened }: { a: Amendment; mod: boolean; onEdit: () => void; onVoteOpened?: () => void }) {
  const { state, dispatch, actor } = useR();
  const [count, setCount] = useState(false);
  const [n, setN] = useState({ yes: "", no: "", abs: "" });
  const [remark, setRemark] = useState(a.remark);
  const [editing, setEditing] = useState(false);
  const isChair = actor.kind === "chair";
  const mine = actor.kind === "delegate" && a.by === actor.seat;
  const seat = a.by ? state.seats.find((x) => x.id === a.by) : null;
  const doc = state.docs.find((d) => d.id === a.doc);
  const authors = doc?.authors ?? [];
  return (
    <li className="rounded-2xl border border-[var(--d-line)] bg-[var(--d-paper)] p-3" data-testid={`amend-${a.code}`}>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="rounded bg-[var(--d-maroon)] px-1.5 text-[10px] font-black text-white">{a.code}</span>
        <span className="inline-flex items-center gap-0.5 text-[11px] font-bold"><Hash size={10} />{a.clause}</span>
        <span className="rounded-full bg-[var(--d-bg-2)] px-2 py-0.5 text-[10px] font-bold">{OP_LABEL[a.op]} {UNIT_LABEL[a.unit]}</span>
        <span className={cn("rounded-full px-2 py-0.5 text-[9px] font-bold uppercase", AMEND_STATUS[a.status][1])}>{AMEND_STATUS[a.status][0]}</span>
        {a.kind && <span className={cn("rounded-full px-2 py-0.5 text-[9px] font-bold uppercase", a.kind === "friendly" ? "bg-[#e9f2e3] text-[#2f5a1f]" : "bg-[var(--d-gold-soft)] text-[var(--d-gold-2)]")} data-testid={`amend-kind-${a.code}`}>{a.kind === "friendly" ? "Friendly" : "Normal · vote"}</span>}
        <span className="ml-auto inline-flex items-center gap-1 text-[11px] text-[var(--d-muted)]">
          {seat ? <><Flag iso={seat.iso} name={seat.name} size={14} />raised by <b className="text-[var(--d-ink)]">{seat.name}</b></> : "raised by the chair"}
          <span className="ml-1">· Day {a.day}</span>
        </span>
      </div>
      <div className="mt-2 space-y-1 text-[12px] leading-snug">
        {a.from && <div className="rounded-lg bg-[var(--d-maroon-soft)]/60 px-2 py-1 text-[var(--d-maroon)] line-through decoration-1">{a.from}</div>}
        {a.to && <div className="rounded-lg bg-[#e9f2e3] px-2 py-1 text-[#2f5a1f]">{a.to}</div>}
      </div>
      {a.answeredBy && <div className="mt-1.5 text-[11px] text-[var(--d-muted)]">Authors answered by <b className="text-[var(--d-ink)]">{seatName(state, a.answeredBy)}</b>: {a.kind === "friendly" ? "accepted" : "refused"}</div>}
      {mod && a.status === "pending" && !a.kind && <AuthorsAnswer a={a} authors={authors} />}
      {a.result && (
        <div className="mt-1.5 text-[11px] text-[var(--d-muted)]">
          {a.result.how === "vote" ? "Roll-call vote" : "Placard count"}: <b className="text-[var(--d-ink)]">{a.result.yes}</b> for · <b className="text-[var(--d-ink)]">{a.result.no}</b> against{a.result.abs ? <> · <b className="text-[var(--d-ink)]">{a.result.abs}</b> abstain</> : null}
        </div>
      )}
      {isChair && (
        editing ? (
          <div className="mt-2">
            <textarea className="d-input min-h-[60px] text-xs" value={remark} onChange={(e) => setRemark(e.target.value)} maxLength={2000} placeholder="Chair's remark — why it passed / failed, how well it was argued…" aria-label="Remark" />
            <div className="mt-1 flex justify-end gap-1">
              <button className="d-btn d-btn-ghost d-btn-sm" onClick={() => { setEditing(false); setRemark(a.remark); }}>Cancel</button>
              <button className="d-btn d-btn-ink d-btn-sm" onClick={() => { if (dispatch({ type: "amend.remark", id: a.id, remark })) setEditing(false); }}>Save remark</button>
            </div>
          </div>
        ) : a.remark ? (
          <button onClick={() => setEditing(true)} className="mt-2 block w-full rounded-lg border border-[var(--d-line)] bg-white/60 px-2 py-1 text-left text-[11px] italic text-[var(--d-ink)]"><MessageSquareText size={10} className="mr-1 inline" />{a.remark}</button>
        ) : (
          <button onClick={() => setEditing(true)} className="mt-2 text-[11px] font-bold text-[var(--d-muted)] hover:text-[var(--d-ink)]"><MessageSquareText size={11} className="mr-1 inline" />Add remark</button>
        )
      )}
      {count && (
        <div className="mt-2 flex flex-wrap items-end gap-1.5 rounded-xl bg-[var(--d-bg-2)] p-2">
          {(["yes", "no", "abs"] as const).map((k) => (
            <label key={k} className="flex flex-col text-[9px] font-bold uppercase text-[var(--d-muted)]">
              {k === "yes" ? "For" : k === "no" ? "Against" : "Abstain"}
              <input type="number" min={0} max={400} className="d-input !w-16 !py-1 text-sm" value={n[k]} onChange={(e) => setN({ ...n, [k]: e.target.value })} aria-label={k} />
            </label>
          ))}
          <button className="d-btn d-btn-ink d-btn-sm" onClick={() => { if (dispatch({ type: "amend.record", id: a.id, yes: Number(n.yes || 0), no: Number(n.no || 0), abs: Number(n.abs || 0) })) setCount(false); }}><Check size={11} /> Record</button>
          <button className="d-btn d-btn-ghost d-btn-sm" onClick={() => setCount(false)}>Cancel</button>
        </div>
      )}
      <div className="mt-2 flex flex-wrap gap-1.5">
        {mod && a.status === "pending" && (a.kind === "normal" || !authors.length) && (
          <>
            <button className="d-btn d-btn-maroon d-btn-sm" onClick={() => { if (dispatch({ type: "amend.vote", id: a.id })) onVoteOpened?.(); }}><Vote size={11} /> Roll-call vote</button>
            {!count && <button className="d-btn d-btn-gold d-btn-sm" onClick={() => setCount(true)}>Record placard count</button>}
          </>
        )}
        {isChair && (a.by || a.answeredBy) && (
          <button
            className="d-btn d-btn-ghost d-btn-sm"
            onClick={() => openRemark({
              seats: [a.by, a.answeredBy].filter((x): x is string => !!x),
              roles: { ...(a.by ? { [a.by]: "raised" } : {}), ...(a.answeredBy ? { [a.answeredBy]: "answered for the authors" } : {}) },
              ctx: `Amendment ${a.code} to ${doc?.code ?? "the draft"}`,
              ref: a.id,
            })}
            data-testid={`amend-remarks-${a.code}`}
          >
            <MessageSquareText size={11} /> Remarks
          </button>
        )}
        {a.status === "pending" && (mod || mine) && <button className="d-btn d-btn-ghost d-btn-sm" onClick={onEdit}>Edit</button>}
        {a.status === "pending" && (mod || mine) && <button className="d-btn d-btn-ghost d-btn-sm" onClick={() => dispatch({ type: "amend.withdraw", id: a.id })}><Undo2 size={11} /> Withdraw</button>}
        {mod && (a.status === "passed" || a.status === "failed" || a.status === "withdrawn") && <button className="d-btn d-btn-ghost d-btn-sm" onClick={() => dispatch({ type: "amend.reopen", id: a.id })}><RotateCcw size={11} /> Reopen</button>}
        {mod && a.status !== "voting" && <button aria-label="Delete amendment" className="ml-auto text-[var(--d-line-2)] hover:text-[var(--d-maroon)]" onClick={() => confirm(`Delete ${a.code}? This removes it from the record.`) && dispatch({ type: "amend.remove", id: a.id })}><Trash2 size={13} /></button>}
      </div>
    </li>
  );
}

/** The authors' answer: accept (friendly, in without a vote) or refuse (normal, goes to a vote). */
function AuthorsAnswer({ a, authors }: { a: Amendment; authors: string[] }) {
  const { state, dispatch } = useR();
  const [by, setBy] = useState<string | null>(authors.length === 1 ? authors[0] : null);
  return (
    <div className="mt-2 rounded-xl bg-[var(--d-bg-2)] p-2" data-testid={`authors-answer-${a.code}`}>
      <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--d-muted)]">Do the authors accept it?</div>
      {authors.length > 0 && (
        <div className="mt-1 flex flex-wrap items-center gap-1 text-[11px]">
          Answered by:
          {authors.map((x) => (
            <button key={x} onClick={() => setBy(by === x ? null : x)} className={cn("inline-flex items-center gap-1 rounded-full border py-0.5 pl-0.5 pr-2 font-semibold", by === x ? "border-[var(--d-ink)] bg-[var(--d-ink)] text-white" : "border-[var(--d-line)] bg-white")}>
              <Flag iso={state.seats.find((y) => y.id === x)?.iso} name={seatName(state, x)} size={14} />{seatName(state, x)}
            </button>
          ))}
        </div>
      )}
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        <button className="d-btn d-btn-sm bg-[#2f5a1f] text-white" onClick={() => dispatch({ type: "amend.authors", id: a.id, accept: true, by })} data-testid={`friendly-${a.code}`}><Check size={11} /> Accept · friendly</button>
        <button className="d-btn d-btn-ghost d-btn-sm" onClick={() => dispatch({ type: "amend.authors", id: a.id, accept: false, by })} data-testid={`normal-${a.code}`}><X size={11} /> Refuse · goes to a vote</button>
      </div>
    </div>
  );
}

export function AmendmentForm({ doc, edit, onDone }: { doc: Doc; edit: Amendment | null; onDone: () => void }) {
  const { state, dispatch, actor } = useR();
  const [by, setBy] = useState<string | null>(edit?.by ?? (actor.kind === "delegate" ? actor.seat : null));
  const [op, setOp] = useState<AmendOp>(edit?.op ?? "replace");
  const [unit, setUnit] = useState<AmendUnit>(edit?.unit ?? "line");
  const [clause, setClause] = useState(edit?.clause ?? "");
  const [from, setFrom] = useState(edit?.from ?? "");
  const [to, setTo] = useState(edit?.to ?? "");
  const n = state.amends.filter((a) => a.doc === doc.id).length + 1;
  const bySeat = by ? state.seats.find((x) => x.id === by) : null;
  const ok = clause.trim() && (op === "add" || from.trim()) && (op === "delete" || to.trim());
  function save() {
    const amend = { id: edit?.id ?? uid("am"), doc: doc.id, by, op, unit, clause, from, to };
    if (dispatch({ type: edit ? "amend.edit" : "amend.raise", amend })) {
      if (actor.kind !== "chair") toast("Amendment sent to the chairs.");
      onDone();
    }
  }
  return (
    <div className="p-5">
      <button onClick={onDone} className="mb-2 inline-flex items-center gap-1 text-xs font-semibold text-[var(--d-muted)] hover:text-[var(--d-ink)]"><ArrowLeft size={12} /> Back</button>
      <h3 className="text-center text-lg font-black uppercase tracking-tight">{edit ? `Edit ${edit.code}` : `Amendment A${n}`}</h3>
      <p className="text-center text-xs text-[var(--d-muted)]">to {doc.code} · {doc.title}</p>
      {actor.kind === "chair" && (
        <>
          <label className="d-label mt-4">Raised by</label>
          {bySeat ? (
            <span className="d-chip"><Flag iso={bySeat.iso} name={bySeat.name} size={16} />{bySeat.name}<button aria-label="Change delegation" onClick={() => setBy(null)}><X size={10} /></button></span>
          ) : (
            <SeatSearch below placeholder="Type the delegation, Enter to pick…" options={state.seats.map((x) => ({ id: x.id, name: x.name, iso: x.iso }))} onPick={setBy} />
          )}
        </>
      )}
      <label className="d-label mt-3">What changes</label>
      <div className="flex flex-wrap gap-2">
        <Seg value={op} onChange={setOp} options={[{ v: "add", label: "Add" }, { v: "replace", label: "Replace" }, { v: "delete", label: "Delete" }]} />
        <Seg value={unit} onChange={setUnit} options={[{ v: "word", label: "Word" }, { v: "line", label: "Line" }, { v: "paragraph", label: "Paragraph" }]} />
      </div>
      <label className="d-label mt-3" htmlFor="am-clause">Clause *</label>
      <input id="am-clause" className="d-input" value={clause} onChange={(e) => setClause(e.target.value)} maxLength={60} placeholder="e.g. Operative 3.2 or Preambulatory 4" />
      {op !== "add" && (
        <>
          <label className="d-label mt-3" htmlFor="am-from">{op === "delete" ? "Text to delete *" : "Current text *"}</label>
          <textarea id="am-from" className="d-input min-h-[64px]" value={from} onChange={(e) => setFrom(e.target.value)} maxLength={2000} placeholder="Copy the exact words from the draft" />
        </>
      )}
      {op !== "delete" && (
        <>
          <label className="d-label mt-3" htmlFor="am-to">{op === "add" ? "Text to add *" : "Replace with *"}</label>
          <textarea id="am-to" className="d-input min-h-[64px]" value={to} onChange={(e) => setTo(e.target.value)} maxLength={2000} placeholder="New wording" />
        </>
      )}
      <button onClick={save} disabled={!ok} className="d-btn d-btn-ink d-btn-lg mt-4 w-full" data-testid="amend-save">{edit ? "Save changes" : "Raise amendment"}</button>
    </div>
  );
}
