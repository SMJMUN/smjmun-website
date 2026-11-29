"use client";

import { useState } from "react";
import { Badge, Button, Card, Checkbox, Empty, Field, Input, Modal, Select, SectionTitle, useAction, useConfirm } from "../../_components/ui";
import type { OrgCtx } from "./OrganizerDashboard";

const ROLE_LABEL = { ORGANIZER: "Organizer", COMMITTEE_HEAD: "Committee Head", CHAIRPERSON: "Chairperson" } as const;
type Role = keyof typeof ROLE_LABEL;

export function StaffTab({ ctx }: { ctx: OrgCtx }) {
  const { data } = ctx;
  const [adding, setAdding] = useState<Role | null>(null);
  const { busy, run } = useAction();
  const { confirm, confirmNode } = useConfirm();
  const cname = (id: string | null) => data.committees.find((c) => c.id === id)?.name ?? "—";

  const remove = async (id: string, label: string) => {
    if (!(await confirm(`Remove ${label}? They lose access to this role immediately.`, true))) return;
    await run(`rm-${id}`, () => ctx.post({ action: "removeStaff", assignmentId: id }), "Access removed");
  };

  return (
    <div className="space-y-6">
      <p className="text-sm text-white/55">
        Assigned staff sign in at <span className="text-white">/session</span> with the email below and receive only the access their role
        requires. Organizer accounts can also be provisioned by the SMJMUN administrator.
      </p>

      <Card>
        <SectionTitle label="Coverage" title="Committee staffing" />
        {data.committees.length === 0 ? (
          <Empty title="No committees yet" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-[0.12em] text-white/45">
                  <th className="py-2 pr-3">Committee</th>
                  <th className="py-2 pr-3">Chairperson</th>
                  <th className="py-2">Committee Head</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {data.committees.map((c) => {
                  const chairs = data.staff.filter((s) => s.committeeId === c.id && s.role === "CHAIRPERSON");
                  const heads = data.staff.filter((s) => s.committeeId === c.id && s.role === "COMMITTEE_HEAD");
                  return (
                    <tr key={c.id}>
                      <td className="py-2.5 pr-3 text-white">{c.name}</td>
                      <td className="py-2.5 pr-3">{chairs.length ? chairs.map((s) => s.name ?? s.email).join(", ") : <Badge tone="amber">Missing</Badge>}</td>
                      <td className="py-2.5">{heads.length ? heads.map((s) => s.name ?? s.email).join(", ") : <Badge tone="amber">Missing</Badge>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {(Object.keys(ROLE_LABEL) as Role[]).map((role) => {
        const rows = data.staff.filter((s) => s.role === role);
        return (
          <Card key={role}>
            <SectionTitle
              label={role === "ORGANIZER" ? "Conference-wide" : "Committee-level"}
              title={`${ROLE_LABEL[role]}s`}
              action={<Button size="sm" variant="gold" onClick={() => setAdding(role)} disabled={role !== "ORGANIZER" && !data.committees.length}>+ Assign {ROLE_LABEL[role]}</Button>}
            />
            {rows.length === 0 ? (
              <Empty title={`No ${ROLE_LABEL[role].toLowerCase()}s assigned`} />
            ) : (
              <ul className="divide-y divide-white/[0.05]">
                {rows.map((s) => (
                  <li key={s.id} className="flex flex-wrap items-center gap-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm text-white">{s.name ?? s.email}{s.email === ctx.me && <span className="ml-2 text-xs text-white/40">(you)</span>}</div>
                      <div className="truncate text-xs text-white/45">{s.email}{s.committeeId ? ` · ${cname(s.committeeId)}` : ""}</div>
                    </div>
                    <span className="text-[11px] text-white/35">invited by {s.invitedBy ?? "—"}</span>
                    <Button size="sm" variant="ghost" className="!text-red-300/80" busy={busy === `rm-${s.id}`} onClick={() => remove(s.id, `${s.email} as ${ROLE_LABEL[role]}${s.committeeId ? ` of ${cname(s.committeeId)}` : ""}`)}>
                      Remove
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        );
      })}
      {adding && <AddStaffModal ctx={ctx} role={adding} onClose={() => setAdding(null)} />}
      {confirmNode}
    </div>
  );
}

function AddStaffModal({ ctx, role: initialRole, onClose }: { ctx: OrgCtx; role: Role; onClose: () => void }) {
  const [role, setRole] = useState<Role>(initialRole);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [committees, setCommittees] = useState<Set<string>>(new Set());
  const { busy, run } = useAction();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const r = await run(
      "add",
      () => ctx.post<{ created: number }>({ action: "addStaff", email, name: name || null, role, committeeIds: role === "ORGANIZER" ? [] : [...committees] }),
      (x) => (x.created ? `${ROLE_LABEL[role]} assigned — they can now sign in with ${email}` : "Already assigned")
    );
    if (r) onClose();
  }

  return (
    <Modal open onClose={onClose} title={`Assign ${ROLE_LABEL[role]}`}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Role">
          <Select value={role} onChange={(e) => setRole(e.target.value as Role)}>
            {(Object.keys(ROLE_LABEL) as Role[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
          </Select>
        </Field>
        <Field label="Email" hint="Access is granted when this email signs in."><Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label="Display name (optional)"><Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} /></Field>
        {role !== "ORGANIZER" && (
          <div>
            <div className="mb-1.5 text-xs font-medium text-white/70">
              Committee{role === "COMMITTEE_HEAD" ? "(s)" : ""}
            </div>
            <div className="max-h-56 space-y-1.5 overflow-y-auto rounded-[12px] border border-white/10 p-3">
              {ctx.data.committees.map((c) => (
                <div key={c.id}>
                  <Checkbox
                    label={c.name}
                    checked={committees.has(c.id)}
                    onChange={() =>
                      setCommittees((s) => {
                        const n = new Set(role === "CHAIRPERSON" ? [] : s);
                        if (s.has(c.id)) n.delete(c.id);
                        else n.add(c.id);
                        return n;
                      })
                    }
                  />
                </div>
              ))}
            </div>
            <p className="mt-1 text-[11px] text-white/40">
              {role === "CHAIRPERSON" ? "A Chairperson is assigned to one committee at a time (repeat to add another)." : "A Committee Head may supervise several committees."}
            </p>
          </div>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" busy={busy === "add"} disabled={role !== "ORGANIZER" && !committees.size}>Assign</Button>
        </div>
      </form>
    </Modal>
  );
}
