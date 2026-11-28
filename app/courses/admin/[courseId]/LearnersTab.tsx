"use client";

import { useCallback, useEffect, useState } from "react";
import { formatDateIST, formatDateTimeIST, learnerCode } from "@/lib/courses/format";
import { Ban, CalendarDays, CalendarPlus, LogOut, Mail, RotateCcw, Search, Unlock, UserPlus } from "lucide-react";
import { Badge, Button, Checkbox, Empty, Field, Input, Modal, Spinner, toast, useAction, useConfirm } from "@/app/courses/_components/ui";
import { courseApi } from "../../_components/api";
import { Btn, MoreMenu } from "../_studio/ui";

type LearnerRow = {
  learnerId: string;
  email: string;
  name: string | null;
  phone: string | null;
  lockedUntil: string | null;
  activeSession: { userAgent: string | null; lastSeenAt: string } | null;
  source: "PURCHASE" | "ADMIN_GRANT";
  startsAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
  revokedReason: string | null;
  state: "none" | "active" | "expired" | "revoked";
  completed: number;
};

const STATE_TONE = { active: "green", expired: "amber", revoked: "red", none: "muted" } as const;

export function LearnersTab({ courseId }: { courseId: string }) {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<LearnerRow[] | null>(null);
  const [lessonCount, setLessonCount] = useState(0);
  const [granting, setGranting] = useState(false);
  const [dialog, setDialog] = useState<{ kind: "expiry" | "revoke" | "email"; row: LearnerRow } | null>(null);
  const { busy, run } = useAction();
  const { confirm, confirmNode } = useConfirm();

  const load = useCallback(async (query: string) => {
    try {
      const r = await courseApi<{ learners: LearnerRow[]; lessonCount: number }>(
        `/api/courses/admin/enrollments?courseId=${courseId}${query ? `&q=${encodeURIComponent(query)}` : ""}`
      );
      setRows(r.learners);
      setLessonCount(r.lessonCount);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not load learners.");
    }
  }, [courseId]);

  useEffect(() => {
    const t = setTimeout(() => load(q.trim()), q ? 300 : 0);
    return () => clearTimeout(t);
  }, [q, load]);

  const act = (key: string, body: Record<string, unknown>) =>
    run(key, async () => {
      const r = await courseApi<{ message: string }>("/api/courses/admin/enrollments", body);
      await load(q.trim());
      return r;
    });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl text-ink">Learners</h2>
          <p className="mt-1 text-[13px] text-ink/62">Everyone with access to this course: buyers and people you&apos;ve given free access.</p>
        </div>
        <Btn icon={UserPlus} variant="gold" onClick={() => setGranting(true)}>
          Give free access
        </Btn>
      </div>
      <label className="relative block max-w-md">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink/50" />
        <Input placeholder="Search by email, name or watermark ID" value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" />
      </label>

      {rows === null ? (
        <div className="flex items-center gap-2 text-sm text-ink/62"><Spinner /> Loading…</div>
      ) : rows.length === 0 ? (
        <Empty title={q ? "No matching learners" : "No learners yet"}>Learners appear here after they buy, or when you grant access.</Empty>
      ) : (
        <div className="space-y-3">
          {rows.map((r) => (
            <div key={r.learnerId} className="rounded-[18px] border border-line bg-paper p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium text-ink">{r.name || "—"}</span>
                    <span className="text-xs text-ink/65">{r.email}</span>
                    <span className="font-mono text-[10.5px] text-ink/50">ID {learnerCode(r.learnerId)}</span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <Badge tone={STATE_TONE[r.state]}>{r.state}</Badge>
                    <Badge tone="muted">{r.source === "PURCHASE" ? "Purchased" : "Granted"}</Badge>
                    {r.lockedUntil && <Badge tone="red">Locked until {formatDateTimeIST(r.lockedUntil)}</Badge>}
                  </div>
                  <div className="mt-2 text-xs text-ink/62">
                    {r.expiresAt ? `${r.state === "expired" ? "Ended" : "Until"} ${formatDateIST(r.expiresAt)}` : "Lifetime"} · {r.completed}/{lessonCount} lessons done
                    {r.revokedAt && ` · Removed: ${r.revokedReason ?? ""}`}
                  </div>
                  <div className="mt-0.5 text-[11px] text-ink/50">
                    {r.activeSession
                      ? `Signed in · last seen ${formatDateTimeIST(r.activeSession.lastSeenAt)}${r.activeSession.userAgent ? ` · ${shortUa(r.activeSession.userAgent)}` : ""}`
                      : "Not signed in on any device"}
                    {r.phone && ` · ${r.phone}`}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {r.lockedUntil && (
                    <Btn icon={Unlock} size="sm" variant="gold" busy={busy === `ul:${r.learnerId}`} onClick={() => act(`ul:${r.learnerId}`, { action: "unlock", learnerId: r.learnerId })}>
                      Unlock account
                    </Btn>
                  )}
                  {r.state === "revoked" ? (
                    <Btn icon={RotateCcw} size="sm" busy={busy === `restore:${r.learnerId}`} onClick={() => act(`restore:${r.learnerId}`, { action: "restore", courseId, learnerId: r.learnerId })}>
                      Restore access
                    </Btn>
                  ) : (
                    <Btn icon={CalendarPlus} size="sm" busy={busy === `30:${r.learnerId}`} onClick={() => act(`30:${r.learnerId}`, { action: "extend", courseId, learnerId: r.learnerId, days: 30 })}>
                      Add 30 days
                    </Btn>
                  )}
                  <MoreMenu
                    items={[
                      ...(r.state !== "revoked"
                        ? [
                            { label: "Add 7 days", icon: CalendarPlus, onClick: () => act(`7:${r.learnerId}`, { action: "extend", courseId, learnerId: r.learnerId, days: 7 }) },
                            { label: "Set end date", icon: CalendarDays, hint: "Or switch to lifetime", onClick: () => setDialog({ kind: "expiry", row: r }) },
                          ]
                        : []),
                      {
                        label: "Sign out of all devices",
                        icon: LogOut,
                        disabled: !r.activeSession,
                        disabledReason: "Not signed in anywhere",
                        onClick: async () => {
                          if (await confirm(`Sign ${r.email} out of every device?`)) act(`so:${r.learnerId}`, { action: "signOut", learnerId: r.learnerId });
                        },
                      },
                      { label: "Change email", icon: Mail, hint: "After verifying who they are", onClick: () => setDialog({ kind: "email", row: r }) },
                      ...(r.state !== "revoked"
                        ? [
                            { divider: true as const },
                            { label: "Remove access", icon: Ban, danger: true, hint: "Their player stops within 30 s", onClick: () => setDialog({ kind: "revoke", row: r }) },
                          ]
                        : []),
                    ]}
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <GrantModal
        open={granting}
        busy={busy === "grant"}
        onClose={() => setGranting(false)}
        onSave={async (body) => {
          const r = await act("grant", { action: "grant", courseId, ...body });
          if (r) setGranting(false);
        }}
      />
      <RowDialog
        key={dialog ? `${dialog.kind}:${dialog.row.learnerId}` : "none"}
        dialog={dialog}
        busy={busy === "dialog"}
        onClose={() => setDialog(null)}
        onSubmit={async (body) => {
          const r = await act("dialog", body);
          if (r) setDialog(null);
        }}
        courseId={courseId}
      />
      {confirmNode}
    </div>
  );
}

function shortUa(ua: string) {
  const os = /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS/.test(ua) ? "Mac" : "Other";
  const br = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  return `${br} on ${os}`;
}

function GrantModal({ open, busy, onClose, onSave }: { open: boolean; busy: boolean; onClose: () => void; onSave: (b: Record<string, unknown>) => void }) {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [days, setDays] = useState("30");
  const [lifetime, setLifetime] = useState(false);
  return (
    <Modal open={open} onClose={onClose} title="Grant access">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSave({ email, name: name || null, durationDays: lifetime ? null : Number(days) });
        }}
        className="space-y-4"
      >
        <p className="text-xs text-ink/65">For scholarships, EB members or testing. No payment is recorded. If they already have access, the days are added on top.</p>
        <Field label="Email">
          <Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Name (optional)" hint="Shown on their watermark.">
          <Input value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Checkbox label="Lifetime access" checked={lifetime} onChange={(e) => setLifetime(e.target.checked)} />
        {!lifetime && (
          <Field label="Days of access">
            <Input type="number" min={1} max={3650} required value={days} onChange={(e) => setDays(e.target.value)} />
          </Field>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="gold" busy={busy}>Grant access</Button>
        </div>
      </form>
    </Modal>
  );
}

function RowDialog({
  dialog,
  busy,
  onClose,
  onSubmit,
  courseId,
}: {
  dialog: { kind: "expiry" | "revoke" | "email"; row: LearnerRow } | null;
  busy: boolean;
  onClose: () => void;
  onSubmit: (b: Record<string, unknown>) => void;
  courseId: string;
}) {
  const row = dialog?.row;
  const toInputDate = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() + 5.5 * 3600_000).toISOString().slice(0, 10) : "");
  const [date, setDate] = useState(toInputDate(row?.expiresAt ?? null));
  const [lifetime, setLifetime] = useState(row ? row.expiresAt === null : false);
  const [reason, setReason] = useState("");
  const [email, setEmail] = useState(row?.email ?? "");
  if (!dialog || !row) return null;
  const titles = { expiry: "Set end date", revoke: "Remove access", email: "Change email" };
  return (
    <Modal open onClose={onClose} title={titles[dialog.kind]}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (dialog.kind === "expiry") onSubmit({ action: "setExpiry", courseId, learnerId: row.learnerId, expiresOn: lifetime ? null : date });
          if (dialog.kind === "revoke") onSubmit({ action: "revoke", courseId, learnerId: row.learnerId, reason });
          if (dialog.kind === "email") onSubmit({ action: "changeEmail", learnerId: row.learnerId, email });
        }}
        className="space-y-4"
      >
        <p className="text-xs text-ink/65">{row.email}</p>
        {dialog.kind === "expiry" && (
          <>
            <Checkbox label="Lifetime access" checked={lifetime} onChange={(e) => setLifetime(e.target.checked)} />
            {!lifetime && (
              <Field label="Last day of access" hint="Access ends at 11:59 PM IST on this day.">
                <Input type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
              </Field>
            )}
          </>
        )}
        {dialog.kind === "revoke" && (
          <Field label="Reason" hint="Kept in the audit log. Their player stops within 30 seconds.">
            <Input required minLength={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Refunded / account sharing / …" />
          </Field>
        )}
        {dialog.kind === "email" && (
          <Field label="New email" hint="Only after verifying the person's identity. They're signed out and must sign in with the new email.">
            <Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant={dialog.kind === "revoke" ? "primary" : "gold"} busy={busy}>Save</Button>
        </div>
      </form>
    </Modal>
  );
}
