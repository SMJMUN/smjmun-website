"use client";

import { useRef, useState } from "react";
import { CheckCircle2, ChevronDown, Copy, Download, FileSpreadsheet, Plus, Share2, Trash2, Upload, Users, Wand2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { COMMITTEES, findCommittee, findCountry } from "@/lib/dais/countries";
import { CommitteeIcon, Flag, Spinner } from "../_components/ui";
import { daisFetch, toast } from "../_lib/store";
import { readSheet } from "../_lib/sheet";
import { ALLOT_TEMPLATE, mapAllotment, type AllotCommittee } from "../_lib/allot";
import { copyCode, shareEbCodes } from "./share";

interface EbMember {
  key: string;
  role: string;
  name: string;
}
interface Row extends AllotCommittee {
  key: string;
  /** Executive Board: one entry per member, with their position */
  eb: EbMember[];
  open?: boolean;
}
interface Created {
  short: string;
  code: string;
  chairPassword: string;
  seats: number;
}

const QUICK = ["UNSC", "UNGA", "DISEC", "UNHRC", "WHO", "ECOSOC", "UNEP", "UNICEF", "CSW", "AIPPM", "Lok Sabha", "IPC"];
let n = 0;
const blank = (short = ""): Row => ({ key: `r${++n}`, short, topic: "", chairs: [], eb: [], seats: [] });
const EB_ROLES = ["Chairperson", "Co-Chairperson", "Vice-Chairperson", "Rapporteur", "Director"];
const member = (role = "", name = ""): EbMember => ({ key: `m${++n}`, role, name });
/** sheet chairs come as bare names: keep them, the organizer picks the positions */
const fromNames = (names: string[]) => names.slice(0, 12).map((x) => member("", x));
const ebPayload = (eb: EbMember[]) => eb.filter((m) => m.name.trim()).slice(0, 12).map((m) => ({ name: m.name.trim(), ...(m.role ? { role: m.role } : {}) }));
const sameCommittee = (a: string, b: string) => {
  const pa = findCommittee(a)?.short ?? a.trim().toLowerCase();
  const pb = findCommittee(b)?.short ?? b.trim().toLowerCase();
  return pa.toLowerCase() === pb.toLowerCase();
};

export function SetupWizard({
  onDone,
  onCreatedConference,
  onOpenConference,
}: {
  onDone: () => void;
  onCreatedConference?: (conferenceId: string, title: string) => void;
  onOpenConference?: () => void;
}) {
  const [event, setEvent] = useState("");
  const [rows, setRows] = useState<Row[]>([blank()]);
  const [sheet, setSheet] = useState<{ name: string; rows: number; skipped: { row: number; why: string }[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<Created[] | null>(null);
  const [createdConfId, setCreatedConfId] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const valid = rows.filter((r) => r.short.trim());
  const delegates = valid.reduce((a, r) => a + r.seats.length, 0);
  const patch = (key: string, p: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...p } : r)));

  function addQuick(short: string) {
    setRows((rs) => {
      if (rs.some((r) => r.short && sameCommittee(r.short, short))) return rs;
      const empty = rs.find((r) => !r.short.trim() && !r.seats.length);
      return empty ? rs.map((r) => (r === empty ? { ...r, short } : r)) : [...rs, blank(short)];
    });
  }

  async function onFile(f: File) {
    try {
      const grid = await readSheet(f);
      const res = mapAllotment(grid);
      if (!res.committees.length) throw new Error("No delegates found in that sheet.");
      setRows((rs) => {
        const out = rs.filter((r) => r.short.trim() || r.seats.length).map((r) => ({ ...r }));
        for (const c of res.committees) {
          const hit = out.find((r) => sameCommittee(r.short, c.short));
          if (hit) {
            hit.seats = c.seats;
            if (c.topic && !hit.topic) hit.topic = c.topic;
            if (c.chairs.length && !hit.eb.some((m) => m.name.trim())) hit.eb = fromNames(c.chairs);
          } else out.push({ ...blank(c.short), topic: c.topic, eb: fromNames(c.chairs), seats: c.seats });
        }
        return out.length ? out : [blank()];
      });
      setSheet({ name: f.name, rows: res.rows, skipped: res.skipped });
      toast(`${res.rows} delegates across ${res.committees.length} committees`);
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  function template() {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([ALLOT_TEMPLATE], { type: "text/csv" }));
    a.download = "smj-chamber-allotment-template.csv";
    a.click();
  }

  async function create() {
    const bad = valid.find((r) => valid.filter((x) => sameCommittee(x.short, r.short)).length > 1);
    if (bad) return toast(`${bad.short} is listed twice.`, "error");
    setBusy(true);
    try {
      const r = await daisFetch<{ created: Created[]; conferenceId?: string | null }>("/api/dais/org/bulk", {
        method: "POST",
        json: { event: event.trim(), committees: valid.map((x) => ({ short: x.short.trim(), topic: x.topic.trim(), chairs: ebPayload(x.eb), seats: x.seats })) },
      });
      setCreated(r.created);
      if (r.conferenceId) {
        setCreatedConfId(r.conferenceId);
        onCreatedConference?.(r.conferenceId, event.trim());
      }
      toast(`Created ${r.created.length} committees`);
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  function exportCodes() {
    if (!created) return;
    const lines = ["Committee,Session code,Chair code,Delegations,Join link", ...created.map((c) => [c.short, c.code, c.chairPassword, c.seats, `${location.origin}/chamber/join?code=${c.code}`].map((x) => `"${String(x).replace(/"/g, '""')}"`).join(","))];
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
    a.download = `${(event || "committee").replace(/\W+/g, "-").toLowerCase()}-codes.csv`;
    a.click();
  }

  if (created) {
    return (
      <section className="mx-auto max-w-3xl" data-testid="setup-done">
        <div className="d-deck p-6">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="text-[var(--d-gold-2)]" size={28} />
            <div>
              <h1 className="text-2xl font-extrabold tracking-tight">{created.length} committees are ready</h1>
              <p className="text-sm text-[var(--d-muted)]">Give each Executive Board their session code and chair code. Chairs join at <b>/chamber</b> → Session code → Chair.</p>
            </div>
          </div>
          <ul className="mt-5 divide-y divide-[var(--d-line)] overflow-hidden rounded-2xl border border-[var(--d-line)]">
            {created.map((c) => (
              <li key={c.code} className="flex flex-wrap items-center gap-3 bg-[var(--d-bg)] px-4 py-3" data-testid={`created-${c.short}`}>
                <CommitteeIcon icon={findCommittee(c.short)?.icon ?? "un"} size={30} />
                <span className="min-w-[100px] flex-1 font-extrabold">{c.short}<span className="ml-2 text-xs font-medium text-[var(--d-muted)]">{c.seats} delegations</span></span>
                <div className="d-tray">
                  <button onClick={() => copyCode(c.code, "session")} className="d-tool d-tool-sm !px-2.5 font-mono" data-code={c.code} title="Session code: delegates and chairs enter this first"><span className="font-sans text-[9px] font-bold uppercase opacity-60">Session</span> {c.code} <Copy size={11} /></button>
                  <button onClick={() => copyCode(c.chairPassword, "chair")} className="d-tool d-tool-sm !px-2.5 font-mono" data-chair={c.chairPassword} title="Chair code: only for this committee's Executive Board"><span className="font-sans text-[9px] font-bold uppercase opacity-60">Chair</span> {c.chairPassword} <Copy size={11} /></button>
                  <button onClick={() => void shareEbCodes({ short: c.short, code: c.code, chairPassword: c.chairPassword, event })} className="d-tool d-tool-sm !px-2.5" title="Send both codes to this committee's Executive Board (WhatsApp)" data-testid={`share-${c.short}`}><Share2 size={12} /> Share</button>
                </div>
              </li>
            ))}
          </ul>
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <button onClick={exportCodes} className="d-btn d-btn-ghost"><Download size={14} /> Download codes sheet</button>
            {createdConfId && onOpenConference && (
              <button onClick={onOpenConference} className="d-btn d-btn-ink" data-testid="setup-open-conference">Open conference</button>
            )}
            <button onClick={onDone} className="d-btn d-btn-maroon" data-testid="setup-finish">Go to committees</button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section data-testid="setup">
      <div className="mb-5">
        <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-[var(--d-gold-2)]">Set up conference</p>
        <h1 className="mt-1 text-3xl font-extrabold tracking-tight">All your committees, in one go</h1>
        <p className="mt-1 max-w-2xl text-sm text-[var(--d-muted)]">Name the conference, list the committees, and upload the allotment sheet. Every committee room is created with its agenda, Executive Board and delegates (country, student and school) already in place.</p>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-4">
          {/* step 1 */}
          <div className="d-deck p-5">
            <Step n={1} title="Conference" />
            <input className="d-input mt-3" value={event} onChange={(e) => setEvent(e.target.value)} placeholder="e.g. SMJMUN New Delhi 2027" aria-label="Conference name" data-testid="event-name" maxLength={80} />
          </div>

          {/* step 2 */}
          <div className="d-deck p-5">
            <Step n={2} title="Committees" sub={`${valid.length} committee${valid.length === 1 ? "" : "s"}`} />
            <div className="mt-3 flex flex-wrap gap-1.5">
              {QUICK.map((q) => {
                const on = rows.some((r) => r.short && sameCommittee(r.short, q));
                return (
                  <button key={q} onClick={() => addQuick(q)} disabled={on} className={cn("rounded-full border px-2.5 py-1 text-[11px] font-bold transition", on ? "border-[var(--d-ink)] bg-[var(--d-ink)] text-white" : "border-[var(--d-line)] bg-[var(--d-paper)] hover:border-[var(--d-gold)]")}>
                    {on ? "✓ " : "+ "}{q}
                  </button>
                );
              })}
            </div>
            <datalist id="committee-presets">
              {COMMITTEES.map((c) => <option key={c.short} value={c.short}>{c.full}</option>)}
            </datalist>
            <ul className="mt-4 space-y-2">
              {rows.map((r, i) => {
                const preset = findCommittee(r.short);
                return (
                  <li key={r.key} className="rounded-2xl border border-[var(--d-line)] bg-[var(--d-bg)] p-3" data-testid={`row-${i}`}>
                    <div className="grid gap-2 sm:grid-cols-[minmax(0,180px)_minmax(0,1fr)_auto]">
                      <div className="flex items-center gap-2">
                        <CommitteeIcon icon={preset?.icon ?? "un"} size={30} />
                        <input list="committee-presets" className="d-input !py-2 font-bold" value={r.short} onChange={(e) => patch(r.key, { short: e.target.value })} placeholder="Committee" aria-label="Committee name" />
                      </div>
                      <input className="d-input !py-2" value={r.topic} onChange={(e) => patch(r.key, { topic: e.target.value })} placeholder="Agenda" aria-label="Agenda" />
                      <div className="d-tray justify-self-end">
                        <button onClick={() => patch(r.key, { open: !r.open })} className="d-tool d-tool-sm !px-2.5" aria-expanded={!!r.open}>
                          <Users size={13} /> {r.seats.length}
                          <ChevronDown size={12} className={cn("transition", r.open && "rotate-180")} />
                        </button>
                        <button onClick={() => setRows((rs) => (rs.length > 1 ? rs.filter((x) => x.key !== r.key) : [blank()]))} className="d-tool d-tool-sm !px-2.5 !text-[var(--d-maroon)]" aria-label="Remove committee"><Trash2 size={13} /></button>
                      </div>
                    </div>
                    <EbEditor value={r.eb} onChange={(eb) => patch(r.key, { eb })} committee={r.short.trim() || "this committee"} />
                    {preset && <div className="mt-1 px-1 text-[10px] text-[var(--d-muted)]">{preset.full}</div>}
                    {r.open && (
                      <div className="mt-2 max-h-64 overflow-y-auto rounded-xl border border-[var(--d-line)] bg-[var(--d-paper)]">
                        {r.seats.length === 0 ? (
                          <p className="p-3 text-xs text-[var(--d-muted)]">No delegates yet. Upload the allotment sheet, or add countries later in the committee’s setup screen.</p>
                        ) : (
                          <table className="w-full text-left text-xs">
                            <tbody>
                              {r.seats.map((s) => (
                                <tr key={s.name} className="border-b border-[var(--d-line)] last:border-0">
                                  <td className="px-3 py-1.5"><span className="flex items-center gap-2 font-semibold"><Flag iso={findCountry(s.name)?.iso} name={s.name} size={16} /> {s.name}</span></td>
                                  <td className="px-3 py-1.5">{s.person ?? <span className="text-[var(--d-muted)]">—</span>}</td>
                                  <td className="px-3 py-1.5 text-[var(--d-muted)]">{s.school ?? ""}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            <button onClick={() => setRows((rs) => [...rs, blank()])} className="d-btn d-btn-ghost d-btn-sm mt-3"><Plus size={13} /> Add committee</button>
          </div>
        </div>

        {/* step 3 + summary */}
        <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
          <div className="d-deck p-5">
            <Step n={3} title="Delegates" sub="optional" />
            <p className="mt-2 text-xs text-[var(--d-muted)]">One row per delegate: <b>Committee</b>, <b>Country</b>, and optionally <b>Delegate name</b>, <b>School</b>, <b>Agenda</b>, <b>Chairs</b>. Excel (.xlsx) or CSV.</p>
            <input ref={fileRef} type="file" accept=".xlsx,.csv,.tsv,.txt" className="hidden" data-testid="allot-file" onChange={(e) => { const f = e.target.files?.[0]; if (f) void onFile(f); e.target.value = ""; }} />
            <button onClick={() => fileRef.current?.click()} className="mt-3 flex w-full flex-col items-center gap-1 rounded-2xl border-2 border-dashed border-[var(--d-line-2)] bg-[var(--d-bg)] px-4 py-5 text-center hover:border-[var(--d-gold)]">
              <Upload size={18} className="text-[var(--d-gold-2)]" />
              <span className="text-sm font-bold">{sheet ? "Upload a different sheet" : "Upload allotment sheet"}</span>
              <span className="text-[10px] text-[var(--d-muted)]">.xlsx or .csv</span>
            </button>
            {sheet && (
              <div className="mt-3 rounded-xl bg-[var(--d-gold-soft)] p-3 text-xs" data-testid="allot-summary">
                <div className="flex items-center gap-1.5 font-bold text-[var(--d-gold-2)]"><FileSpreadsheet size={13} /> {sheet.name}</div>
                <div className="mt-0.5">{sheet.rows} delegates imported</div>
                {sheet.skipped.length > 0 && (
                  <details className="mt-1">
                    <summary className="cursor-pointer font-semibold text-[var(--d-maroon)]">{sheet.skipped.length} row{sheet.skipped.length === 1 ? "" : "s"} skipped</summary>
                    <ul className="mt-1 max-h-28 overflow-y-auto">{sheet.skipped.slice(0, 50).map((s) => <li key={s.row}>Row {s.row}: {s.why}</li>)}</ul>
                  </details>
                )}
              </div>
            )}
            <button onClick={template} className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-[var(--d-maroon)] hover:underline"><Download size={12} /> Download a template</button>
          </div>

          <div className="d-deck bg-[var(--d-ink)] p-5 text-white">
            <div className="text-[10px] font-bold uppercase tracking-widest text-white/50">Ready to create</div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <div className="rounded-xl bg-white/10 p-3"><div className="text-2xl font-black">{valid.length}</div><div className="text-[10px] uppercase text-white/60">committees</div></div>
              <div className="rounded-xl bg-white/10 p-3"><div className="text-2xl font-black">{delegates}</div><div className="text-[10px] uppercase text-white/60">delegates</div></div>
            </div>
            <button onClick={() => void create()} disabled={busy || !valid.length} className="d-btn d-btn-maroon d-btn-lg mt-4 w-full" data-testid="create-all">
              {busy ? <Spinner /> : <Wand2 size={15} />} Create {valid.length || ""} committee{valid.length === 1 ? "" : "s"}
            </button>
          </div>
        </aside>
      </div>
    </section>
  );
}

/** Executive Board: pick a position, then type that person's name. */
function EbEditor({ value, onChange, committee }: { value: EbMember[]; onChange: (eb: EbMember[]) => void; committee: string }) {
  const listRef = useRef<HTMLDivElement>(null);
  const full = value.length >= 12;
  const set = (key: string, p: Partial<EbMember>) => onChange(value.map((m) => (m.key === key ? { ...m, ...p } : m)));
  function add(role: string) {
    if (full) return;
    onChange([...value, member(role)]);
    // put the cursor straight into the new name box
    requestAnimationFrame(() => listRef.current?.querySelector<HTMLInputElement>("li:last-child input")?.focus());
  }
  // there is only one Chairperson, so that button goes once it's used
  const hasChair = value.some((m) => m.role === "Chairperson");
  return (
    <div className="mt-2 rounded-xl border border-[var(--d-line)] bg-[var(--d-paper)] p-2.5" data-testid="eb-editor">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-[10px] font-bold uppercase tracking-wider text-[var(--d-muted)]">Executive Board</span>
        {EB_ROLES.filter((r) => !(hasChair && r === "Chairperson")).map((role) => (
          <button key={role} type="button" onClick={() => add(role)} disabled={full} className="rounded-full border border-[var(--d-line)] bg-[var(--d-bg)] px-2 py-0.5 text-[11px] font-bold transition hover:border-[var(--d-gold)] disabled:opacity-40" data-testid={`eb-add-${role}`}>
            + {role}
          </button>
        ))}
      </div>
      {value.length > 0 && (
        <div ref={listRef}>
          <ul className="mt-2 space-y-1.5">
            {value.map((m) => (
              <li key={m.key} className="grid grid-cols-[minmax(0,150px)_minmax(0,1fr)_auto] items-center gap-1.5">
                <select className="d-input !py-1.5 text-xs font-semibold" value={m.role} onChange={(e) => set(m.key, { role: e.target.value })} aria-label="Position">
                  <option value="">Position…</option>
                  {EB_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                  {m.role && !EB_ROLES.includes(m.role) && <option value={m.role}>{m.role}</option>}
                </select>
                <input
                  className="d-input !py-1.5 text-xs"
                  value={m.name}
                  onChange={(e) => set(m.key, { name: e.target.value })}
                  onKeyDown={(e) => e.key === "Enter" && m.name.trim() && add("")}
                  placeholder={m.role ? `${m.role}'s full name` : "Full name"}
                  aria-label={`${m.role || "Member"} name`}
                  maxLength={60}
                />
                <button type="button" onClick={() => onChange(value.filter((x) => x.key !== m.key))} className="d-tool d-tool-sm !px-2 !text-[var(--d-maroon)]" aria-label={`Remove ${m.name || m.role || "member"}`}>
                  <Trash2 size={12} />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {value.length === 0 && <p className="mt-1.5 text-[11px] text-[var(--d-muted)]">Tap a position above to add who chairs {committee}.</p>}
    </div>
  );
}

function Step({ n, title, sub }: { n: number; title: string; sub?: string }) {
  return (
    <div className="flex items-center gap-2">
      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--d-ink)] text-[11px] font-black text-white">{n}</span>
      <span className="text-sm font-extrabold">{title}</span>
      {sub && <span className="text-xs text-[var(--d-muted)]">· {sub}</span>}
    </div>
  );
}
