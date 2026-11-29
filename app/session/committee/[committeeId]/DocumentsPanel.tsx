"use client";

import { useRef, useState } from "react";
import { ACCEPT_ATTR, MAX_DOCUMENT_BYTES } from "@/lib/live-command/documents-shared";
import { api, Badge, Button, Card, Empty, Field, Input, Modal, Select, SectionTitle, Textarea, fmtDate, humanize, toast, useConfirm } from "../../_components/ui";
import type { Live } from "../../_components/types";
import type { Act } from "./CommitteeWorkspace";

type Doc = Live["documents"][number];

const STATUS_TONE: Record<string, "gold" | "green" | "red" | "amber" | "muted" | "blue"> = {
  SUBMITTED: "amber", UNDER_REVIEW: "blue", APPROVED: "green", REJECTED: "red", INTRODUCED: "gold", PASSED: "green", FAILED: "red", PUBLISHED: "gold",
};

const fmtSize = (b: number) => (b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

export function DocumentsPanel({ s, act, busy, refresh }: { s: Live; act: Act; busy: string | null; refresh: () => void }) {
  const [uploading, setUploading] = useState(false);
  const [reviewing, setReviewing] = useState<Doc | null>(null);
  const [type, setType] = useState("ALL");
  const { confirm, confirmNode } = useConfirm();
  const isStaff = s.viewer.isStaff;
  const isPress = s.viewer.delegate?.category === "PRESS";
  const list = s.documents.filter((d) => type === "ALL" || d.type === type);

  async function remove(d: Doc) {
    if (!(await confirm(isStaff ? `Delete “${d.title}”? This cannot be undone.` : `Withdraw “${d.title}”?`, true))) return;
    try {
      await api(`/api/session/documents/${d.id}`, undefined, "DELETE");
      toast.ok(isStaff ? "Document deleted" : "Document withdrawn");
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    }
  }

  return (
    <Card>
      <SectionTitle
        label="Committee documents"
        title={`${s.documents.length} document(s)`}
        action={
          <div className="flex flex-wrap gap-2">
            <Select value={type} onChange={(e) => setType(e.target.value)} className="!h-9 !w-auto">
              <option value="ALL">All types</option>
              {["BACKGROUND_GUIDE", "POSITION_PAPER", "WORKING_PAPER", "DRAFT_RESOLUTION", "AMENDMENT", "OTHER"].map((t) => <option key={t} value={t}>{humanize(t)}</option>)}
            </Select>
            {!isPress && <Button size="sm" variant="gold" onClick={() => setUploading(true)}>{isStaff ? "+ Upload" : "+ Submit document"}</Button>}
          </div>
        }
      />
      {!isStaff && <p className="-mt-2 mb-3 text-xs text-white/45">Your submissions are visible to committee staff. Once approved, the Chair may share them with the whole committee.</p>}
      {list.length === 0 ? (
        <Empty title="No documents yet">{isStaff ? "Upload background guides, or review delegate submissions here." : "Background material and shared papers will appear here."}</Empty>
      ) : (
        <ul className="divide-y divide-white/[0.05]">
          {list.map((d) => (
            <li key={d.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="truncate text-sm font-medium text-white">{d.title}</span>
                  <Badge tone={STATUS_TONE[d.status]}>{humanize(d.status)}</Badge>
                  {isStaff && <Badge tone={d.visibility === "COMMITTEE" ? "green" : "muted"}>{d.visibility === "COMMITTEE" ? "Shared" : "Staff only"}</Badge>}
                  {d.mine && <Badge tone="gold">Yours</Badge>}
                </div>
                <div className="mt-0.5 text-xs text-white/45">
                  {humanize(d.type)} · {d.submittedBy}{d.sponsors ? ` · Sponsors: ${d.sponsors}` : ""} · {d.fileName} ({fmtSize(d.sizeBytes)}) · {fmtDate(d.createdAt)}
                </div>
                {d.reviewNote && (isStaff || d.mine) && <div className="mt-1 text-xs text-[#d9b48a]">Review note: {d.reviewNote}</div>}
              </div>
              <div className="flex shrink-0 gap-1.5">
                {d.mimeType === "application/pdf" && (
                  <a className="rounded-[12px] px-3 py-1.5 text-xs text-white/70 hover:bg-white/5 hover:text-white" href={`/api/session/documents/${d.id}?inline=1`} target="_blank" rel="noopener noreferrer">View</a>
                )}
                <a className="rounded-[12px] border border-[#BB8B57]/60 px-3 py-1.5 text-xs text-white hover:bg-[#BB8B57]/10" href={`/api/session/documents/${d.id}`}>Download</a>
                {isStaff && <Button size="sm" variant="ghost" onClick={() => setReviewing(d)}>Review</Button>}
                {(isStaff || (d.mine && d.status === "SUBMITTED")) && (
                  <Button size="sm" variant="ghost" className="!text-red-300/70" onClick={() => remove(d)}>{isStaff ? "Delete" : "Withdraw"}</Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {uploading && <UploadModal s={s} onClose={() => setUploading(false)} refresh={refresh} />}
      {reviewing && <ReviewModal d={reviewing} onClose={() => setReviewing(null)} act={act} busy={busy} />}
      {confirmNode}
    </Card>
  );
}

function UploadModal({ s, onClose, refresh }: { s: Live; onClose: () => void; refresh: () => void }) {
  const isStaff = s.viewer.isStaff;
  const types = isStaff
    ? ["BACKGROUND_GUIDE", "WORKING_PAPER", "DRAFT_RESOLUTION", "AMENDMENT", "POSITION_PAPER", "OTHER"]
    : ["WORKING_PAPER", "DRAFT_RESOLUTION", "AMENDMENT", "POSITION_PAPER", "OTHER"];
  const [title, setTitle] = useState("");
  const [type, setType] = useState(types[0]);
  const [sponsors, setSponsors] = useState(s.viewer.delegate?.portfolio ?? "");
  const [visibility, setVisibility] = useState("COMMITTEE");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return setErr("Choose a file.");
    if (file.size > MAX_DOCUMENT_BYTES) return setErr("Files must be 4 MB or smaller.");
    setBusy(true);
    setErr(null);
    const fd = new FormData();
    fd.set("file", file);
    fd.set("title", title);
    fd.set("type", type);
    if (sponsors) fd.set("sponsors", sponsors);
    if (isStaff) fd.set("visibility", visibility);
    try {
      await api(`/api/session/committees/${s.committee.id}/documents`, fd);
      toast.ok(isStaff ? "Document uploaded" : "Submitted to committee staff");
      refresh();
      onClose();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Upload failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={isStaff ? "Upload document" : "Submit a document"}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Title"><Input required minLength={2} maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Working Paper 1.2 — Maritime Security" /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Type">
            <Select value={type} onChange={(e) => setType(e.target.value)}>
              {types.map((t) => <option key={t} value={t}>{humanize(t)}</option>)}
            </Select>
          </Field>
          {isStaff && (
            <Field label="Visible to">
              <Select value={visibility} onChange={(e) => setVisibility(e.target.value)}>
                <option value="COMMITTEE">Whole committee</option>
                <option value="STAFF">Staff only</option>
              </Select>
            </Field>
          )}
        </div>
        <Field label="Sponsors / signatories (optional)"><Textarea className="!min-h-[56px]" value={sponsors} onChange={(e) => setSponsors(e.target.value)} maxLength={500} /></Field>
        <Field label="File" hint="PDF, Word, ODT, RTF, PowerPoint or text · max 4 MB">
          <input
            ref={input}
            type="file"
            accept={ACCEPT_ATTR}
            required
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="block w-full text-sm text-white/70 file:mr-3 file:rounded-[10px] file:border-0 file:bg-[#BB8B57] file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-[#0A0A0A]"
          />
        </Field>
        {err && <p className="text-sm text-red-300" role="alert">{err}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" busy={busy}>{isStaff ? "Upload" : "Submit"}</Button>
        </div>
      </form>
    </Modal>
  );
}

function ReviewModal({ d, onClose, act, busy }: { d: Doc; onClose: () => void; act: Act; busy: string | null }) {
  const [status, setStatus] = useState(d.status);
  const [visibility, setVisibility] = useState(d.visibility);
  const [note, setNote] = useState(d.reviewNote ?? "");
  return (
    <Modal open onClose={onClose} title={`Review: ${d.title}`}>
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          const ok = await act("rev", { action: "reviewDocument", documentId: d.id, status, visibility, reviewNote: note || null }, "Document updated");
          if (ok) onClose();
        }}
      >
        <div className="grid grid-cols-2 gap-3">
          <Field label="Status">
            <Select value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
              {["SUBMITTED", "UNDER_REVIEW", "APPROVED", "REJECTED", "INTRODUCED", "PASSED", "FAILED", "PUBLISHED"].map((x) => <option key={x} value={x}>{humanize(x)}</option>)}
            </Select>
          </Field>
          <Field label="Visible to">
            <Select value={visibility} onChange={(e) => setVisibility(e.target.value as typeof visibility)}>
              <option value="STAFF">Staff (+ submitter)</option>
              <option value="COMMITTEE">Whole committee</option>
            </Select>
          </Field>
        </div>
        <Field label="Note to submitter"><Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} /></Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" busy={busy === "rev"}>Save review</Button>
        </div>
      </form>
    </Modal>
  );
}
