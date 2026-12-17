"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Copy, Download, Eye, FileBarChart, Plus, Radio, Search, Share2, Trash2, Wand2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { CommitteeIcon, Spinner } from "../_components/ui";
import { daisFetch, saveSeat, toast } from "../_lib/store";
import { openConsole } from "./open";
import { copyCode, shareEbCodes } from "./share";

export interface OrgRoom {
  id: string;
  code: string;
  chairPassword: string;
  title: string;
  phase: string;
  ownerEmail: string;
  lcCommitteeId: string | null;
  updatedAt: string;
  seats: number;
  chairs: number;
  event: string;
  short: string;
  topic: string;
  icon: string | null;
  mic: boolean;
  canManage: boolean;
}
interface LcCommittee {
  id: string;
  name: string;
  abbreviation: string | null;
  conference: string;
  delegates: number;
}

export const PHASE: Record<string, [string, string]> = {
  setup: ["Setting up", "bg-[var(--d-bg-2)] text-[var(--d-muted)]"],
  rollcall: ["Roll call", "bg-[var(--d-gold-soft)] text-[var(--d-gold-2)]"],
  live: ["In session", "bg-[var(--d-maroon)] text-white"],
  ended: ["Ended", "bg-[var(--d-ink)] text-white"],
};

export function Committees({ rooms, reload, onSetup }: { rooms: OrgRoom[]; reload: () => Promise<void> | void; onSetup: () => void }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [lc, setLc] = useState<LcCommittee[]>([]);
  useEffect(() => {
    daisFetch<{ committees: LcCommittee[] }>("/api/dais/lc-committees").then((x) => setLc(x.committees)).catch(() => {});
  }, []);

  const shown = useMemo(() => {
    const n = q.trim().toLowerCase();
    return rooms.filter((r) => !n || [r.short, r.topic, r.code, r.event].some((x) => x?.toLowerCase().includes(n)));
  }, [rooms, q]);
  const groups = useMemo(() => {
    const m = new Map<string, OrgRoom[]>();
    for (const r of shown) {
      const k = r.event || "";
      m.set(k, [...(m.get(k) ?? []), r]);
    }
    return [...m.entries()].sort((a, b) => (a[0] ? 0 : 1) - (b[0] ? 0 : 1));
  }, [shown]);

  async function create(lcCommitteeId?: string) {
    setBusy(lcCommitteeId ?? "blank");
    try {
      const r = await daisFetch<{ code: string; token: string }>("/api/dais/rooms", { method: "POST", json: { lcCommitteeId } });
      saveSeat(r.code, { token: r.token, kind: "chair", name: "Secretariat General", chairId: "org", organizer: true });
      router.push(`/chamber/r/${r.code}`);
    } catch (e) {
      toast((e as Error).message, "error");
      setBusy(null);
    }
  }
  async function open(code: string) {
    setBusy(code);
    try {
      await openConsole(code, router);
    } catch (e) {
      toast((e as Error).message, "error");
      setBusy(null);
    }
  }
  async function remove(codes: string[]) {
    const names = rooms.filter((r) => codes.includes(r.code)).map((r) => r.short || r.code);
    if (!confirm(`Delete ${codes.length === 1 ? names[0] : `${codes.length} committees`}? Their record, chat, documents and scores are deleted for good.`)) return;
    setBusy("delete");
    let ok = 0;
    for (const c of codes) {
      try {
        await daisFetch(`/api/dais/org/rooms/${c}`, { method: "DELETE" });
        ok++;
      } catch (e) {
        toast(`${c}: ${(e as Error).message}`, "error");
      }
    }
    toast(`Deleted ${ok} committee${ok === 1 ? "" : "s"}`);
    setSel(new Set());
    setBusy(null);
    await reload();
  }
  function exportCodes() {
    const lines = ["Event,Committee,Agenda,Session code,Chair code,Delegations,Join link", ...shown.map((r) => [r.event, r.short, r.topic, r.code, r.chairPassword, r.seats, `${location.origin}/chamber/join?code=${r.code}`].map((x) => `"${String(x ?? "").replace(/"/g, '""')}"`).join(","))];
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
    a.download = "committee-codes.csv";
    a.click();
  }

  const toggle = (code: string) => setSel((s) => {
    const n = new Set(s);
    if (n.has(code)) n.delete(code);
    else n.add(code);
    return n;
  });
  const manageable = shown.filter((r) => r.canManage);

  return (
    <section data-testid="committees">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-[var(--d-gold-2)]">Committees</p>
          <h1 className="mt-1 text-3xl font-extrabold tracking-tight">Every committee room</h1>
          <p className="mt-1 max-w-xl text-sm text-[var(--d-muted)]">Hand each Executive Board their session code and chair code. Watch any room live, open its console, or pull its report.</p>
        </div>
        <div className="d-tray">
          <button onClick={onSetup} className="d-btn d-btn-sm !rounded-[0.7rem] bg-[var(--d-paper)] text-[var(--d-ink)]"><Wand2 size={13} /> Set up many</button>
          <button onClick={() => void create()} disabled={!!busy} className="d-btn d-btn-maroon d-btn-sm !rounded-[0.7rem]" data-testid="new-committee">{busy === "blank" ? <Spinner /> : <Plus size={13} />} New committee</button>
        </div>
      </div>

      <div className="d-deck mb-4 flex flex-wrap items-center gap-2 !p-2">
        <div className="relative min-w-[200px] flex-1">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--d-muted)]" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search committee, agenda, code or event" className="d-input !border-transparent !bg-transparent pl-9" aria-label="Search committees" />
        </div>
        <div className="d-tray">
          <button onClick={exportCodes} disabled={!shown.length} className="d-tool d-tool-sm !px-3"><Download size={13} /> Codes sheet</button>
          <button
            onClick={() => setSel(sel.size === manageable.length ? new Set() : new Set(manageable.map((r) => r.code)))}
            disabled={!manageable.length}
            className="d-tool d-tool-sm !px-3"
          >
            {sel.size && sel.size === manageable.length ? "Clear selection" : "Select all"}
          </button>
          <button onClick={() => void remove([...sel])} disabled={!sel.size || !!busy} className="d-tool d-tool-sm !px-3 !text-[var(--d-maroon)]" data-testid="delete-selected">
            {busy === "delete" ? <Spinner className="h-3 w-3" /> : <Trash2 size={13} />} Delete{sel.size ? ` (${sel.size})` : ""}
          </button>
        </div>
      </div>

      {rooms.length === 0 ? (
        <div className="d-deck p-10 text-center text-sm text-[var(--d-muted)]">
          No committees yet. <button onClick={onSetup} className="font-bold text-[var(--d-maroon)] underline">Set up your conference</button> to create them all at once.
        </div>
      ) : (
        groups.map(([event, list]) => (
          <div key={event || "_"} className="mb-6">
            <div className="mb-2 flex items-center gap-2 px-1 text-xs font-extrabold uppercase tracking-wider text-[var(--d-muted)]">
              {event || "Other committees"} <span className="rounded-full bg-[var(--d-bg-2)] px-2 py-0.5 text-[10px]">{list.length}</span>
            </div>
            <div className="d-deck overflow-hidden !p-0">
              <div className="hidden grid-cols-[28px_minmax(0,1.6fr)_110px_90px_120px_110px_330px] items-center gap-3 border-b border-[var(--d-line)] bg-[var(--d-bg-2)]/60 px-4 py-2 text-[9px] font-bold uppercase tracking-wider text-[var(--d-muted)] lg:grid">
                <span />
                <span>Committee</span>
                <span>Status</span>
                <span>Delegates</span>
                <span>Session code</span>
                <span>Chair code</span>
                <span className="text-right">Actions</span>
              </div>
              <ul className="divide-y divide-[var(--d-line)]">
                {list.map((r) => {
                  const [label, cls] = PHASE[r.phase] ?? [r.phase, ""];
                  return (
                    <li key={r.id} data-testid={`room-${r.code}`} className="grid grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 lg:grid-cols-[28px_minmax(0,1.6fr)_110px_90px_120px_110px_330px]">
                      <input type="checkbox" aria-label={`Select ${r.short}`} disabled={!r.canManage} checked={sel.has(r.code)} onChange={() => toggle(r.code)} className="h-4 w-4 accent-[var(--d-maroon)]" />
                      <div className="flex min-w-0 items-center gap-3">
                        <CommitteeIcon icon={r.icon} size={34} />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 truncate text-sm font-extrabold">
                            {r.short || "Untitled committee"}
                            {r.mic && <span className="d-onair !py-0 !text-[8px]">On air</span>}
                          </div>
                          <div className="truncate text-xs text-[var(--d-muted)]">{r.topic || "No agenda yet"}</div>
                        </div>
                      </div>
                      <span className={cn("hidden w-fit rounded-full px-2 py-0.5 text-[9px] font-bold uppercase lg:inline", cls)}>{label}</span>
                      <span className="hidden text-sm font-bold lg:inline">{r.seats}<span className="text-[10px] font-medium text-[var(--d-muted)]"> · {r.chairs} EB</span></span>
                      <button onClick={() => copyCode(r.code, "session")} className="hidden w-fit items-center gap-1.5 rounded-lg bg-[var(--d-ink)] px-2 py-1 font-mono text-xs font-bold tracking-[0.15em] text-white lg:flex" title="Copy session code">{r.code}<Copy size={11} className="opacity-50" /></button>
                      <button onClick={() => copyCode(r.chairPassword, "chair")} className="hidden w-fit items-center gap-1.5 rounded-lg border border-[var(--d-line)] bg-[var(--d-bg)] px-2 py-1 font-mono text-xs font-bold tracking-[0.15em] lg:flex" title="Copy chair code">{r.chairPassword}<Copy size={11} className="opacity-50" /></button>
                      <div className="col-span-3 flex flex-wrap items-center justify-end gap-2 lg:col-span-1">
                        <span className="mr-auto flex items-center gap-2 font-mono text-[11px] font-bold lg:hidden">{r.code} · {r.chairPassword} <span className={cn("rounded-full px-2 py-0.5 font-sans text-[9px] uppercase", cls)}>{label}</span></span>
                        <div className="d-tray">
                          <a href={`/chamber/org/${r.code}`} className="d-tool d-tool-sm !px-2.5" data-testid={`monitor-${r.code}`} title="Watch this committee live"><Eye size={13} /> Monitor</a>
                          <button onClick={() => void shareEbCodes({ short: r.short, code: r.code, chairPassword: r.chairPassword, event: r.event })} className="d-tool d-tool-sm !px-2.5" title="Send both codes to this committee's Executive Board (WhatsApp)"><Share2 size={13} /> Share</button>
                          <button onClick={() => void open(r.code)} disabled={!!busy} className="d-tool d-tool-sm !px-2.5" title="Open the chair console as Secretariat General">{busy === r.code ? <Spinner className="h-3 w-3" /> : <ArrowRight size={13} />} Console</button>
                          <a href={`/chamber/r/${r.code}/report`} target="_blank" rel="noreferrer" className="d-tool d-tool-sm !px-2.5" title="Committee report"><FileBarChart size={13} /></a>
                          {r.canManage && <button onClick={() => void remove([r.code])} disabled={!!busy} className="d-tool d-tool-sm !px-2.5 !text-[var(--d-maroon)]" aria-label={`Delete ${r.short}`} title="Delete"><Trash2 size={13} /></button>}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        ))
      )}

      {lc.length > 0 && (
        <section className="d-deck mt-8 p-5">
          <div className="mb-1 flex items-center gap-2">
            <Radio size={15} className="text-[var(--d-gold-2)]" />
            <h2 className="text-sm font-extrabold uppercase tracking-wider">Import from SMJMUN Live Command</h2>
          </div>
          <p className="mb-4 text-sm text-[var(--d-muted)]">Create a room from a committee’s allocations: name, agenda, delegations, chairs and veto holders.</p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {lc.map((c) => (
              <button key={c.id} onClick={() => void create(c.id)} disabled={!!busy} className="flex items-center gap-3 rounded-xl border border-[var(--d-line)] bg-[var(--d-bg)] p-3 text-left transition hover:border-[var(--d-gold)]">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-bold">{c.abbreviation || c.name}</div>
                  <div className="truncate text-xs text-[var(--d-muted)]">{c.conference} · {c.delegates} participants</div>
                </div>
                {busy === c.id ? <Spinner /> : <ArrowRight size={15} className="text-[var(--d-muted)]" />}
              </button>
            ))}
          </div>
        </section>
      )}
    </section>
  );
}
