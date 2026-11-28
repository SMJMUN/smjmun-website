"use client";

import { useMemo, useState } from "react";
import { Badge, Button, Card, Empty, Field, Input, Modal, Select, Textarea, humanize, useAction, useConfirm } from "../../_components/ui";
import { CATEGORY_LABEL, type DashParticipant } from "../../_components/types";
import type { OrgCtx } from "./OrganizerDashboard";

const ELIG_TONE = { ELIGIBLE: "green", REVIEW: "amber", EXCLUDED: "red" } as const;

export function ParticipantsTab({ ctx }: { ctx: OrgCtx }) {
  const { data } = ctx;
  const [q, setQ] = useState("");
  const [elig, setElig] = useState("ALL");
  const [cat, setCat] = useState("ALL");
  const [alloc, setAlloc] = useState("ALL");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState(false);
  const [reviewing, setReviewing] = useState<DashParticipant | null>(null);
  const [bulkTarget, setBulkTarget] = useState("");
  const { busy, run } = useAction();
  const committeeName = (id: string | null) => data.committees.find((c) => c.id === id)?.name;

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return data.participants.filter((p) => {
      if (elig !== "ALL" && p.eligibility !== elig) return false;
      if (cat !== "ALL" && p.category !== cat) return false;
      if (alloc === "UNASSIGNED" && p.committeeId) return false;
      if (alloc === "NO_PORTFOLIO" && !(p.committeeId && !p.portfolio)) return false;
      if (alloc !== "ALL" && alloc !== "UNASSIGNED" && alloc !== "NO_PORTFOLIO" && p.committeeId !== alloc) return false;
      if (!needle) return true;
      return [p.firstName, p.lastName, p.email, p.institution, p.portfolio, p.committeePreference, p.city]
        .filter(Boolean)
        .some((v) => v!.toLowerCase().includes(needle));
    });
  }, [data.participants, q, elig, cat, alloc]);

  const allSelected = list.length > 0 && list.every((p) => selected.has(p.id));
  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  async function bulkAllocate() {
    const ids = [...selected];
    const committeeId = bulkTarget === "__none" ? null : bulkTarget;
    const r = await run("bulk", () => ctx.post<{ changed: number }>({ action: "allocate", participantIds: ids, committeeId }), (x) =>
      `${x.changed} participant(s) ${committeeId ? `allocated to ${committeeName(committeeId)}` : "unassigned"}`
    );
    if (r) setSelected(new Set());
  }

  return (
    <div className="space-y-4">
      <Card className="flex flex-col gap-3 lg:flex-row lg:items-end">
        <Field label="Search" className="flex-1">
          <Input placeholder="Name, email, school, country, preference…" value={q} onChange={(e) => setQ(e.target.value)} />
        </Field>
        <div className="grid grid-cols-3 gap-3 lg:w-[520px]">
          <Field label="Eligibility">
            <Select value={elig} onChange={(e) => setElig(e.target.value)}>
              <option value="ALL">All</option>
              <option value="ELIGIBLE">Eligible</option>
              <option value="REVIEW">Under review</option>
              <option value="EXCLUDED">Excluded</option>
            </Select>
          </Field>
          <Field label="Category">
            <Select value={cat} onChange={(e) => setCat(e.target.value)}>
              <option value="ALL">All</option>
              {Object.entries(CATEGORY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </Field>
          <Field label="Allocation">
            <Select value={alloc} onChange={(e) => setAlloc(e.target.value)}>
              <option value="ALL">All</option>
              <option value="UNASSIGNED">Unassigned</option>
              <option value="NO_PORTFOLIO">No country yet</option>
              {data.committees.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
        </div>
        <Button variant="gold" onClick={() => setAdding(true)}>+ VIP / complimentary</Button>
      </Card>

      {selected.size > 0 && (
        <div className="sticky top-[72px] z-20 flex flex-wrap items-center gap-3 rounded-[16px] border border-[#BB8B57]/40 bg-[#171717]/95 px-4 py-3 backdrop-blur">
          <span className="text-sm text-white">{selected.size} selected</span>
          <Select value={bulkTarget} onChange={(e) => setBulkTarget(e.target.value)} className="!h-9 max-w-[260px]">
            <option value="">Move to committee…</option>
            {data.demand.map((d) => (
              <option key={d.committeeId} value={d.committeeId}>{d.name} ({d.capacity - d.allocated} seats left)</option>
            ))}
            <option value="__none">— Unassign —</option>
          </Select>
          <Button size="sm" variant="primary" disabled={!bulkTarget} busy={busy === "bulk"} onClick={bulkAllocate}>Apply</Button>
          <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>Clear</Button>
        </div>
      )}

      <Card className="overflow-hidden p-0">
        {data.participants.length === 0 ? (
          <div className="p-5">
            <Empty title="No participants yet">Use “Import registrations” to bring in paid registrations from the SMJMUN website.</Empty>
          </div>
        ) : list.length === 0 ? (
          <div className="p-5"><Empty title="No participants match these filters" /></div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[960px] text-sm">
              <thead>
                <tr className="border-b border-white/[0.08] text-left text-[11px] uppercase tracking-[0.12em] text-white/45">
                  <th className="w-10 px-4 py-3">
                    <input
                      type="checkbox"
                      aria-label="Select all"
                      className="accent-[#BB8B57]"
                      checked={allSelected}
                      onChange={() => setSelected(allSelected ? new Set() : new Set(list.map((p) => p.id)))}
                    />
                  </th>
                  <th className="px-2 py-3">Participant</th>
                  <th className="px-2 py-3">Institution</th>
                  <th className="px-2 py-3">Status</th>
                  <th className="px-2 py-3">Preference</th>
                  <th className="px-2 py-3">Allocation</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {list.map((p) => (
                  <tr key={p.id} className={selected.has(p.id) ? "bg-[#BB8B57]/[0.06]" : "hover:bg-white/[0.02]"}>
                    <td className="px-4 py-3 align-top">
                      <input type="checkbox" aria-label={`Select ${p.firstName}`} className="accent-[#BB8B57]" checked={selected.has(p.id)} onChange={() => toggle(p.id)} />
                    </td>
                    <td className="px-2 py-3 align-top">
                      <div className="font-medium text-white">{p.firstName} {p.lastName}</div>
                      <div className="text-xs text-white/45">{p.email}{p.phone ? ` · ${p.phone}` : ""}</div>
                    </td>
                    <td className="px-2 py-3 align-top text-white/70">
                      {p.institution ?? "—"}
                      {p.city && <div className="text-xs text-white/40">{p.city}</div>}
                    </td>
                    <td className="px-2 py-3 align-top">
                      <div className="flex flex-wrap gap-1">
                        <Badge tone={ELIG_TONE[p.eligibility]}>{humanize(p.eligibility)}</Badge>
                        <Badge tone={p.category === "DELEGATE" ? "muted" : "gold"}>{CATEGORY_LABEL[p.category]}</Badge>
                      </div>
                      <div className="mt-1 text-[11px] text-white/40">
                        {p.registrationId ? `Website: ${p.registrationStatus ?? "?"}` : `Manual · approved by ${p.approvedBy ?? "—"}`}
                      </div>
                      {p.syncIssue && <div className="mt-1 max-w-[260px] text-[11px] text-amber-200/80">{p.syncIssue}</div>}
                    </td>
                    <td className="px-2 py-3 align-top text-white/60">{p.committeePreference || <span className="text-white/30">—</span>}</td>
                    <td className="px-2 py-3 align-top">
                      {p.committeeId ? (
                        <>
                          <div className="text-white">{committeeName(p.committeeId)}</div>
                          <div className={p.portfolio ? "text-xs text-[#BB8B57]" : "text-xs text-white/35"}>{p.portfolio ?? "No country yet"}</div>
                        </>
                      ) : (
                        <span className="text-white/35">Unassigned</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right align-top">
                      <Button size="sm" variant={p.eligibility === "REVIEW" ? "secondary" : "ghost"} onClick={() => setReviewing(p)}>
                        {p.eligibility === "REVIEW" ? "Review" : p.eligibility === "EXCLUDED" ? "Restore…" : "Manage"}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <p className="text-xs text-white/40">Showing {list.length} of {data.participants.length}. Registration and payment records are read-only here and remain managed on the SMJMUN website.</p>

      <AddParticipantModal open={adding} onClose={() => setAdding(false)} ctx={ctx} />
      <ReviewModal p={reviewing} onClose={() => setReviewing(null)} ctx={ctx} committeeName={committeeName} />
    </div>
  );
}

function ReviewModal({ p, onClose, ctx, committeeName }: { p: DashParticipant | null; onClose: () => void; ctx: OrgCtx; committeeName: (id: string | null) => string | undefined }) {
  const [note, setNote] = useState("");
  const { busy, run } = useAction();
  const { confirm, confirmNode } = useConfirm();
  if (!p) return null;
  const decide = async (decision: "KEEP" | "EXCLUDE" | "RESTORE") => {
    if (decision === "EXCLUDE" && p.committeeId) {
      const ok = await confirm(
        `${p.firstName} ${p.lastName} will be removed from ${committeeName(p.committeeId)}${p.portfolio ? ` (${p.portfolio})` : ""} and lose portal access. Their past attendance, speeches and votes stay in the record.`,
        true
      );
      if (!ok) return;
    }
    const r = await run(decision, () => ctx.post({ action: "review", participantId: p.id, decision, note: note || null }), "Saved");
    if (r) {
      setNote("");
      onClose();
    }
  };
  return (
    <Modal open onClose={onClose} title={`${p.firstName} ${p.lastName}`}>
      <div className="space-y-4 text-sm">
        <dl className="grid grid-cols-[120px_1fr] gap-y-1.5 text-white/70">
          <dt className="text-white/40">Email</dt><dd className="break-all">{p.email}</dd>
          <dt className="text-white/40">Category</dt><dd>{CATEGORY_LABEL[p.category]}</dd>
          <dt className="text-white/40">Source</dt>
          <dd>{p.registrationId ? `Website registration (${p.registrationStatus})` : `Manual entry — ${p.approvalNote ?? ""}`}</dd>
          <dt className="text-white/40">Eligibility</dt><dd>{humanize(p.eligibility)}</dd>
          <dt className="text-white/40">Allocation</dt><dd>{committeeName(p.committeeId) ?? "Unassigned"}{p.portfolio ? ` · ${p.portfolio}` : ""}</dd>
        </dl>
        {p.syncIssue && <p className="rounded-[12px] border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">{p.syncIssue}</p>}
        <Field label="Decision note (recorded in the audit trail)">
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="e.g. Refund reversed — confirmed by accounts" />
        </Field>
        <div className="flex flex-wrap justify-end gap-2">
          {p.eligibility === "REVIEW" && (
            <Button variant="gold" busy={busy === "KEEP"} onClick={() => decide("KEEP")}>Keep as eligible</Button>
          )}
          {p.eligibility !== "EXCLUDED" && (
            <Button variant="danger" busy={busy === "EXCLUDE"} onClick={() => decide("EXCLUDE")}>Exclude from active pool</Button>
          )}
          {p.eligibility === "EXCLUDED" && (
            <Button variant="gold" busy={busy === "RESTORE"} onClick={() => decide("RESTORE")}>Restore</Button>
          )}
        </div>
      </div>
      {confirmNode}
    </Modal>
  );
}

function AddParticipantModal({ open, onClose, ctx }: { open: boolean; onClose: () => void; ctx: OrgCtx }) {
  const empty = { category: "VIP", firstName: "", lastName: "", email: "", phone: "", institution: "", committeePreference: "", approvalNote: "" };
  const [f, setF] = useState(empty);
  const { busy, run } = useAction();
  const set = (k: keyof typeof empty) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const r = await run("add", () => ctx.post({ action: "addParticipant", ...f, phone: f.phone || null, institution: f.institution || null, committeePreference: f.committeePreference || null }), "Participant added");
    if (r) {
      setF(empty);
      onClose();
    }
  }
  return (
    <Modal open={open} onClose={onClose} title="Add approved participant">
      <form onSubmit={submit} className="space-y-3">
        <p className="text-xs text-white/50">
          For invited participants without a website payment. They are recorded with their own category and never as PAID.
        </p>
        <Field label="Category">
          <Select value={f.category} onChange={set("category")}>
            <option value="VIP">VIP</option>
            <option value="COMPLIMENTARY">Complimentary</option>
            <option value="PRESS">Press / media</option>
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="First name"><Input required value={f.firstName} onChange={set("firstName")} maxLength={80} /></Field>
          <Field label="Last name"><Input required value={f.lastName} onChange={set("lastName")} maxLength={80} /></Field>
        </div>
        <Field label="Email" hint="They will sign in to the delegate portal with this email."><Input required type="email" value={f.email} onChange={set("email")} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Phone"><Input value={f.phone} onChange={set("phone")} maxLength={30} /></Field>
          <Field label="Institution"><Input value={f.institution} onChange={set("institution")} maxLength={200} /></Field>
        </div>
        <Field label="Committee preference"><Input value={f.committeePreference} onChange={set("committeePreference")} maxLength={120} /></Field>
        <Field label="Approval note (required)" hint="Who approved this entry and why — stored in the audit trail.">
          <Textarea required minLength={3} value={f.approvalNote} onChange={set("approvalNote")} maxLength={500} />
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" busy={busy === "add"}>Add participant</Button>
        </div>
      </form>
    </Modal>
  );
}
