"use client";

import { useState } from "react";
import { Download, ExternalLink, FileText } from "lucide-react";
import { seatName } from "@/lib/dais/derive";
import type { RoomState } from "@/lib/dais/types";
import { Flag, Modal, Seg } from "../../_components/ui";
import { embedFor } from "../../_components/console/IntroView";

export const orgFileUrl = (code: string, id: string, download = false) => `/api/dais/org/rooms/${code}/files/${id}${download ? "?download=1" : ""}`;

/** The Secretariat General reads a paper without taking the console. */
export function PaperView({ code, s, docId, onClose }: { code: string; s: RoomState; docId: string | null; onClose: () => void }) {
  const d = docId ? s.docs.find((x) => x.id === docId) : undefined;
  const [version, setVersion] = useState<"final" | "original">("final");
  if (!d) return null;
  const hasFinal = !!(d.final?.file || d.final?.link);
  const shown = hasFinal && version === "final" ? d.final! : d;
  const src = shown.file ? orgFileUrl(code, shown.file.id) : embedFor(shown.link);
  const amends = s.amends.filter((a) => a.doc === d.id);
  const people = (label: string, ids: string[]) =>
    ids.length > 0 && (
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <span className="font-bold text-[var(--d-muted)]">{label}:</span>
        {ids.map((id) => (
          <span key={id} className="inline-flex items-center gap-1 font-semibold"><Flag iso={s.seats.find((x) => x.id === id)?.iso} name={seatName(s, id)} size={16} /> {seatName(s, id)}</span>
        ))}
      </div>
    );
  return (
    <Modal open onClose={onClose} wide className="h-[92vh]" title={<span className="flex items-center gap-2"><span className="shrink-0 rounded bg-[var(--d-ink)] px-1.5 py-0.5 font-mono text-[11px] text-white">{d.code}</span><span className="truncate">{d.title}</span></span>}>
      <div className="flex h-full flex-col" data-testid="paper-view">
        <div className="space-y-1.5 border-b border-[var(--d-line)] px-5 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-[var(--d-bg-2)] px-2 py-0.5 text-[10px] font-bold uppercase">{d.status}</span>
            {hasFinal && <Seg size="sm" value={version} onChange={setVersion} options={[{ v: "final", label: "Final draft" }, { v: "original", label: "Original" }]} />}
            <span className="ml-auto flex gap-2">
              {shown.file && <a href={orgFileUrl(code, shown.file.id)} target="_blank" rel="noreferrer" className="d-btn d-btn-ghost d-btn-sm"><ExternalLink size={12} /> New tab</a>}
              {shown.file && <a href={orgFileUrl(code, shown.file.id, true)} className="d-btn d-btn-ghost d-btn-sm"><Download size={12} /> Download</a>}
              {shown.link && <a href={shown.link} target="_blank" rel="noreferrer noopener" className="d-btn d-btn-ghost d-btn-sm"><ExternalLink size={12} /> Open link</a>}
            </span>
          </div>
          {people("Authors", d.authors ?? [])}
          {people(s.settings.docs.sponsorsLabel, d.sponsors)}
          {d.subject && <div className="text-xs"><b>Subject:</b> {d.subject}</div>}
          {d.status === "rejected" && d.reason && <div className="text-xs font-semibold text-[var(--d-maroon)]">Rejected: {d.reason}</div>}
          {amends.length > 0 && (
            <details className="text-xs">
              <summary className="cursor-pointer font-bold">Amendments ({amends.length})</summary>
              <ul className="d-scroll mt-1.5 max-h-40 space-y-1.5 overflow-y-auto">
                {amends.map((a) => (
                  <li key={a.id} className="rounded-xl bg-[var(--d-bg-2)] px-3 py-2">
                    <b>{a.code}</b> · {a.clause} · {a.op} {a.unit}{a.by ? ` · by ${seatName(s, a.by)}` : ""} · <span className="font-bold uppercase">{a.status}</span>
                    {a.from && <div className="whitespace-pre-wrap text-[var(--d-muted)] line-through">{a.from}</div>}
                    {a.to && <div className="whitespace-pre-wrap">{a.to}</div>}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
        <div className="min-h-[300px] flex-1 bg-white">
          {src ? (
            <iframe key={src} src={shown.file ? `${src}#view=FitH` : src} title={d.title} className="h-full w-full" data-testid="paper-frame" />
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center text-sm text-[var(--d-muted)]">
              <FileText size={36} />
              {shown.link ? "This link can’t be previewed here. Use “Open link” above." : "No file or link was attached to this document."}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
