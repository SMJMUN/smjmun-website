"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowRight, Copy, Download, Link2, DoorOpen, Eye, Globe, Pencil, Plus, RefreshCw, Share2, Sparkles, Trash2, Users, Wand2, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { BUNDLES, COMMITTEES, P5, findCommittee, findCountry, searchCountries } from "@/lib/dais/countries";
import { CommitteeIcon, Flag, Modal, Spinner, Toggle } from "../_components/ui";
import { daisFetch, toast } from "../_lib/store";
import { openConsole } from "./open";
import { copyCode, shareEbCodes } from "./share";
import type { Committee, Dash, Post } from "./Conference";
import { committeeIcon, committeeShort, countryKey } from "./conference-shared";

interface Room {
  committeeId: string;
  code: string;
  chairPassword: string;
  phase: string;
  seats: number;
  named: number;
}
interface RoomOutcome {
  committeeId: string;
  short: string;
  code: string;
  chairPassword: string;
  created: boolean;
  seats: number;
  added: string[];
  removed: string[];
  updated: number;
  stale: string[];
  noCountry: string[];
}
const PHASE: Record<string, string> = { setup: "Not started", rollcall: "Roll call", live: "In session", ended: "Ended" };
const copy = (text: string, what: string) => {
  void navigator.clipboard?.writeText(text);
  toast(`${what} copied`);
};

interface AutoResult {
  allocated: number;
  noMatch: number;
  full: number;
  remaining: number;
}

const STATE: Record<string, [string, string]> = {
  OVERSUBSCRIBED: ["More asked than seats", "bg-[var(--d-maroon-soft)] text-[var(--d-maroon)]"],
  UNDERFILLED: ["Few asked for it", "bg-[var(--d-bg-2)] text-[var(--d-muted)]"],
  BALANCED: ["Demand fits", "bg-[var(--d-gold-soft)] text-[var(--d-gold-2)]"],
};

/** Step 3: the conference's committees, seats and the allotment tools. */
export function CommitteesView({ d, post, load, onShowDelegates }: { d: Dash; post: Post; load: () => Promise<void>; onShowDelegates: (committeeId: string | null) => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<Committee | "new" | null>(null);
  const [auto, setAuto] = useState<AutoResult | null>(null);
  const s = d.summary;
  const demand = useMemo(() => new Map(d.demand.map((x) => [x.committeeId, x])), [d.demand]);
  // Same pool as the Delegates view: everyone not removed, press aside.
  const inPool = d.participants.filter((p) => p.eligibility !== "EXCLUDED" && p.category !== "PRESS");
  const pool = inPool.length;
  const allotted = inPool.filter((p) => p.committeeId).length;
  const withCountry = inPool.filter((p) => p.committeeId && p.portfolio).length;
  const seats = d.committees.reduce((a, c) => a + c.capacity, 0);
  const router = useRouter();
  const [rooms, setRooms] = useState<Map<string, Room>>(new Map());
  const [roomReport, setRoomReport] = useState<RoomOutcome[] | null>(null);
  const roomsUrl = `/api/dais/org/conference/${d.conference.id}/rooms`;
  const loadRooms = useCallback(async () => {
    try {
      const r = await daisFetch<{ rooms: Room[] }>(roomsUrl);
      setRooms(new Map(r.rooms.map((x) => [x.committeeId, x])));
    } catch {
      /* not an organizer of this conference: no room tools */
    }
  }, [roomsUrl]);
  useEffect(() => {
    const t = setTimeout(() => void loadRooms(), 0);
    return () => clearTimeout(t);
  }, [loadRooms]);
  const withoutRoom = d.committees.filter((c) => !rooms.has(c.id));

  async function makeRooms(key: string, committeeIds?: string[]) {
    setBusy(key);
    try {
      const r = await daisFetch<{ results: RoomOutcome[] }>(roomsUrl, { method: "POST", json: { committeeIds } });
      const made = r.results.filter((x) => x.created).length;
      const changed = r.results.filter((x) => !x.created && (x.added.length || x.updated || x.removed.length)).length;
      toast([made ? `${made} room${made === 1 ? "" : "s"} created` : "", changed ? `${changed} updated` : "", !made && !changed ? "Rooms already up to date" : ""].filter(Boolean).join(" · "));
      setRoomReport(r.results);
      await loadRooms();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }
  async function consoleFor(code: string) {
    setBusy(`open-${code}`);
    try {
      await openConsole(code, router);
    } catch (e) {
      toast((e as Error).message, "error");
      setBusy(null);
    }
  }
  function codesSheet() {
    const lines = [["Committee", "Agenda", "Session code", "Chair code", "Delegations", "Join link"], ...d.committees.filter((c) => rooms.has(c.id)).map((c) => {
      const r = rooms.get(c.id)!;
      return [committeeShort(c), c.agenda ?? "", r.code, r.chairPassword, String(r.seats), `${location.origin}/chamber/join?code=${r.code}`];
    })].map((row) => row.map((x) => `"${String(x).replace(/"/g, '""')}"`).join(","));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
    a.download = `${d.conference.title.replace(/[^\w]+/g, "-").toLowerCase()}-committee-codes.csv`;
    a.click();
  }

  async function run<T>(key: string, json: unknown, done: (r: T) => void) {
    setBusy(key);
    try {
      const r = await post<T>(json);
      done(r);
      await load();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }

  const autoAllot = () =>
    run<AutoResult>("auto", { action: "autoAllocate" }, (r) => {
      setAuto(r);
      toast(r.allocated ? `${r.allocated} delegate${r.allocated === 1 ? "" : "s"} allotted by preference` : "Nobody new could be allotted by preference");
    });
  const sync = () => run<{ added: number }>("sync", { action: "syncCommittees" }, (r) => toast(r.added ? `${r.added} committee${r.added === 1 ? "" : "s"} added from the website` : "Already has every committee from the website"));
  const fill = (c: Committee) => run<{ assigned: number; unassigned: number }>(`fill-${c.id}`, { action: "autoPortfolios", committeeId: c.id }, (r) => toast(r.assigned ? `${r.assigned} countr${r.assigned === 1 ? "y" : "ies"} given in ${committeeShort(c)}${r.unassigned ? ` · ${r.unassigned} still without one (list ran out)` : ""}` : "No free country left on the list"));
  async function remove(c: Committee) {
    if (!confirm(`Delete ${committeeShort(c)}? This can't be undone.`)) return;
    await run(`del-${c.id}`, { action: "deleteCommittee", committeeId: c.id }, () => toast(`${committeeShort(c)} deleted`));
  }

  return (
    <div data-testid="committees-view">
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Box n={d.committees.length} label="Committees" sub={`${seats} seats in all`} />
        <Box n={allotted} label="Delegates allotted" sub={`of ${pool} in the pool`} />
        <Box n={s.unassigned} label="Still waiting" sub={s.unassigned ? "no committee yet" : "everyone is placed"} warn={s.unassigned > 0} onClick={s.unassigned ? () => onShowDelegates(null) : undefined} testid="stat-waiting" />
        <Box n={withCountry} label="Have a country" sub={s.missingPortfolio ? `${s.missingPortfolio} placed without one` : "all placed have one"} warn={s.missingPortfolio > 0} />
      </div>

      <div className="d-deck mb-4 flex flex-wrap items-center gap-3 !p-3">
        <div className="min-w-0 flex-1 text-sm">
          <b>Allot by preference.</b> <span className="text-[var(--d-muted)]">Everyone not yet placed goes to the committee they asked for, while it has seats. You can change anyone afterwards.</span>
        </div>
        <div className="d-tray max-w-full flex-wrap">
          <button onClick={() => void sync()} disabled={!!busy} className="d-btn d-btn-sm !rounded-[0.7rem] bg-[var(--d-paper)] text-[var(--d-ink)]" data-testid="sync-committees" title="Add the committees listed on the website">{busy === "sync" ? <Spinner /> : <RefreshCw size={13} />} From website</button>
          <button onClick={() => setEditing("new")} className="d-btn d-btn-sm !rounded-[0.7rem] bg-[var(--d-paper)] text-[var(--d-ink)]" data-testid="add-committee"><Plus size={13} /> Add committee</button>
          <button onClick={() => void autoAllot()} disabled={!!busy || !d.committees.length || !s.unassigned} className="d-btn d-btn-maroon d-btn-sm !rounded-[0.7rem]" data-testid="auto-allot">{busy === "auto" ? <Spinner /> : <Wand2 size={13} />} Auto allot</button>
        </div>
      </div>

      <div className="d-deck mb-4 flex flex-wrap items-center gap-3 !p-3" data-testid="rooms-bar">
        <div className="min-w-0 flex-1 text-sm">
          <b>Committee rooms.</b>{" "}
          <span className="text-[var(--d-muted)]">
            {rooms.size ? `${rooms.size} of ${d.committees.length} committees have a live room. ` : "Make a live room for each committee: its countries, delegate names, Executive Board and veto come from here. "}
            Changed the allotment later? Update the rooms to match it (seats already active in a live session are kept).
          </span>
        </div>
        <div className="d-tray max-w-full flex-wrap">
          {rooms.size > 0 && <button onClick={codesSheet} className="d-btn d-btn-sm !rounded-[0.7rem] bg-[var(--d-paper)] text-[var(--d-ink)]" data-testid="rooms-codes"><Download size={13} /> Codes sheet</button>}
          {rooms.size > 0 && <button onClick={() => void makeRooms("rooms-update", [...rooms.keys()])} disabled={!!busy} className="d-btn d-btn-sm !rounded-[0.7rem] bg-[var(--d-paper)] text-[var(--d-ink)]" data-testid="rooms-update">{busy === "rooms-update" ? <Spinner /> : <RefreshCw size={13} />} Update rooms</button>}
          <button onClick={() => void makeRooms("rooms-all", withoutRoom.map((c) => c.id))} disabled={!!busy || !withoutRoom.length} className="d-btn d-btn-ink d-btn-sm !rounded-[0.7rem]" data-testid="rooms-create">{busy === "rooms-all" ? <Spinner /> : <DoorOpen size={13} />} {withoutRoom.length ? `Create ${withoutRoom.length} room${withoutRoom.length === 1 ? "" : "s"}` : "All rooms made"}</button>
        </div>
      </div>

      {roomReport && <RoomReport list={roomReport} onClose={() => setRoomReport(null)} />}

      {auto && (
        <div className="d-deck mb-4 !p-4 text-sm" data-testid="auto-report">
          <div className="flex items-start justify-between gap-3">
            <div>
              <b>{auto.allocated} placed by preference.</b>{" "}
              {auto.remaining > 0 ? <span>{auto.remaining} still waiting: </span> : <span>Everyone with a matching preference is placed.</span>}
              {auto.remaining > 0 && (
                <span className="text-[var(--d-muted)]">
                  {[auto.full ? `${auto.full} asked for a committee that's full` : "", auto.noMatch ? `${auto.noMatch} gave no preference or one that isn't a committee here` : ""].filter(Boolean).join(", ")}.
                </span>
              )}
              {s.unmatchedPreferences.length > 0 && (
                <div className="mt-1 text-xs text-[var(--d-muted)]">
                  Preferences with no committee: {s.unmatchedPreferences.map((u) => `${u.preference} (${u.count})`).join(", ")}. Add that committee, or place these delegates by hand.
                </div>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {auto.remaining > 0 && <button onClick={() => onShowDelegates(null)} className="text-xs font-bold text-[var(--d-maroon)] underline">Place by hand</button>}
              <button onClick={() => setAuto(null)} aria-label="Hide" className="text-[var(--d-muted)]"><X size={14} /></button>
            </div>
          </div>
        </div>
      )}

      {d.committees.length === 0 ? (
        <div className="d-deck p-10 text-center">
          <p className="text-sm text-[var(--d-muted)]">No committees in this conference yet. Bring them in from the website, or add them here.</p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <button onClick={() => void sync()} disabled={!!busy} className="d-btn d-btn-ghost">{busy === "sync" ? <Spinner /> : <RefreshCw size={14} />} From website</button>
            <button onClick={() => setEditing("new")} className="d-btn d-btn-maroon"><Plus size={14} /> Add committee</button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {d.committees.map((c) => {
            const members = d.participants.filter((p) => p.committeeId === c.id);
            const given = members.filter((p) => p.portfolio).length;
            const dm = demand.get(c.id);
            const pct = c.capacity ? Math.min(100, (members.length / c.capacity) * 100) : 0;
            const taken = new Set(members.map((p) => p.portfolio && countryKey(p.portfolio)).filter(Boolean) as string[]);
            const left = c.portfolios.filter((x) => !taken.has(countryKey(x)));
            const [stateLabel, stateCls] = STATE[dm?.state ?? "BALANCED"];
            return (
              <div key={c.id} className="d-deck flex min-w-0 flex-col !p-4" data-testid={`committee-${committeeShort(c)}`}>
                <div className="flex items-start gap-3">
                  <CommitteeIcon icon={committeeIcon(c)} size={40} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-base font-extrabold">{committeeShort(c)}</div>
                    <div className="truncate text-xs text-[var(--d-muted)]">{c.abbreviation && c.abbreviation !== c.name ? c.name : ""}</div>
                    <div className="truncate text-xs text-[var(--d-muted)]">{c.agenda || "No agenda yet"}</div>
                  </div>
                  <div className="d-tray shrink-0">
                    <button onClick={() => setEditing(c)} className="d-tool d-tool-sm !px-2" aria-label={`Edit ${committeeShort(c)}`} title="Edit" data-testid={`edit-${committeeShort(c)}`}><Pencil size={12} /></button>
                    <button onClick={() => void remove(c)} disabled={!!busy || members.length > 0} className="d-tool d-tool-sm !px-2 !text-[var(--d-maroon)]" aria-label={`Delete ${committeeShort(c)}`} title={members.length ? "Move its delegates out first" : "Delete"}>{busy === `del-${c.id}` ? <Spinner className="h-3 w-3" /> : <Trash2 size={12} />}</button>
                  </div>
                </div>

                <div className="mt-3">
                  <div className="flex items-baseline justify-between text-xs">
                    <span><b className="text-base font-black">{members.length}</b><span className="text-[var(--d-muted)]"> / {c.capacity} seats</span></span>
                    <span className={cn("rounded-full px-2 py-0.5 text-[9px] font-bold uppercase", stateCls)} title={`${dm?.preferred ?? 0} delegates put this as their preference`}>{dm?.preferred ?? 0} asked · {stateLabel}</span>
                  </div>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[var(--d-bg-2)]"><div className={cn("h-full rounded-full", pct >= 100 ? "bg-[var(--d-maroon)]" : "bg-[var(--d-gold)]")} style={{ width: `${pct}%` }} /></div>
                </div>

                <div className="mt-3 flex items-center gap-2 text-xs">
                  <Globe size={12} className="shrink-0 text-[var(--d-muted)]" />
                  <span className="min-w-0 flex-1 truncate">
                    {given} of {members.length} have a country
                    {c.portfolios.length ? <span className="text-[var(--d-muted)]"> · {left.length} of {c.portfolios.length} on the list free</span> : <span className="text-[var(--d-muted)]"> · any country</span>}
                  </span>
                </div>
                <div className="mt-1.5 flex h-[18px] items-center gap-1 overflow-hidden" title={left.join(", ")}>
                  {c.portfolios.length > 0 && left.slice(0, 12).map((x) => <Flag key={x} iso={findCountry(x)?.iso} name={x} size={18} />)}
                  {c.portfolios.length > 0 && left.length > 12 && <span className="text-[10px] font-bold text-[var(--d-muted)]">+{left.length - 12}</span>}
                </div>

                {(() => {
                  const r = rooms.get(c.id);
                  if (!r) {
                    return (
                      <button onClick={() => void makeRooms(`room-${c.id}`, [c.id])} disabled={!!busy} className="mt-3 flex items-center justify-center gap-1.5 rounded-xl border border-dashed border-[var(--d-line)] py-2 text-xs font-bold text-[var(--d-ink)] transition hover:border-[var(--d-gold)]" data-testid={`room-create-${committeeShort(c)}`}>
                        {busy === `room-${c.id}` ? <Spinner className="h-3 w-3" /> : <DoorOpen size={13} />} Create the live room
                      </button>
                    );
                  }
                  return (
                    <div className="mt-3 rounded-xl bg-[var(--d-side)] px-3 py-2 text-white" data-testid={`room-${committeeShort(c)}`}>
                      <div className="flex flex-wrap items-center gap-2">
                        <button onClick={() => copyCode(r.code, "session")} className="flex h-6 items-center gap-1.5 rounded-md bg-white/10 px-2 font-mono text-xs font-bold leading-none tracking-[0.15em]" title="Session code (delegates) · copy"><span className="text-[8px] font-sans tracking-wider opacity-60">CODE</span>{r.code}<Copy size={10} className="shrink-0 opacity-60" /></button>
                        <button onClick={() => copyCode(r.chairPassword, "chair")} className="flex h-6 items-center gap-1.5 rounded-md border border-white/20 px-2 font-mono text-xs font-bold leading-none tracking-[0.15em]" title="Chair code (Executive Board) · copy"><span className="text-[8px] font-sans tracking-wider opacity-60">CHAIR</span>{r.chairPassword}<Copy size={10} className="shrink-0 opacity-60" /></button>
                        <span className="ml-auto text-[10px] font-bold uppercase text-[var(--d-side-muted)]">{PHASE[r.phase] ?? r.phase}</span>
                      </div>
                      <div className="mt-1 text-[11px] text-[var(--d-side-muted)]">{r.seats} delegation{r.seats === 1 ? "" : "s"} · {r.named} with a delegate’s name</div>
                      {r.named < given ? (
                        <div className="mt-1 flex items-center gap-1 text-[11px] font-bold text-[#ffb4a8]" data-testid={`room-stale-${committeeShort(c)}`}><AlertTriangle size={11} /> {given - r.named} allotted delegate{given - r.named === 1 ? " isn’t" : "s aren’t"} in the room yet. Press Update.</div>
                      ) : given > 0 && r.seats > given ? (
                        <div className="mt-1 flex items-center gap-1 text-[11px] font-bold text-[#ffb4a8]" data-testid={`room-extra-${committeeShort(c)}`}><AlertTriangle size={11} /> {r.seats - given} extra delegation{r.seats - given === 1 ? "" : "s"} in the room. Press Update.</div>
                      ) : null}
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        <a href={`/chamber/org/${r.code}`} className="flex items-center gap-1 rounded-lg bg-white/10 px-2 py-1 text-[11px] font-bold hover:bg-white/20"><Eye size={11} /> Monitor</a>
                        <button onClick={() => void consoleFor(r.code)} disabled={!!busy} className="flex items-center gap-1 rounded-lg bg-white/10 px-2 py-1 text-[11px] font-bold hover:bg-white/20">{busy === `open-${r.code}` ? <Spinner className="h-3 w-3" /> : <ArrowRight size={11} />} Console</button>
                        <button onClick={() => void makeRooms(`room-${c.id}`, [c.id])} disabled={!!busy} className="flex items-center gap-1 rounded-lg bg-white/10 px-2 py-1 text-[11px] font-bold hover:bg-white/20" data-testid={`room-update-${committeeShort(c)}`} title="Bring in the latest allotment">{busy === `room-${c.id}` ? <Spinner className="h-3 w-3" /> : <RefreshCw size={11} />} Update</button>
                        <button onClick={() => copy(`${location.origin}/chamber/join?code=${r.code}&as=chair`, "Chair link")} className="flex items-center gap-1 rounded-lg bg-white/10 px-2 py-1 text-[11px] font-bold hover:bg-white/20" title="Link that opens the chair sign-in for this room (they still need the chair code)" data-testid={`chair-link-${committeeShort(c)}`}><Link2 size={11} /> Chair link</button>
                        <button onClick={() => void shareEbCodes({ short: committeeShort(c), code: r.code, chairPassword: r.chairPassword })} className="flex items-center gap-1 rounded-lg bg-white/10 px-2 py-1 text-[11px] font-bold hover:bg-white/20" title="Send both codes to this committee's Executive Board (WhatsApp)" data-testid={`share-${committeeShort(c)}`}><Share2 size={11} /> Share with EB</button>
                      </div>
                    </div>
                  );
                })()}

                <div className="mt-auto flex flex-wrap items-center gap-2 pt-3">
                  <button onClick={() => onShowDelegates(c.id)} className="d-tool d-tool-sm !px-2.5" data-testid={`show-${committeeShort(c)}`}><Users size={12} /> Delegates</button>
                  {c.portfolios.length > 0 && members.length > given && (
                    <button onClick={() => void fill(c)} disabled={!!busy || !left.length} className="d-tool d-tool-sm !px-2.5" data-testid={`fill-${committeeShort(c)}`} title="Give the free countries on the list to everyone here without one">
                      {busy === `fill-${c.id}` ? <Spinner className="h-3 w-3" /> : <Sparkles size={12} />} Fill {members.length - given} countr{members.length - given === 1 ? "y" : "ies"}
                    </button>
                  )}
                  {c.vetoPortfolios.length > 0 && <span className="ml-auto rounded-full bg-[var(--d-ink)] px-2 py-0.5 text-[9px] font-bold uppercase text-white">Veto · {c.vetoPortfolios.length}</span>}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {editing && <CommitteeForm key={editing === "new" ? "new" : editing.id} committee={editing === "new" ? null : editing} members={editing === "new" ? 0 : d.participants.filter((p) => p.committeeId === editing.id).length} post={post} onClose={() => setEditing(null)} onSaved={load} />}
    </div>
  );
}

function Box({ n, label, sub, warn, onClick, testid }: { n: number; label: string; sub?: string; warn?: boolean; onClick?: () => void; testid?: string }) {
  const body = (
    <>
      <div className={cn("text-[10px] font-bold uppercase tracking-wider text-[var(--d-muted)]", warn && "text-[var(--d-maroon)]")}>{label}</div>
      <div className="mt-1 text-2xl font-black">{n}</div>
      {sub && <div className="flex items-center gap-1 text-[11px] text-[var(--d-muted)]">{sub}{onClick && <ArrowRight size={11} />}</div>}
    </>
  );
  const cls = cn("d-deck !p-4 text-left", warn && "!border-[var(--d-maroon)]");
  return onClick ? <button onClick={onClick} className={cn(cls, "transition hover:border-[var(--d-gold)]")} data-testid={testid}>{body}</button> : <div className={cls} data-testid={testid}>{body}</div>;
}

// ─── Add / edit a committee ──────────────────────────────────────

const P5KEYS = new Set(P5.map((x) => countryKey(x)));
const canon = (x: string) => findCountry(x)?.name ?? x.trim();

function CommitteeForm({ committee, members, post, onClose, onSaved }: { committee: Committee | null; members: number; post: Post; onClose: () => void; onSaved: () => Promise<void> }) {
  const [name, setName] = useState(committee?.name ?? "");
  const [short, setShort] = useState(committee?.abbreviation ?? "");
  const [agenda, setAgenda] = useState(committee?.agenda ?? "");
  const [capacity, setCapacity] = useState(committee?.capacity ?? 20);
  const [list, setList] = useState<string[]>(committee?.portfolios ?? []);
  const [fixed, setFixed] = useState(!!committee?.portfolios.length);
  const [unique, setUnique] = useState(committee?.uniquePortfolios ?? true);
  const [veto, setVeto] = useState(!!committee?.vetoPortfolios.length);
  const [q, setQ] = useState("");
  const [preset, setPreset] = useState("");
  const [busy, setBusy] = useState(false);
  const keys = new Set(list.map(countryKey));
  const hasP5 = list.some((x) => P5KEYS.has(countryKey(x)));
  const matches = q.trim() ? searchCountries(q, new Set(list.map(canon)), 6) : [];
  const presetHits = preset.trim()
    ? COMMITTEES.filter((p) => [p.short, p.full, ...(p.aliases ?? [])].some((x) => x.toLowerCase().includes(preset.trim().toLowerCase()))).slice(0, 6)
    : [];

  function applyPreset(short: string) {
    const p = findCommittee(short);
    if (!p) return;
    setShort(p.short);
    setName(p.full);
    setPreset("");
    const b = p.bundle ? BUNDLES.find((x) => x.key === p.bundle) : null;
    if (b) {
      const names = b.members.map(canon);
      setList(names);
      setFixed(true);
      setCapacity(names.length);
      setVeto(p.short === "UNSC");
    }
  }
  function add(names: string[]) {
    const next = [...list];
    const k = new Set(next.map(countryKey));
    for (const n of names.map(canon)) if (!k.has(countryKey(n))) {
      next.push(n);
      k.add(countryKey(n));
    }
    setList(next);
    setFixed(true);
    if (unique && capacity < next.length && !committee) setCapacity(next.length);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const portfolios = fixed ? list : [];
    setBusy(true);
    try {
      const r = await post<{ warnings?: string[] }>({
        action: "saveCommittee",
        committeeId: committee?.id ?? null,
        committee: {
          name: name.trim() || short.trim(),
          abbreviation: short.trim() || null,
          agenda: agenda.trim() || null,
          capacity,
          portfolios,
          uniquePortfolios: unique,
          vetoPortfolios: veto ? portfolios.filter((x) => P5KEYS.has(countryKey(x))) : [],
          defaultSpeakingTimeSec: committee?.defaultSpeakingTimeSec ?? 90,
          substantiveAbstain: committee?.substantiveAbstain ?? true,
        },
      });
      toast(committee ? "Committee saved" : `${short || name} added`);
      for (const w of r.warnings ?? []) toast(w, "error");
      await onSaved();
      onClose();
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={committee ? `Edit ${committee.abbreviation || committee.name}` : "Add a committee"} wide>
      <form onSubmit={(e) => void save(e)} className="grid gap-5 p-5 lg:grid-cols-2" data-testid="committee-form">
        <div className="space-y-3">
          {!committee && (
            <div className="relative">
              <label className="d-label" htmlFor="cp">Start from a common committee</label>
              <input id="cp" className="d-input" value={preset} onChange={(e) => setPreset(e.target.value)} placeholder="UNSC, WHO, DISEC, Lok Sabha…" autoComplete="off" data-testid="preset-input"
                onKeyDown={(e) => { if (e.key === "Enter" && presetHits[0]) { e.preventDefault(); applyPreset(presetHits[0].short); } }} />
              {presetHits.length > 0 && (
                <ul className="absolute left-0 right-0 top-full z-10 mt-1 rounded-xl border border-[var(--d-line)] bg-[var(--d-bg)] p-1 shadow-xl">
                  {presetHits.map((p) => (
                    <li key={p.short}>
                      <button type="button" onClick={() => applyPreset(p.short)} className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-[var(--d-paper)]">
                        <CommitteeIcon icon={p.icon} size={24} />
                        <span className="min-w-0"><span className="block text-sm font-bold">{p.short}</span><span className="block truncate text-[11px] text-[var(--d-muted)]">{p.full}{p.bundle ? " · countries filled in" : ""}</span></span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <div className="grid grid-cols-[1fr_2fr] gap-3">
            <div><label className="d-label" htmlFor="cs">Short name</label><input id="cs" className="d-input" value={short} onChange={(e) => setShort(e.target.value)} placeholder="UNSC" maxLength={20} data-testid="committee-short" /></div>
            <div><label className="d-label" htmlFor="cn">Full name</label><input id="cn" className="d-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="United Nations Security Council" maxLength={120} /></div>
          </div>
          <div><label className="d-label" htmlFor="ca">Agenda</label><textarea id="ca" className="d-input min-h-[70px] py-2" value={agenda} onChange={(e) => setAgenda(e.target.value)} maxLength={2000} placeholder="e.g. The situation in Haiti" /></div>
          <div className="flex items-end gap-3">
            <div className="w-28"><label className="d-label" htmlFor="cc">Seats</label><input id="cc" type="number" min={Math.max(1, members)} max={1000} className="d-input" value={capacity} onChange={(e) => setCapacity(Math.max(1, Number(e.target.value) || 1))} data-testid="committee-seats" /></div>
            <p className="pb-2 text-[11px] text-[var(--d-muted)]">{members ? `${members} already placed here, so not fewer than that.` : "How many delegates this committee takes."}</p>
          </div>
          <label className="flex items-center justify-between gap-3 rounded-xl bg-[var(--d-paper)] px-3 py-2.5 text-sm">
            <span><b>Each country only once</b><span className="block text-[11px] text-[var(--d-muted)]">Usual for MUN. Turn off for double delegations.</span></span>
            <Toggle on={unique} onChange={setUnique} label="Each country only once" />
          </label>
        </div>

        <div className="flex min-w-0 flex-col">
          <div className="mb-2 flex items-center justify-between gap-3">
            <span className="d-label !mb-0">Countries</span>
            <div className="d-tray">
              <button type="button" onClick={() => setFixed(false)} className={cn("d-tool d-tool-sm !px-3", !fixed && "!bg-[var(--d-ink)] !text-white")} data-testid="any-country">Any country</button>
              <button type="button" onClick={() => setFixed(true)} className={cn("d-tool d-tool-sm !px-3", fixed && "!bg-[var(--d-ink)] !text-white")} data-testid="fixed-list">Fixed list</button>
            </div>
          </div>
          {!fixed ? (
            <p className="rounded-xl bg-[var(--d-paper)] px-3 py-3 text-xs text-[var(--d-muted)]">The Secretariat General can give any country to a delegate here. Pick “Fixed list” to set this committee’s own countries: they show first when choosing, and “Fill” hands them out automatically. Any other country can still be chosen.</p>
          ) : (
            <>
              <div className="relative">
                <input className="d-input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Add a country" autoComplete="off" data-testid="country-add"
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (matches[0]) { add([matches[0].name]); setQ(""); } } }} />
                {matches.length > 0 && (
                  <ul className="absolute left-0 right-0 top-full z-10 mt-1 rounded-xl border border-[var(--d-line)] bg-[var(--d-bg)] p-1 shadow-xl">
                    {matches.map((m) => (
                      <li key={m.name}><button type="button" onClick={() => { add([m.name]); setQ(""); }} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-[var(--d-paper)]"><Flag iso={m.iso} name={m.name} size={20} />{m.name}</button></li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="mt-2 flex flex-wrap gap-1">
                <span className="self-center text-[10px] font-bold uppercase text-[var(--d-muted)]">Add group:</span>
                {BUNDLES.map((b) => <button type="button" key={b.key} onClick={() => add(b.members)} className="rounded-full border border-[var(--d-line)] px-2 py-0.5 text-[11px] font-bold hover:border-[var(--d-gold)]">{b.label}</button>)}
              </div>
              <div className="d-scroll mt-2 max-h-56 min-h-[80px] overflow-y-auto rounded-xl border border-[var(--d-line)] p-2" data-testid="country-list">
                {list.length === 0 ? <p className="p-2 text-xs text-[var(--d-muted)]">No countries yet.</p> : (
                  <div className="flex flex-wrap gap-1.5">
                    {list.map((x) => (
                      <span key={x} className="flex items-center gap-1.5 rounded-full bg-[var(--d-paper)] py-0.5 pl-0.5 pr-1.5 text-xs font-semibold">
                        <Flag iso={findCountry(x)?.iso} name={x} size={18} />{x}
                        {veto && P5KEYS.has(countryKey(x)) && <span className="rounded bg-[var(--d-ink)] px-1 text-[8px] font-bold text-white">VETO</span>}
                        <button type="button" onClick={() => setList(list.filter((y) => y !== x))} aria-label={`Remove ${x}`} className="text-[var(--d-muted)] hover:text-[var(--d-maroon)]"><X size={11} /></button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <div className="mt-2 flex items-center justify-between text-[11px] text-[var(--d-muted)]">
                <span>{list.length} countr{list.length === 1 ? "y" : "ies"}{unique && list.length < capacity ? ` · fewer than the ${capacity} seats, so ${capacity - list.length} can't get a country` : ""}</span>
                {list.length > 0 && <button type="button" onClick={() => setList([])} className="font-bold underline">Clear</button>}
              </div>
              {hasP5 && (
                <label className="mt-3 flex items-center justify-between gap-3 rounded-xl bg-[var(--d-paper)] px-3 py-2.5 text-sm">
                  <span><b>P5 hold a veto</b><span className="block text-[11px] text-[var(--d-muted)]">China, France, Russia, UK and US can block a substantive vote.</span></span>
                  <Toggle on={veto} onChange={setVeto} label="P5 veto" />
                </label>
              )}
              {keys.size !== list.length && <p className="mt-2 flex items-center gap-1 text-[11px] text-[var(--d-maroon)]"><AlertTriangle size={11} /> The list has the same country twice.</p>}
            </>
          )}
          <div className="mt-auto flex justify-end gap-2 pt-5">
            <button type="button" onClick={onClose} className="d-btn d-btn-ghost">Cancel</button>
            <button className="d-btn d-btn-maroon" disabled={busy || !(name.trim() || short.trim())} data-testid="committee-save">{busy ? <Spinner /> : null} {committee ? "Save" : "Add committee"}</button>
          </div>
        </div>
      </form>
    </Modal>
  );
}

function RoomReport({ list, onClose }: { list: RoomOutcome[]; onClose: () => void }) {
  return (
    <div className="d-deck mb-4 !p-4 text-sm" data-testid="room-report">
      <div className="mb-2 flex items-center justify-between">
        <b>Rooms</b>
        <button onClick={onClose} aria-label="Hide" className="text-[var(--d-muted)]"><X size={14} /></button>
      </div>
      <ul className="divide-y divide-[var(--d-line)]">
        {list.map((r) => (
          <li key={r.committeeId} className="py-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <b className="text-sm">{r.short}</b>
              <span className="font-mono font-bold tracking-wider">{r.code}</span>
              <span className={cn("rounded-full px-2 py-0.5 text-[9px] font-bold uppercase", r.created ? "bg-[var(--d-gold-soft)] text-[var(--d-gold-2)]" : "bg-[var(--d-bg-2)] text-[var(--d-muted)]")}>{r.created ? `Created · ${r.seats} delegations` : r.added.length || r.updated || r.removed.length ? "Updated" : "Up to date"}</span>
            </div>
            {!r.created && r.added.length > 0 && <div className="mt-0.5">Added: {r.added.join(", ")}</div>}
            {!r.created && r.removed.length > 0 && <div className="mt-0.5">Removed (not in allotment): {r.removed.join(", ")}</div>}
            {!r.created && r.updated > 0 && <div className="mt-0.5">{r.updated} delegate name{r.updated === 1 ? "" : "s"} / school{r.updated === 1 ? "" : "s"} refreshed</div>}
            {r.stale.length > 0 && <div className="mt-0.5 text-[var(--d-maroon)]">In the room, but no delegate here holds it: {r.stale.join(", ")}. Left in place; the chair can remove it in Setup.</div>}
            {r.noCountry.length > 0 && <div className="mt-0.5 text-[var(--d-maroon)]">No country yet, so no seat: {r.noCountry.join(", ")}.</div>}
          </li>
        ))}
      </ul>
    </div>
  );
}
