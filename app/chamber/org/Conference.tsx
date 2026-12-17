"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ArrowLeft, ArrowRight, CalendarDays, Check, CheckCircle2, ChevronDown, Download, FileSpreadsheet, Globe, MapPin, Plus, RefreshCw, Search, Upload, UserPlus, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import { COMMITTEES, COUNTRIES, findCommittee, findCountry } from "@/lib/dais/countries";
import { CommitteeIcon, Flag, Modal, PageLoader, Popover, Spinner } from "../_components/ui";
import { daisFetch, toast } from "../_lib/store";
import { readSheet } from "../_lib/sheet";
import { CommitteesView } from "./ConferenceCommittees";
import { committeeIcon, committeeShort, countryKey } from "./conference-shared";
import { mapRoster, ROSTER_TEMPLATE, sheetClashes, type RosterResult } from "../_lib/roster";

// ─── Types (shapes of /api/session/conferences*) ──────────────────

interface Source {
  sanityConferenceId: string;
  title: string;
  date: string | null;
  venue: string | null;
  status: string | null;
  committeeCount: number;
  registrationCount: number;
  paidCount: number;
  workspaceId: string | null;
  inSanity: boolean;
}
interface Workspace {
  id: string;
  sanityConferenceId: string;
  title: string;
  date: string | null;
  venue: string | null;
  lastImportedAt: string | null;
}
type Category = "DELEGATE" | "VIP" | "COMPLIMENTARY" | "PRESS";
export interface Participant {
  id: string;
  registrationId: string | null;
  category: Category;
  eligibility: "ELIGIBLE" | "REVIEW" | "EXCLUDED";
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  institution: string | null;
  city: string | null;
  committeePreference: string | null;
  registrationStatus: string | null;
  syncIssue: string | null;
  committeeId: string | null;
  portfolio: string | null;
}
export interface Committee {
  id: string;
  name: string;
  abbreviation: string | null;
  agenda: string | null;
  capacity: number;
  portfolios: string[];
  uniquePortfolios: boolean;
  vetoPortfolios: string[];
  defaultSpeakingTimeSec: number;
  substantiveAbstain: boolean;
  status: string;
}
export interface Demand {
  committeeId: string;
  preferred: number;
  allocated: number;
  withPortfolio: number;
  portfolioCount: number;
  state: "OVERSUBSCRIBED" | "UNDERFILLED" | "BALANCED";
}
export interface Dash {
  conference: Workspace;
  committees: Committee[];
  participants: Participant[];
  demand: Demand[];
  summary: {
    imported: number;
    total: number;
    eligible: number;
    review: number;
    excluded: number;
    allocated: number;
    unassigned: number;
    missingPortfolio: number;
    noPreference: number;
    unmatchedPreferences: { preference: string; count: number }[];
    registrationsByStatus: Record<string, number>;
  };
}
interface ImportSummary {
  totalRegistrations: number;
  created: number;
  updated: number;
  unchanged: number;
  flagged: number;
  restored: number;
  heldByStatus: Record<string, number>;
}

const CATEGORY: Record<Category, string> = { DELEGATE: "Delegate", VIP: "VIP", COMPLIMENTARY: "Complimentary", PRESS: "Press" };
const STATUS_LABEL: Record<string, string> = { PAID: "paid", PENDING_OTP: "email not verified", PENDING_PAYMENT: "payment pending", FAILED: "payment failed", REFUNDED: "refunded", CANCELLED: "cancelled" };
const KEY = "smj-dais:org-conference";

export function getConferenceId(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}
export function setConferenceId(id: string | null) {
  try {
    if (id) localStorage.setItem(KEY, id);
    else localStorage.removeItem(KEY);
  } catch {
    /* private mode */
  }
}

const fmtDate = (d: string | null) => (d ? new Date(d).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "");
export const fullName = (p: { firstName: string; lastName: string }) => `${p.firstName} ${p.lastName}`.trim();

// ─── Tab ──────────────────────────────────────────────────────────

export function ConferenceTab({
  conferenceId,
  onSelectId,
  onChange,
}: {
  conferenceId?: string | null;
  onSelectId?: (id: string | null) => void;
  onChange?: (title: string | null) => void;
}) {
  const [localId, setLocalId] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => {
      if (conferenceId === undefined) setLocalId(getConferenceId());
      setReady(true);
    }, 0);
    return () => clearTimeout(t);
  }, [conferenceId]);
  const id = conferenceId !== undefined ? conferenceId : localId;
  const choose = useCallback(
    (next: string | null) => {
      setConferenceId(next);
      if (onSelectId) onSelectId(next);
      else setLocalId(next);
      if (!next) onChange?.(null);
    },
    [onSelectId, onChange]
  );
  if (!ready) return <PageLoader label="Loading conferences" />;
  return id ? <Workspace key={id} id={id} onBack={() => choose(null)} onLoaded={(t) => onChange?.(t)} /> : <Picker onPick={choose} />;
}

// ─── Step 1: pick the conference ─────────────────────────────────

function Picker({ onPick }: { onPick: (workspaceId: string) => void }) {
  const [data, setData] = useState<{ isAdmin: boolean; sources?: Source[]; sanityAvailable?: boolean; workspaces?: Workspace[] } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [q, setQ] = useState("");
  useEffect(() => {
    daisFetch<typeof data>("/api/session/conferences").then(setData).catch((e) => toast((e as Error).message, "error"));
  }, []);

  async function open(s: Source) {
    if (s.workspaceId) return onPick(s.workspaceId);
    setBusy(s.sanityConferenceId);
    try {
      const r = await daisFetch<{ conference: Workspace }>("/api/session/conferences", { method: "POST", json: { sanityConferenceId: s.sanityConferenceId } });
      onPick(r.conference.id);
    } catch (e) {
      toast((e as Error).message, "error");
      setBusy(null);
    }
  }

  const list: Source[] = useMemo(() => {
    if (!data) return [];
    const all: Source[] = data.sources ?? (data.workspaces ?? []).map((w) => ({ sanityConferenceId: w.sanityConferenceId, title: w.title, date: w.date, venue: w.venue, status: null, committeeCount: 0, registrationCount: 0, paidCount: 0, workspaceId: w.id, inSanity: true }));
    const n = q.trim().toLowerCase();
    return all.filter((s) => !n || [s.title, s.venue].some((x) => x?.toLowerCase().includes(n)));
  }, [data, q]);

  return (
    <section data-testid="conference-picker">
      <div className="mb-5">
        <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-[var(--d-gold-2)]">Step 1 · Conference</p>
        <h1 className="mt-1 text-3xl font-extrabold tracking-tight">Which conference would you like to see?</h1>
        <p className="mt-1 max-w-xl text-sm text-[var(--d-muted)]">These come from the SMJMUN website. Pick one to bring in its registered delegates, or add your own.</p>
      </div>
      {data === null ? (
        <PageLoader label="Loading conferences" />
      ) : (
        <>
          {data.sanityAvailable === false && (
            <div className="mb-4 flex items-center gap-2 rounded-xl bg-[var(--d-maroon-soft)] px-3 py-2 text-xs font-semibold text-[var(--d-maroon)]">
              <AlertTriangle size={13} /> The website’s conference list (Sanity) didn’t load. Showing conferences that already have registrations.
            </div>
          )}
          {list.length > 6 && (
            <div className="d-deck mb-4 !p-2">
              <div className="relative">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--d-muted)]" />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search conferences" className="d-input !border-transparent !bg-transparent pl-9" aria-label="Search conferences" />
              </div>
            </div>
          )}
          {list.length === 0 ? (
            <div className="d-deck p-10 text-center text-sm text-[var(--d-muted)]">
              {data.isAdmin ? "No conferences on the website yet." : "No conference has been shared with you yet. Ask the SMJMUN admin to add you to the Secretariat."}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {list.map((s) => {
                const isChamber = s.sanityConferenceId.startsWith("chamber");
                const canOpen = !!s.workspaceId || data.isAdmin || s.sanityConferenceId.startsWith("chamber-event:");
                return (
                  <button
                    key={s.sanityConferenceId}
                    onClick={() => void open(s)}
                    disabled={!canOpen || !!busy}
                    data-testid={`conf-${s.sanityConferenceId}`}
                    className="d-deck flex min-w-0 flex-col !p-4 text-left transition hover:border-[var(--d-gold)] disabled:opacity-60"
                  >
                    <div className="flex items-start gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-base font-extrabold">{s.title || <span className="text-[var(--d-muted)]">Untitled conference</span>}</div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[var(--d-muted)]">
                          {s.date && <span className="flex items-center gap-1"><CalendarDays size={11} /> {fmtDate(s.date)}</span>}
                          {s.venue && <span className="flex min-w-0 items-center gap-1 truncate"><MapPin size={11} /> {s.venue}</span>}
                        </div>
                      </div>
                      {busy === s.sanityConferenceId ? <Spinner /> : <ArrowRight size={16} className="mt-1 shrink-0 text-[var(--d-muted)]" />}
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[10px] font-bold uppercase">
                      {isChamber ? (
                        s.committeeCount > 0 && <span className="rounded-full bg-[var(--d-bg-2)] px-2 py-0.5">{s.committeeCount} {s.committeeCount === 1 ? "committee" : "committees"}</span>
                      ) : (
                        data.sources && <span className="rounded-full bg-[var(--d-bg-2)] px-2 py-0.5">{s.paidCount} paid · {s.registrationCount} registered</span>
                      )}
                      {s.workspaceId ? <span className="rounded-full bg-[var(--d-gold-soft)] px-2 py-0.5 text-[var(--d-gold-2)]">Set up</span> : <span className="rounded-full bg-[var(--d-bg-2)] px-2 py-0.5 text-[var(--d-muted)]">{isChamber ? "From Set up" : "Not started"}</span>}
                      {!s.inSanity && <span className="rounded-full bg-[var(--d-bg-2)] px-2 py-0.5 text-[var(--d-muted)]">{isChamber ? "Chamber setup" : "Not on website"}</span>}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </>
      )}
    </section>
  );
}

// ─── Step 2: the conference's delegates ──────────────────────────

function Workspace({ id, onBack, onLoaded }: { id: string; onBack: () => void; onLoaded: (title: string) => void }) {
  const [d, setD] = useState<Dash | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<"all" | "website" | "manual" | "review" | "excluded" | "unallotted" | "nocountry">("all");
  const [inCommittee, setInCommittee] = useState<string | null>(null);
  const [view, setView] = useState<"delegates" | "committees">("delegates");
  const [adding, setAdding] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [lastImport, setLastImport] = useState<ImportSummary | null>(null);
  const loadedRef = useRef(onLoaded);
  useEffect(() => {
    loadedRef.current = onLoaded;
  });

  const load = useCallback(async () => {
    try {
      const r = await daisFetch<Dash>(`/api/session/conferences/${id}`);
      setD(r);
      loadedRef.current(r.conference.title);
    } catch (e) {
      const err = e as { status?: number; message: string };
      toast(err.message, "error");
      if (err.status === 403 || err.status === 404) onBack();
    }
  }, [id, onBack]);
  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  const post = useCallback(async <T,>(json: unknown) => daisFetch<T>(`/api/session/conferences/${id}`, { method: "POST", json }), [id]);

  async function runImport() {
    setBusy("import");
    try {
      const r = await post<{ summary: ImportSummary }>({ action: "import" });
      setLastImport(r.summary);
      toast(r.summary.created ? `${r.summary.created} new delegate${r.summary.created === 1 ? "" : "s"} imported` : "Already up to date");
      await load();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }
  async function review(p: Participant, decision: "KEEP" | "EXCLUDE" | "RESTORE") {
    setBusy(p.id);
    try {
      await post({ action: "review", participantId: p.id, decision });
      await load();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }

  const committeeOf = useMemo(() => new Map((d?.committees ?? []).map((c) => [c.id, c.abbreviation || c.name])), [d]);
  const seats = useMemo(() => {
    const taken = new Map<string, string>(); // committeeId::country -> holder
    const used = new Map<string, number>();
    for (const p of d?.participants ?? []) {
      if (!p.committeeId) continue;
      used.set(p.committeeId, (used.get(p.committeeId) ?? 0) + 1);
      if (p.portfolio) taken.set(`${p.committeeId}::${countryKey(p.portfolio)}`, fullName(p));
    }
    return { taken, used };
  }, [d]);

  async function allot(p: Participant, committeeId: string | null) {
    if (committeeId === p.committeeId) return;
    setBusy(`c-${p.id}`);
    try {
      await post({ action: "allocate", participantIds: [p.id], committeeId });
      toast(committeeId ? `${p.firstName} → ${committeeOf.get(committeeId)}` : `${p.firstName} removed from committee`);
      await load();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }
  async function setCountry(p: Participant, portfolio: string | null) {
    setBusy(`k-${p.id}`);
    try {
      await post({ action: "portfolio", participantId: p.id, portfolio });
      if (portfolio) toast(`${p.firstName} represents ${portfolio}`);
      await load();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }
  const shown = useMemo(() => {
    if (!d) return [];
    const n = q.trim().toLowerCase();
    return [...d.participants].sort((a, b) => fullName(a).localeCompare(fullName(b), undefined, { sensitivity: "base" })).filter((p) => {
      if (filter === "website" && !p.registrationId) return false;
      if (filter === "manual" && p.registrationId) return false;
      if (filter === "review" && p.eligibility !== "REVIEW") return false;
      if (filter === "excluded" && p.eligibility !== "EXCLUDED") return false;
      if ((filter === "website" || filter === "manual" || filter === "unallotted") && p.eligibility === "EXCLUDED") return false;
      if (filter === "unallotted" && (p.committeeId || p.category === "PRESS")) return false;
      if (filter === "nocountry" && (!p.committeeId || p.portfolio || p.category === "PRESS" || p.eligibility === "EXCLUDED")) return false;
      if (inCommittee && p.committeeId !== inCommittee) return false;
      if (!n) return true;
      return [p.firstName, p.lastName, p.email, p.institution, p.city, p.committeePreference, p.phone].some((x) => x?.toLowerCase().includes(n));
    });
  }, [d, q, filter, inCommittee]);

  if (!d) return <PageLoader label="Loading delegates" />;
  const s = d.summary;
  const reg = s.registrationsByStatus;
  const paid = reg.PAID ?? 0;
  const notPaid = Object.entries(reg).filter(([k]) => k !== "PAID").reduce((a, [, n]) => a + n, 0);
  const manual = s.total - s.imported;
  const inPool = (p: Participant) => p.eligibility !== "EXCLUDED" && p.category !== "PRESS";
  const noCommittee = d.participants.filter((p) => inPool(p) && !p.committeeId).length;
  const noCountry = d.participants.filter((p) => inPool(p) && p.committeeId && !p.portfolio).length;
  const showFilter = (f: typeof filter) => {
    setInCommittee(null);
    setQ("");
    setFilter(f);
  };

  function exportCsv() {
    const head = ["First name", "Last name", "Email", "Phone", "School", "City", "Committee preference", "Source", "Category", "Status", "Committee", "Country"];
    const lines = [head, ...d!.participants.map((p) => [p.firstName, p.lastName, p.email, p.phone, p.institution, p.city, p.committeePreference, p.registrationId ? "Website" : "Added by Secretariat General", CATEGORY[p.category], p.eligibility, p.committeeId ? committeeOf.get(p.committeeId) : "", p.portfolio])].map((r) => r.map((x) => `"${String(x ?? "").replace(/"/g, '""')}"`).join(","));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
    a.download = `${d!.conference.title.replace(/[^\w]+/g, "-").toLowerCase()}-delegates.csv`;
    a.click();
  }

  return (
    <section data-testid="conference-workspace">
      <button onClick={onBack} className="d-btn d-btn-ghost d-btn-sm mb-3" data-testid="change-conference"><ArrowLeft size={14} /> All conferences</button>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-[var(--d-gold-2)]">{view === "delegates" ? "Step 2 · Delegates" : "Step 3 · Committees & allotment"}</p>
          <h1 className="mt-1 truncate text-3xl font-extrabold tracking-tight">{d.conference.title}</h1>
          <p className="mt-1 flex flex-wrap gap-x-3 text-sm text-[var(--d-muted)]">
            {d.conference.date && <span>{fmtDate(d.conference.date)}</span>}
            {d.conference.venue && <span>{d.conference.venue}</span>}
            <span>{d.conference.lastImportedAt ? `Last import ${new Date(d.conference.lastImportedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}` : "Not imported yet"}</span>
          </p>
        </div>
        {view === "delegates" && <div className="d-tray max-w-full flex-wrap">
          <button onClick={() => setAdding(true)} className="d-btn d-btn-sm !rounded-[0.7rem] bg-[var(--d-paper)] text-[var(--d-ink)]" data-testid="add-delegate"><UserPlus size={13} /> Add one</button>
          <button onClick={() => setUploading(true)} className="d-btn d-btn-sm !rounded-[0.7rem] bg-[var(--d-paper)] text-[var(--d-ink)]" data-testid="upload-roster"><FileSpreadsheet size={13} /> Upload sheet</button>
          <button onClick={() => void runImport()} disabled={!!busy} className="d-btn d-btn-maroon d-btn-sm !rounded-[0.7rem]" data-testid="import-website">{busy === "import" ? <Spinner /> : <RefreshCw size={13} />} Import from website</button>
        </div>}
      </div>

      <div className="d-tray mb-4 w-fit max-w-full" role="tablist">
        {([["delegates", `Delegates · ${s.total - s.excluded}`], ["committees", `Committees · ${d.committees.length}`]] as const).map(([k, label]) => (
          <button key={k} role="tab" aria-selected={view === k} onClick={() => setView(k)} data-testid={`view-${k}`} className={cn("flex h-9 items-center rounded-[0.7rem] px-4 text-[12px] font-bold transition", view === k ? "bg-[var(--d-ink)] text-white" : "text-[var(--d-ink)] hover:bg-[var(--d-paper)]")}>{label}</button>
        ))}
      </div>

      {view === "committees" && (
        <CommitteesView
          d={d}
          post={post}
          load={load}
          onShowDelegates={(committeeId) => {
            setInCommittee(committeeId);
            setFilter(committeeId ? "all" : "unallotted");
            setQ("");
            setView("delegates");
          }}
        />
      )}

      {view === "delegates" && <>

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat icon={<Users size={14} />} n={s.total - s.excluded} label="Delegates in the pool" />
        <Stat icon={<Globe size={14} />} n={s.imported} label="From the website" sub={`${paid} paid on the website${notPaid ? ` · ${notPaid} not paid yet` : ""}`} />
        <Stat icon={<UserPlus size={14} />} n={manual} label="Added by you" />
        <Stat icon={<AlertTriangle size={14} />} n={s.review} label="Need a decision" tone={s.review ? "warn" : undefined} />
      </div>

      {(noCommittee > 0 || noCountry > 0 || s.review > 0) && (
        <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border border-[var(--d-maroon)]/30 bg-[var(--d-maroon-soft)] px-4 py-3 text-sm text-[var(--d-maroon)]" data-testid="pending-warning">
          <span className="flex items-center gap-1.5 font-extrabold"><AlertTriangle size={15} /> Still to do</span>
          {noCommittee > 0 && <button onClick={() => showFilter("unallotted")} className="font-semibold underline underline-offset-2" data-testid="warn-no-committee">{noCommittee} without a committee</button>}
          {noCountry > 0 && <button onClick={() => showFilter("nocountry")} className="font-semibold underline underline-offset-2" data-testid="warn-no-country">{noCountry} in a committee but no country</button>}
          {s.review > 0 && <button onClick={() => showFilter("review")} className="font-semibold underline underline-offset-2">{s.review} need a decision</button>}
        </div>
      )}

      {lastImport && <ImportReport r={lastImport} onClose={() => setLastImport(null)} />}

      <div className="d-deck mb-3 flex flex-wrap items-center gap-2 !p-2">
        <div className="relative min-w-[200px] flex-1">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--d-muted)]" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, email, school, preference" className="d-input !border-transparent !bg-transparent pl-9" aria-label="Search delegates" />
        </div>
        <div className="d-tray overflow-x-auto">
          {inCommittee && (
            <button onClick={() => setInCommittee(null)} className="d-tool d-tool-sm shrink-0 !bg-[var(--d-gold-soft)] !px-3 !text-[var(--d-gold-2)]" title="Show everyone" data-testid="committee-filter">In {committeeOf.get(inCommittee)} ✕</button>
          )}
          {([["all", "All"], ["unallotted", `Not allotted${noCommittee ? ` (${noCommittee})` : ""}`], ["nocountry", `No country${noCountry ? ` (${noCountry})` : ""}`], ["website", "Website"], ["manual", "Added by you"], ["review", `Review${s.review ? ` (${s.review})` : ""}`], ["excluded", "Removed"]] as const).map(([k, label]) => (
            <button key={k} onClick={() => setFilter(k)} data-testid={`filter-${k}`} className={cn("d-tool d-tool-sm shrink-0 !px-3", filter === k && "!bg-[var(--d-ink)] !text-white")}>{label}</button>
          ))}
          <button onClick={exportCsv} disabled={!d.participants.length} className="d-tool d-tool-sm shrink-0 !px-3" title="Download every delegate as CSV"><Download size={13} /></button>
        </div>
      </div>

      {d.participants.length === 0 ? (
        <div className="d-deck p-10 text-center">
          <p className="text-sm text-[var(--d-muted)]">No delegates yet. Bring in the website’s paid registrations, or add your own from a sheet.</p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <button onClick={() => void runImport()} disabled={!!busy} className="d-btn d-btn-maroon">{busy === "import" ? <Spinner /> : <RefreshCw size={14} />} Import from website</button>
            <button onClick={() => setUploading(true)} className="d-btn d-btn-ghost"><FileSpreadsheet size={14} /> Upload sheet</button>
          </div>
        </div>
      ) : shown.length === 0 ? (
        <div className="d-deck p-8 text-center text-sm text-[var(--d-muted)]">No one matches.</div>
      ) : (
        <div className="d-deck overflow-hidden !p-0">
          <div className="hidden grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_minmax(0,0.75fr)_96px_150px_190px] gap-3 border-b border-[var(--d-line)] bg-[var(--d-bg-2)]/60 px-4 py-2 text-[9px] font-bold uppercase tracking-wider text-[var(--d-muted)] lg:grid">
            <span>Delegate</span><span>School</span><span>Preference</span><span>Source</span><span>Committee</span><span>Country</span>
          </div>
          <ul className="divide-y divide-[var(--d-line)]" data-testid="delegate-list">
            {shown.slice(0, 500).map((p) => (
              <li key={p.id} data-testid={`p-${p.email}`} className={cn(inPool(p) && (!p.committeeId || !p.portfolio) && "bg-[var(--d-maroon-soft)]/40", "grid grid-cols-1 gap-1 px-4 py-3 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_minmax(0,0.75fr)_96px_150px_190px] lg:items-center lg:gap-3", p.eligibility === "EXCLUDED" && "opacity-50")}>
                <div className="min-w-0">
                  <div className="truncate text-sm font-bold">{fullName(p)}</div>
                  <div className="truncate text-xs text-[var(--d-muted)]">{p.email.endsWith("@chamber.local") ? "From allotment sheet" : p.email}{p.phone ? ` · ${p.phone}` : ""}</div>
                </div>
                <div className="truncate text-xs">{p.institution || <span className="text-[var(--d-muted)]">—</span>}{p.city ? <span className="text-[var(--d-muted)]"> · {p.city}</span> : null}</div>
                <div className="truncate text-xs">{p.committeePreference || <span className="text-[var(--d-muted)]">—</span>}</div>
                <div className="flex flex-wrap items-center gap-1 text-[9px] font-bold uppercase">
                  {p.registrationId ? <span className="rounded-full bg-[var(--d-bg-2)] px-2 py-0.5">Website</span> : <span className="rounded-full bg-[var(--d-gold-soft)] px-2 py-0.5 text-[var(--d-gold-2)]">{p.category === "DELEGATE" ? "Added" : CATEGORY[p.category]}</span>}
                  {p.eligibility === "EXCLUDED" && <span className="rounded-full bg-[var(--d-ink)] px-2 py-0.5 text-white">Removed</span>}
                </div>
                <div className="mt-1 grid grid-cols-2 gap-2 lg:col-span-2 lg:mt-0 lg:grid-cols-[150px_190px] lg:gap-3">
                  <CommitteePick p={p} committees={d.committees} used={seats.used} busy={busy === `c-${p.id}`} onPick={(id) => void allot(p, id)} />
                  <CountryPick p={p} committee={d.committees.find((c) => c.id === p.committeeId) ?? null} taken={seats.taken} busy={busy === `k-${p.id}`} onPick={(c) => void setCountry(p, c)} />
                </div>
                {(p.eligibility === "REVIEW" || p.eligibility === "EXCLUDED") && (
                  <div className="flex flex-wrap items-center gap-2 rounded-lg bg-[var(--d-maroon-soft)] px-2 py-1.5 text-[11px] text-[var(--d-maroon)] lg:col-span-6">
                    {p.eligibility === "REVIEW" ? <AlertTriangle size={12} className="shrink-0" /> : null}
                    <span className="min-w-0 flex-1">{p.syncIssue || (p.eligibility === "EXCLUDED" ? "Removed from the pool." : "Needs a decision.")}</span>
                    <div className="d-tray">
                      {p.eligibility === "REVIEW" && <button onClick={() => void review(p, "KEEP")} disabled={!!busy} className="d-tool d-tool-sm !px-2.5" data-testid={`keep-${p.email}`}>{busy === p.id ? <Spinner className="h-3 w-3" /> : <CheckCircle2 size={12} />} Keep</button>}
                      {p.eligibility === "REVIEW" && <button onClick={() => void review(p, "EXCLUDE")} disabled={!!busy} className="d-tool d-tool-sm !px-2.5 !text-[var(--d-maroon)]">Remove</button>}
                      {p.eligibility === "EXCLUDED" && <button onClick={() => void review(p, "RESTORE")} disabled={!!busy} className="d-tool d-tool-sm !px-2.5">Restore</button>}
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
          {shown.length > 500 && <div className="border-t border-[var(--d-line)] px-4 py-2 text-xs text-[var(--d-muted)]">Showing 500 of {shown.length}. Search to narrow down.</div>}
        </div>
      )}

      </>}

      <AddOne open={adding} onClose={() => setAdding(false)} post={post} onDone={load} committees={d.committees} />
      <UploadRoster open={uploading} onClose={() => setUploading(false)} post={post} onDone={load} />
    </section>
  );
}

export function Stat({ icon, n, label, sub, tone }: { icon: React.ReactNode; n: number; label: string; sub?: string; tone?: "warn" }) {
  return (
    <div className={cn("d-deck !p-4", tone === "warn" && "!border-[var(--d-maroon)]")}>
      <div className={cn("flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[var(--d-muted)]", tone === "warn" && "text-[var(--d-maroon)]")}>{icon} {label}</div>
      <div className="mt-1 text-2xl font-black">{n}</div>
      {sub && <div className="text-[11px] text-[var(--d-muted)]">{sub}</div>}
    </div>
  );
}

function ImportReport({ r, onClose }: { r: ImportSummary; onClose: () => void }) {
  const held = Object.entries(r.heldByStatus);
  return (
    <div className="d-deck mb-4 !p-4" data-testid="import-report">
      <div className="flex items-start justify-between gap-3">
        <div className="text-sm">
          <b>Imported {r.totalRegistrations} website registration{r.totalRegistrations === 1 ? "" : "s"}.</b>{" "}
          {r.created} new, {r.updated} updated, {r.unchanged} unchanged{r.restored ? `, ${r.restored} back to paid` : ""}.
          {r.flagged > 0 && <span className="text-[var(--d-maroon)]"> {r.flagged} need your decision (refunded, cancelled or same email twice).</span>}
          {held.length > 0 && (
            <div className="mt-1 text-xs text-[var(--d-muted)]">
              Not brought in, because only paid registrations count: {held.map(([k, n]) => `${n} ${STATUS_LABEL[k] ?? k.toLowerCase()}`).join(", ")}.
            </div>
          )}
        </div>
        <button onClick={onClose} className="text-xs font-bold text-[var(--d-muted)] underline">Hide</button>
      </div>
    </div>
  );
}

// ─── Add one delegate ────────────────────────────────────────────

export type Post = <T>(json: unknown) => Promise<T>;
const NOTE: Record<Category, string> = {
  DELEGATE: "Registered outside the website",
  VIP: "Special guest",
  COMPLIMENTARY: "Complimentary seat",
  PRESS: "Press / media",
};

function AddOne({ open, onClose, post, onDone, committees }: { open: boolean; onClose: () => void; post: Post; onDone: () => Promise<void>; committees: Dash["committees"] }) {
  const blank = { firstName: "", lastName: "", email: "", phone: "", institution: "", committeePreference: "" };
  const [f, setF] = useState(blank);
  const [category, setCategory] = useState<Category>("DELEGATE");
  const [note, setNote] = useState(NOTE.DELEGATE);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof blank) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  async function submit(e: React.FormEvent, again: boolean) {
    e.preventDefault();
    setBusy(true);
    try {
      await post({ action: "addParticipant", category, ...f, approvalNote: note });
      toast(`${f.firstName} added`);
      await onDone();
      setF(blank);
      if (!again) onClose();
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal open={open} onClose={onClose} title="Add a delegate">
      <form onSubmit={(e) => void submit(e, false)} className="space-y-3 p-5">
        <div className="grid grid-cols-2 gap-3">
          <div><label className="d-label" htmlFor="af">First name</label><input id="af" required className="d-input" value={f.firstName} onChange={set("firstName")} /></div>
          <div><label className="d-label" htmlFor="al">Last name</label><input id="al" required className="d-input" value={f.lastName} onChange={set("lastName")} /></div>
        </div>
        <div><label className="d-label" htmlFor="ae">Email</label><input id="ae" type="email" required className="d-input" value={f.email} onChange={set("email")} /></div>
        <div className="grid grid-cols-2 gap-3">
          <div><label className="d-label" htmlFor="ap">Phone</label><input id="ap" className="d-input" value={f.phone} onChange={set("phone")} /></div>
          <div><label className="d-label" htmlFor="as">School</label><input id="as" className="d-input" value={f.institution} onChange={set("institution")} /></div>
        </div>
        <div><label className="d-label" htmlFor="ac">Committee preference</label><CommitteeInput id="ac" value={f.committeePreference} onChange={(v) => setF({ ...f, committeePreference: v })} committees={committees} /></div>
        <CategoryAndNote category={category} note={note} onCategory={(c) => { setCategory(c); setNote(NOTE[c]); }} onNote={setNote} />
        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <button type="button" onClick={(e) => void submit(e as unknown as React.FormEvent, true)} disabled={busy || !f.firstName || !f.email} className="d-btn d-btn-ghost">Save & add another</button>
          <button className="d-btn d-btn-maroon" disabled={busy} data-testid="add-save">{busy ? <Spinner /> : <Plus size={14} />} Add</button>
        </div>
      </form>
    </Modal>
  );
}

// ─── Committee picker: type to filter, or open the list ──────────

interface Opt {
  value: string;
  label: string;
  icon: string | null;
  keys: string;
}

function committeeOptions(committees: Dash["committees"]): { opts: Opt[]; fromConference: boolean } {
  if (committees.length) {
    return {
      fromConference: true,
      opts: committees.map((c) => {
        const preset = COMMITTEES.find((p) => [p.short, p.full, ...(p.aliases ?? [])].some((x) => x.toLowerCase() === (c.abbreviation || c.name).toLowerCase() || x.toLowerCase() === c.name.toLowerCase()));
        const value = c.abbreviation || c.name;
        return { value, label: c.abbreviation && c.abbreviation !== c.name ? c.name : preset?.full ?? "", icon: preset?.icon ?? "un", keys: [c.name, c.abbreviation, preset?.full, ...(preset?.aliases ?? [])].filter(Boolean).join(" ").toLowerCase() };
      }),
    };
  }
  return { fromConference: false, opts: COMMITTEES.map((p) => ({ value: p.short, label: p.full, icon: p.icon, keys: [p.short, p.full, ...(p.aliases ?? [])].join(" ").toLowerCase() })) };
}

function CommitteeInput({ id, value, onChange, committees }: { id: string; value: string; onChange: (v: string) => void; committees: Dash["committees"] }) {
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const [typed, setTyped] = useState(false);
  const { opts, fromConference } = useMemo(() => committeeOptions(committees), [committees]);
  const n = typed ? value.trim().toLowerCase() : "";
  const list = n ? opts.filter((o) => o.keys.includes(n) || o.value.toLowerCase().includes(n)) : opts;
  const pick = (v: string) => {
    onChange(v);
    setOpen(false);
    setTyped(false);
  };
  return (
    <div className="relative" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setOpen(false)}>
      <input
        id={id}
        role="combobox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        autoComplete="off"
        className="d-input pr-9"
        value={value}
        placeholder={fromConference ? "Choose or type a committee" : "e.g. UNSC"}
        data-testid="pref-input"
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          onChange(e.target.value);
          setTyped(true);
          setOpen(true);
          setHi(0);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setOpen(true);
            setHi((h) => Math.min(h + 1, list.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setHi((h) => Math.max(h - 1, 0));
          } else if (e.key === "Enter" && open && list[hi]) {
            e.preventDefault();
            pick(list[hi].value);
          } else if (e.key === "Escape" && open) {
            e.stopPropagation();
            setOpen(false);
          }
        }}
      />
      <button type="button" tabIndex={-1} aria-label="Show committees" onClick={() => setOpen((o) => !o)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-[var(--d-muted)] hover:text-[var(--d-ink)]">
        <ChevronDown size={16} className={cn("transition", open && "rotate-180")} />
      </button>
      {open && list.length > 0 && (
        <ul id={`${id}-list`} role="listbox" className="d-scroll absolute left-0 right-0 top-full z-10 mt-1 max-h-60 overflow-y-auto rounded-xl border border-[var(--d-line)] bg-[var(--d-bg)] p-1 shadow-xl" data-testid="pref-list">
          {!fromConference && <li className="px-2.5 pb-1 pt-1.5 text-[10px] font-bold uppercase tracking-wider text-[var(--d-muted)]">This conference has no committees yet · common ones</li>}
          {list.map((o, i) => {
            const sel = o.value.toLowerCase() === value.trim().toLowerCase();
            return (
              <li key={o.value} role="option" aria-selected={sel}>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setHi(i)}
                  onClick={() => pick(o.value)}
                  className={cn("flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left", i === hi && "bg-[var(--d-paper)]")}
                >
                  <CommitteeIcon icon={o.icon} size={24} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold">{o.value}</span>
                    {o.label && <span className="block truncate text-[11px] text-[var(--d-muted)]">{o.label}</span>}
                  </span>
                  {sel && <Check size={14} className="shrink-0 text-[var(--d-gold-2)]" />}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function CategoryAndNote({ category, note, onCategory, onNote }: { category: Category; note: string; onCategory: (c: Category) => void; onNote: (n: string) => void }) {
  return (
    <>
      <div>
        <span className="d-label">Type</span>
        <div className="d-tray mt-1 flex-wrap">
          {(Object.keys(CATEGORY) as Category[]).map((c) => (
            <button type="button" key={c} onClick={() => onCategory(c)} className={cn("d-tool d-tool-sm !px-3", category === c && "!bg-[var(--d-ink)] !text-white")}>{CATEGORY[c]}</button>
          ))}
        </div>
      </div>
      <div>
        <label className="d-label" htmlFor="an">Why is this added by hand?</label>
        <input id="an" required minLength={3} className="d-input" value={note} onChange={(e) => onNote(e.target.value)} />
        <p className="mt-1 text-[11px] text-[var(--d-muted)]">Kept in the activity log, since there’s no website payment for these.</p>
      </div>
    </>
  );
}

// ─── Upload a delegate sheet ─────────────────────────────────────

function UploadRoster({ open, onClose, post, onDone }: { open: boolean; onClose: () => void; post: Post; onDone: () => Promise<void> }) {
  const [file, setFile] = useState<string | null>(null);
  const [res, setRes] = useState<RosterResult | null>(null);
  const [category, setCategory] = useState<Category>("DELEGATE");
  const [note, setNote] = useState(NOTE.DELEGATE);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SheetResult | null>(null);
  const ref = useRef<HTMLInputElement>(null);
  const clashes = useMemo(() => (res ? sheetClashes(res.rows) : new Map<number, string>()), [res]);
  const hasAllot = !!res?.rows.some((r) => r.committee || r.portfolio);

  const reset = () => {
    setFile(null);
    setRes(null);
    setResult(null);
  };
  async function onFile(f: File) {
    try {
      const r = mapRoster(await readSheet(f));
      if (!r.rows.length) throw new Error(r.skipped.length ? `No usable rows: ${r.skipped[0].why} (row ${r.skipped[0].row}).` : "No delegates found in that sheet.");
      setFile(f.name);
      setRes(r);
      setNote(`${NOTE[category]} (sheet: ${f.name})`.slice(0, 500));
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }
  function template() {
    const csv = ROSTER_TEMPLATE.map((r) => r.map((x) => `"${x}"`).join(",")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = "delegates-template.csv";
    a.click();
  }
  async function save() {
    if (!res) return;
    setBusy(true);
    try {
      const r = await post<SheetResult>({ action: "addParticipants", category, approvalNote: note, rows: res.rows });
      toast(`${r.created} added${r.allotted ? ` · ${r.allotted} allotted` : ""}`);
      await onDone();
      const issues = [...res.skipped.map((x) => ({ row: x.row, name: "", why: x.why })), ...r.issues].sort((a, b) => (a.row ?? 0) - (b.row ?? 0));
      if (issues.length || r.skipped.length) setResult({ ...r, issues });
      else {
        reset();
        onClose();
      }
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }
  const close = () => {
    reset();
    onClose();
  };

  return (
    <Modal open={open} onClose={close} title="Upload a delegate sheet" wide={!!res}>
      <div className="space-y-4 p-5">
        {result ? (
          <SheetReport r={result} onDone={close} />
        ) : !res ? (
          <>
            <p className="text-sm text-[var(--d-muted)]">
              Excel (.xlsx) or CSV, one row per delegate. Needs an <b>Email</b> column and a <b>Name</b> column (or First name / Last name). Phone, School, City and Committee preference are picked up if they’re there. Add <b>Committee</b> and <b>Country</b> columns to allot seats in the same go.
              From Google Sheets or a Google Form: File → Download → .xlsx or .csv.
            </p>
            <button onClick={() => ref.current?.click()} className="flex w-full flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-[var(--d-line)] bg-[var(--d-paper)] px-4 py-10 text-sm font-bold transition hover:border-[var(--d-gold)]" data-testid="roster-drop">
              <Upload size={22} className="text-[var(--d-gold-2)]" /> Choose a sheet
            </button>
            <input ref={ref} type="file" accept=".xlsx,.csv,.tsv,.txt" className="hidden" data-testid="roster-file" onChange={(e) => { const f = e.target.files?.[0]; if (f) void onFile(f); e.target.value = ""; }} />
            <button onClick={template} className="flex items-center gap-1 text-xs font-bold text-[var(--d-maroon)] underline"><Download size={12} /> Download a template</button>
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <FileSpreadsheet size={15} className="text-[var(--d-gold-2)]" /> <b className="truncate">{file}</b>
              <span className="rounded-full bg-[var(--d-gold-soft)] px-2 py-0.5 text-[10px] font-bold text-[var(--d-gold-2)]">{res.rows.length} delegates</span>
              {res.skipped.length > 0 && <span className="rounded-full bg-[var(--d-maroon-soft)] px-2 py-0.5 text-[10px] font-bold text-[var(--d-maroon)]">{res.skipped.length} rows skipped</span>}
              {clashes.size > 0 && <span className="rounded-full bg-[var(--d-maroon-soft)] px-2 py-0.5 text-[10px] font-bold text-[var(--d-maroon)]" data-testid="clash-count">{clashes.size} duplicate {clashes.size === 1 ? "country" : "countries"}</span>}
              <button onClick={reset} className="ml-auto text-xs font-bold text-[var(--d-muted)] underline">Choose another</button>
            </div>
            {res.skipped.length > 0 && (
              <ul className="max-h-24 overflow-y-auto rounded-xl bg-[var(--d-maroon-soft)] px-3 py-2 text-xs text-[var(--d-maroon)]">
                {res.skipped.slice(0, 50).map((s) => <li key={s.row}>Row {s.row}: {s.why}</li>)}
              </ul>
            )}
            <div className="max-h-[40vh] overflow-auto rounded-xl border border-[var(--d-line)]">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-[var(--d-bg-2)] text-[9px] uppercase tracking-wider text-[var(--d-muted)]">
                  <tr><th className="px-3 py-2">Row</th><th className="px-3 py-2">Name</th><th className="px-3 py-2">Email</th><th className="px-3 py-2">School</th>{hasAllot ? <><th className="px-3 py-2">Committee</th><th className="px-3 py-2">Country</th></> : <th className="px-3 py-2">Preference</th>}</tr>
                </thead>
                <tbody className="divide-y divide-[var(--d-line)]">
                  {res.rows.slice(0, 200).map((r) => (
                    <tr key={r.email} className={cn(clashes.has(r.row) && "bg-[var(--d-maroon-soft)]")} title={clashes.get(r.row)} data-testid={clashes.has(r.row) ? "clash-row" : undefined}>
                      <td className="px-3 py-1.5 text-[var(--d-muted)]">{r.row}</td>
                      <td className="max-w-[160px] truncate px-3 py-1.5 font-semibold">{fullName(r)}</td>
                      <td className="max-w-[200px] truncate px-3 py-1.5">{r.email}</td>
                      <td className="max-w-[160px] truncate px-3 py-1.5">{r.institution}</td>
                      {hasAllot ? (
                        <>
                          <td className="whitespace-nowrap px-3 py-1.5">{r.committee && <span className="flex items-center gap-1.5 font-bold"><CommitteeIcon icon={findCommittee(r.committee)?.icon ?? "un"} size={16} />{r.committee}</span>}</td>
                          <td className="whitespace-nowrap px-3 py-1.5">{r.portfolio && <span className={cn("flex items-center gap-1.5", clashes.has(r.row) && "font-bold text-[var(--d-maroon)]")}><Flag iso={findCountry(r.portfolio)?.iso} name={r.portfolio} size={16} />{r.portfolio}{clashes.has(r.row) && <AlertTriangle size={11} />}</span>}</td>
                        </>
                      ) : (
                        <td className="px-3 py-1.5">{r.committeePreference}</td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <CategoryAndNote category={category} note={note} onCategory={(c) => { setCategory(c); setNote(`${NOTE[c]} (sheet: ${file})`.slice(0, 500)); }} onNote={setNote} />
            {clashes.size > 0 && <p className="rounded-xl bg-[var(--d-maroon-soft)] px-3 py-2 text-xs text-[var(--d-maroon)]">Red rows repeat a country already given in the same committee. The first one gets the country; the repeats are added and placed in the committee, with the country left empty for you to pick.</p>}
            <p className="text-[11px] text-[var(--d-muted)]">Anyone whose email is already in this conference isn’t added twice. If they have no committee or country yet, the sheet’s allotment is filled in; an existing allotment is never changed.</p>
            <div className="flex justify-end">
              <button onClick={() => void save()} disabled={busy || note.trim().length < 3} className="d-btn d-btn-maroon" data-testid="roster-save">{busy ? <Spinner /> : <Plus size={14} />} Add {res.rows.length} delegates</button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

// ─── Sheet result ────────────────────────────────────────────────

interface SheetResult {
  created: number;
  skipped: { email: string; why: string }[];
  allotted: number;
  countries: number;
  issues: { row: number | null; name: string; why: string }[];
}

function SheetReport({ r, onDone }: { r: SheetResult; onDone: () => void }) {
  return (
    <div className="space-y-4" data-testid="sheet-report">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat icon={<UserPlus size={13} />} n={r.created} label="Added" />
        <Stat icon={<Users size={13} />} n={r.skipped.length} label="Already here" />
        <Stat icon={<CheckCircle2 size={13} />} n={r.allotted} label="Put in a committee" />
        <Stat icon={<Globe size={13} />} n={r.countries} label="Given a country" />
      </div>
      {r.issues.length > 0 && (
        <div>
          <div className="mb-2 flex items-center gap-1.5 text-sm font-extrabold text-[var(--d-maroon)]"><AlertTriangle size={14} /> {r.issues.length} {r.issues.length === 1 ? "row needs" : "rows need"} your review</div>
          <ul className="max-h-[40vh] divide-y divide-[var(--d-line)] overflow-y-auto rounded-xl border border-[var(--d-line)] text-xs" data-testid="sheet-issues">
            {r.issues.map((x, i) => (
              <li key={i} className="flex gap-3 px-3 py-2">
                <span className="w-14 shrink-0 font-mono text-[var(--d-muted)]">{x.row ? `Row ${x.row}` : ""}</span>
                <span className="min-w-0">{x.name && <b>{x.name}: </b>}{x.why}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[11px] text-[var(--d-muted)]">Fix these straight from the delegate list: pick the committee and country next to each name.</p>
        </div>
      )}
      <div className="flex justify-end"><button onClick={onDone} className="d-btn d-btn-ink" data-testid="sheet-done">Done</button></div>
    </div>
  );
}

// ─── Inline allotment ────────────────────────────────────────────


function PickButton({ refEl, onClick, disabled, busy, empty, children, testid, title }: { refEl: React.RefObject<HTMLButtonElement | null>; onClick: () => void; disabled?: boolean; busy?: boolean; empty?: boolean; children: React.ReactNode; testid?: string; title?: string }) {
  return (
    <button
      ref={refEl}
      type="button"
      onClick={onClick}
      disabled={disabled || busy}
      title={title}
      data-testid={testid}
      className={cn(
        "flex h-9 w-full min-w-0 items-center gap-2 rounded-xl border px-2 text-left text-xs transition disabled:cursor-not-allowed disabled:opacity-50",
        empty ? "border-dashed border-[var(--d-line)] text-[var(--d-muted)] hover:border-[var(--d-gold)]" : "border-[var(--d-line)] bg-[var(--d-paper)] font-bold hover:border-[var(--d-gold)]"
      )}
    >
      {busy ? <Spinner className="h-3.5 w-3.5" /> : null}
      <span className="flex min-w-0 flex-1 items-center gap-2">{children}</span>
      <ChevronDown size={13} className="shrink-0 text-[var(--d-muted)]" />
    </button>
  );
}

function CommitteePick({ p, committees, used, busy, onPick }: { p: Participant; committees: Committee[]; used: Map<string, number>; busy: boolean; onPick: (id: string | null) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const cur = committees.find((c) => c.id === p.committeeId);
  const blocked = p.eligibility !== "ELIGIBLE" && !p.committeeId;
  return (
    <>
      <PickButton refEl={ref} onClick={() => setOpen((o) => !o)} busy={busy} empty={!cur} disabled={blocked || !committees.length} testid={`pick-committee-${p.email}`} title={!committees.length ? "Add committees to this conference first" : blocked ? "Resolve the review first" : "Choose committee"}>
        {cur ? <><CommitteeIcon icon={committeeIcon(cur)} size={20} /><span className="truncate">{committeeShort(cur)}</span></> : <span className="truncate">{committees.length ? "Choose committee" : "No committees"}</span>}
      </PickButton>
      <Popover open={open} onClose={() => setOpen(false)} anchor={ref} side="bottom" align="start" className="!w-[260px] !p-1.5">
        <ul className="d-scroll max-h-72 overflow-y-auto" role="listbox">
          {committees.map((c) => {
            const n = used.get(c.id) ?? 0;
            const full = n >= c.capacity && c.id !== p.committeeId;
            return (
              <li key={c.id}>
                <button type="button" disabled={full} onClick={() => { setOpen(false); onPick(c.id); }} className={cn("flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-[var(--d-bg-2)] disabled:opacity-40", c.id === p.committeeId && "bg-[var(--d-gold-soft)]")}>
                  <CommitteeIcon icon={committeeIcon(c)} size={24} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold">{committeeShort(c)}</span>
                    {c.abbreviation && c.abbreviation !== c.name && <span className="block truncate text-[10px] text-[var(--d-muted)]">{c.name}</span>}
                  </span>
                  <span className={cn("shrink-0 font-mono text-[10px]", full ? "text-[var(--d-maroon)]" : "text-[var(--d-muted)]")}>{n}/{c.capacity}</span>
                  {c.id === p.committeeId && <Check size={13} className="shrink-0 text-[var(--d-gold-2)]" />}
                </button>
              </li>
            );
          })}
          {p.committeeId && (
            <li className="mt-1 border-t border-[var(--d-line)] pt-1">
              <button type="button" onClick={() => { setOpen(false); onPick(null); }} className="w-full rounded-lg px-2 py-1.5 text-left text-xs font-bold text-[var(--d-maroon)] hover:bg-[var(--d-maroon-soft)]">Remove from committee</button>
            </li>
          )}
        </ul>
      </Popover>
    </>
  );
}

function CountryPick({ p, committee, taken, busy, onPick }: { p: Participant; committee: Committee | null; taken: Map<string, string>; busy: boolean; onPick: (country: string | null) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hi, setHi] = useState(0);
  const ref = useRef<HTMLButtonElement>(null);
  const options = useMemo(() => {
    if (!committee) return [];
    // Any country can be given in any committee: the committee's own list
    // first, then every other country. A country is used once per committee,
    // but other committees can use it too.
    const seen = new Set<string>();
    const names: { name: string; listed: boolean }[] = [];
    for (const name of committee.portfolios) if (!seen.has(countryKey(name))) { seen.add(countryKey(name)); names.push({ name, listed: true }); }
    for (const c of COUNTRIES) if (!seen.has(countryKey(c.name))) { seen.add(countryKey(c.name)); names.push({ name: c.name, listed: false }); }
    return names.map(({ name, listed }) => {
      const holder = taken.get(`${committee.id}::${countryKey(name)}`);
      const mine = !!p.portfolio && countryKey(p.portfolio) === countryKey(name);
      return { name, listed, iso: findCountry(name)?.iso ?? null, holder: committee.uniquePortfolios && !mine ? holder : undefined, mine };
    });
  }, [committee, taken, p.portfolio]);
  const n = q.trim().toLowerCase();
  const list = n ? options.filter((o) => o.name.toLowerCase().includes(n) || (findCountry(n)?.name === o.name)) : options;
  const pick = (name: string | null) => {
    setOpen(false);
    setQ("");
    onPick(name);
  };
  return (
    <>
      <PickButton refEl={ref} onClick={() => { setOpen((o) => !o); setHi(0); }} busy={busy} empty={!p.portfolio} disabled={!committee} testid={`pick-country-${p.email}`} title={committee ? "Choose country" : "Choose a committee first"}>
        {p.portfolio ? <><Flag iso={findCountry(p.portfolio)?.iso} name={p.portfolio} size={20} /><span className="truncate">{p.portfolio}</span></> : <span className="truncate">{committee ? "Choose country" : "—"}</span>}
      </PickButton>
      <Popover open={open} onClose={() => { setOpen(false); setQ(""); }} anchor={ref} side="bottom" align="start" className="!w-[280px] !p-1.5">
        <input
          autoFocus
          value={q}
          onChange={(e) => { setQ(e.target.value); setHi(0); }}
          onKeyDown={(e) => {
            const free = list.filter((o) => !o.holder);
            if (e.key === "ArrowDown") { e.preventDefault(); setHi((h) => Math.min(h + 1, free.length - 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
            else if (e.key === "Enter" && free[hi]) { e.preventDefault(); pick(free[hi].name); }
          }}
          placeholder="Search country"
          className="d-input mb-1 !h-9 !text-sm"
          data-testid="country-search"
        />
        <ul className="d-scroll max-h-64 overflow-y-auto" role="listbox">
          {list.length === 0 && <li className="px-2 py-2 text-xs text-[var(--d-muted)]">No match.</li>}
          {(() => {
            let k = -1;
            const split = list.some((o) => o.listed) && list.some((o) => !o.listed);
            return list.slice(0, 300).map((o, i) => {
              if (!o.holder) k++;
              const active = !o.holder && k === hi;
              const head = split && (i === 0 || o.listed !== list[i - 1].listed);
              return (
                <li key={o.name}>
                  {head && <div className={cn("px-2 pb-1 text-[10px] font-bold uppercase tracking-wide text-[var(--d-muted)]", i > 0 && "mt-1 border-t border-[var(--d-line)] pt-2")}>{o.listed ? "This committee’s list" : "All other countries"}</div>}
                  <button type="button" disabled={!!o.holder} onClick={() => pick(o.name)} className={cn("flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-[var(--d-bg-2)] disabled:cursor-not-allowed disabled:opacity-45", o.mine && "bg-[var(--d-gold-soft)]", active && !o.mine && "bg-[var(--d-bg-2)]")}>
                    <Flag iso={o.iso} name={o.name} size={22} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{o.name}</span>
                      {o.holder && <span className="block truncate text-[10px] text-[var(--d-maroon)]">Taken by {o.holder}</span>}
                    </span>
                    {o.mine && <Check size={13} className="shrink-0 text-[var(--d-gold-2)]" />}
                  </button>
                </li>
              );
            });
          })()}
          {p.portfolio && (
            <li className="mt-1 border-t border-[var(--d-line)] pt-1">
              <button type="button" onClick={() => pick(null)} className="w-full rounded-lg px-2 py-1.5 text-left text-xs font-bold text-[var(--d-maroon)] hover:bg-[var(--d-maroon-soft)]">Clear country</button>
            </li>
          )}
        </ul>
      </Popover>
    </>
  );
}
