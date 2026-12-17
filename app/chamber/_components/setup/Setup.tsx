"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, ClipboardList, Globe2, Plus, Binoculars, Sparkles, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { BUNDLES, autoMatch, findCommittee, flagUrl, searchCommittees, searchCountries } from "@/lib/dais/countries";
import { uid } from "@/lib/dais/engine";
import { byName } from "@/lib/dais/derive";
import { Brand } from "../Brand";
import { CommitteeIcon, Flag } from "../ui";
import { useR } from "../ctx";
import { toast } from "../../_lib/store";

/** Debounced text field bound to a room action (keeps typing smooth). */
function useBound(value: string, commit: (v: string) => void, delay = 450) {
  const [v, setV] = useState(value);
  const editing = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!editing.current) setV(value);
  }, [value]);
  const set = (x: string) => {
    editing.current = true;
    setV(x);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      commit(x);
      editing.current = false;
    }, delay);
  };
  const flush = () => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
      commit(v);
      editing.current = false;
    }
  };
  return [v, set, flush] as const;
}

export function Setup() {
  const { state: s, dispatch, code } = useR();
  const seats = useMemo(() => [...s.seats].sort(byName), [s.seats]);
  const observers = s.seats.filter((x) => x.observer).length;

  const [name, setName, flushName] = useBound(s.committee.short, (v) => {
    const preset = findCommittee(v);
    dispatch({ type: "committee.set", short: preset?.short ?? v, full: preset?.full ?? (v ? s.committee.full : ""), icon: preset?.icon ?? s.committee.icon });
  });
  const [topic, setTopic, flushTopic] = useBound(s.committee.topic, (v) => dispatch({ type: "committee.set", topic: v }));
  const [nameOpen, setNameOpen] = useState(false);
  const presets = searchCommittees(name);

  function choosePreset(short: string) {
    const p = findCommittee(short)!;
    setName(p.short);
    flushName();
    const actions: { type: string; [k: string]: unknown }[] = [{ type: "committee.set", short: p.short, full: p.full, icon: p.icon }];
    // Typing a known committee loads its current membership (e.g. the 15 UNSC members).
    if (p.bundle) {
      const b = BUNDLES.find((x) => x.key === p.bundle)!;
      actions.push({ type: "seats.add", seats: b.members.map((n) => ({ id: uid("s"), name: n })) });
    }
    // The Security Council comes with the P5 veto, as in the real council.
    if (p.short === "UNSC" && s.settings.voting.veto === "off") actions.push({ type: "settings.patch", section: "voting", value: { veto: "p5" } });
    dispatch(actions as never);
    setNameOpen(false);
  }

  // chairs
  const [chairInput, setChairInput] = useState("");
  const addChair = () => {
    const n = chairInput.trim();
    if (!n) return;
    if (s.chairs.some((c) => c.name.toLowerCase() === n.toLowerCase())) return toast("That chair is already added.", "error");
    dispatch({ type: "chairs.set", chairs: [...s.chairs, { id: uid("c"), name: n }] });
    setChairInput("");
  };

  // delegations
  const [q, setQ] = useState("");
  const existing = new Set(s.seats.map((x) => x.name));
  const sugg = searchCountries(q, existing, 6);
  const addNames = (names: string[]) => {
    const fresh = names.filter((n) => !existing.has(n));
    if (!fresh.length) return toast("Those delegations are already in the committee.");
    dispatch({ type: "seats.add", seats: fresh.map((n) => ({ id: uid("s"), name: n })) });
  };
  const addTyped = () => {
    const t = q.trim();
    if (!t) return;
    addNames([sugg[0] && sugg[0].name.toLowerCase().startsWith(t.toLowerCase()) ? sugg[0].name : t]);
    setQ("");
  };
  const [paste, setPaste] = useState("");
  const autoAdd = () => {
    const lines = paste.split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean);
    if (!lines.length) return;
    const names = lines.map((l) => autoMatch(l)?.name ?? l);
    const custom = lines.filter((l) => !autoMatch(l)).length;
    addNames([...new Set(names)]);
    setPaste("");
    toast(`Added ${names.length} delegation${names.length === 1 ? "" : "s"}${custom ? ` (${custom} as custom names)` : ""}.`);
  };

  const ready = s.seats.length > 0 && !!(s.committee.short || s.committee.full);

  return (
    <div className="d-stage min-h-[100dvh]">
      <header className="flex items-center gap-3 px-4 py-3 sm:px-6">
        <Brand />
        <Link href="/chamber/org" className="ml-2 inline-flex items-center gap-1 text-xs font-semibold text-[var(--d-muted)] hover:text-[var(--d-ink)]"><ArrowLeft size={13} /> Back</Link>
        <div className="ml-auto flex items-center gap-2 text-xs">
          <span className="hidden text-[var(--d-muted)] sm:inline">Session code</span>
          <span className="rounded-lg bg-[var(--d-ink)] px-2.5 py-1 font-mono font-bold tracking-[0.2em] text-white">{code}</span>
        </div>
      </header>
      <div className="mx-auto grid max-w-[1280px] gap-4 px-3 pb-8 sm:px-6 lg:grid-cols-[1.35fr_1fr]">
        {/* Left: committee + delegations */}
        <div className="d-card p-5 sm:p-6">
          <StepTitle n={1} title="Committee" />
          <div className="mb-5 flex items-center gap-4">
            <CommitteeIcon icon={s.committee.icon} size={60} />
            <div className="min-w-0">
              <div className={cn("truncate text-3xl font-extrabold tracking-tight", !s.committee.short && "text-[var(--d-muted)]")}>{s.committee.short || "Untitled committee"}</div>
              {s.committee.full && <div className="truncate text-sm text-[var(--d-muted)]">{s.committee.full}</div>}
              <div className="truncate text-sm"><span className="font-semibold text-[var(--d-gold-2)]">Agenda: </span><span className={cn(!s.committee.topic && "text-[var(--d-muted)]")}>{s.committee.topic || "Your agenda appears here"}</span></div>
              {s.chairs.length > 0 && <div className="truncate text-xs text-[var(--d-muted)]">Chaired by {s.chairs.map((c) => c.name).join(", ")}</div>}
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="relative">
              <label className="d-label" htmlFor="cn">Committee name</label>
              <input
                id="cn"
                className="d-input"
                placeholder="e.g. UNSC, Human Rights Council or AIPPM"
                value={name}
                onChange={(e) => { setName(e.target.value); setNameOpen(true); }}
                onFocus={() => setNameOpen(true)}
                onKeyDown={(e) => {
                  // Enter picks the top suggestion (and loads its members, e.g. the 15 UNSC seats)
                  if (e.key === "Enter" && nameOpen && presets.length) {
                    e.preventDefault();
                    choosePreset(presets[0].short);
                  } else if (e.key === "Escape") setNameOpen(false);
                }}
                onBlur={() => { setTimeout(() => setNameOpen(false), 150); flushName(); }}
              />
              {nameOpen && presets.length > 0 && (
                <div className="d-pop absolute left-0 right-0 top-full z-30 mt-1 overflow-hidden rounded-xl border border-[var(--d-line)] bg-[var(--d-paper)] shadow-xl">
                  {presets.map((p) => (
                    <button key={p.short} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => choosePreset(p.short)} className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm hover:bg-[var(--d-bg-2)]">
                      <CommitteeIcon icon={p.icon} size={22} />
                      <span className="min-w-0 flex-1 truncate">{p.full}</span>
                      <span className="text-[10px] font-bold text-[var(--d-muted)]">{p.short}</span>
                      {p.bundle && <span className="rounded-full bg-[var(--d-gold-soft)] px-1.5 text-[9px] font-bold text-[var(--d-gold-2)]">+{BUNDLES.find((b) => b.key === p.bundle)!.members.length}</span>}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div>
              <label className="d-label" htmlFor="tp">Agenda</label>
              <input id="tp" className="d-input" placeholder="e.g. The situation in Haiti" value={topic} onChange={(e) => setTopic(e.target.value)} onBlur={flushTopic} />
            </div>
          </div>
          <label className="d-label mt-3">Chairs <span className="normal-case tracking-normal">(optional)</span></label>
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[var(--d-line)] bg-[var(--d-paper)] p-1.5 focus-within:border-[var(--d-gold)]">
            {s.chairs.map((c) => (
              <span key={c.id} className="d-chip">
                {c.name}
                <button aria-label={`Remove ${c.name}`} onClick={() => dispatch({ type: "chairs.set", chairs: s.chairs.filter((x) => x.id !== c.id) })} className="text-[var(--d-muted)] hover:text-[var(--d-maroon)]"><X size={11} /></button>
              </span>
            ))}
            <input className="min-w-[120px] flex-1 bg-transparent px-2 py-1 text-sm focus:outline-none" placeholder={s.chairs.length ? "Add another chair" : "Your name"} value={chairInput} onChange={(e) => setChairInput(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addChair()} />
            <button onClick={addChair} className="px-2 text-xs font-semibold text-[var(--d-muted)] hover:text-[var(--d-ink)]">+ Add</button>
          </div>

          <div className="mt-7">
            <StepTitle n={2} title="Delegations" />
            <div className="relative flex gap-2">
              <div className="relative flex-1">
                <Globe2 size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--d-muted)]" />
                <input className="d-input pl-9" placeholder="Type a country, or any custom name" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addTyped()} />
                {q && sugg.length > 0 && (
                  <div className="d-pop absolute left-0 right-0 top-full z-30 mt-1 overflow-hidden rounded-xl border border-[var(--d-line)] bg-[var(--d-paper)] shadow-xl">
                    {sugg.map((c) => (
                      <button key={c.iso} type="button" onClick={() => { addNames([c.name]); setQ(""); }} className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm hover:bg-[var(--d-bg-2)]">
                        <Flag iso={c.iso} name={c.name} size={20} /> {c.name}
                      </button>
                    ))}
                    <button type="button" onClick={() => { addNames([q.trim()]); setQ(""); }} className="flex w-full items-center gap-2.5 border-t border-[var(--d-line)] px-3 py-2 text-left text-xs text-[var(--d-muted)] hover:bg-[var(--d-bg-2)]">
                      <Plus size={14} /> Add “{q.trim()}” as a custom allocation
                    </button>
                  </div>
                )}
              </div>
              <button onClick={addTyped} disabled={!q.trim()} className="d-btn d-btn-ink"><Plus size={14} /> Add</button>
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {BUNDLES.map((b) => {
                const left = b.members.filter((n) => !existing.has(n)).length;
                return (
                  <button key={b.key} onClick={() => addNames(b.members)} disabled={!left} title={b.members.join(", ")} className="d-chip transition hover:border-[var(--d-gold)] disabled:opacity-40">
                    {b.iso ? <Flag iso={b.iso} name={b.label} size={14} /> : <Sparkles size={12} className="text-[var(--d-gold-2)]" />}
                    {b.label}
                    <span className="text-[var(--d-muted)]">+{left}</span>
                  </button>
                );
              })}
            </div>
            <label className="d-label mt-4 flex items-center gap-1.5"><ClipboardList size={12} /> Paste a list</label>
            <div className="relative">
              <textarea className="d-input min-h-[120px] resize-y pb-12 font-mono text-[13px]" placeholder={"France\nGermany\nBrazil, India…\nObserver Delegation"} value={paste} onChange={(e) => setPaste(e.target.value)} />
              <button onClick={autoAdd} disabled={!paste.trim()} className="d-btn d-btn-ink d-btn-sm absolute bottom-3 right-3"><Sparkles size={12} /> Auto-match &amp; add</button>
            </div>
          </div>
        </div>

        {/* Right: delegation list */}
        <div className="d-card flex max-h-[calc(100dvh-90px)] min-h-[420px] flex-col p-5 lg:sticky lg:top-4">
          <div className="mb-3 flex items-baseline gap-2">
            <span className="text-4xl font-black tnum">{s.seats.length}</span>
            <span className="text-sm font-semibold">delegation{s.seats.length === 1 ? "" : "s"}</span>
            {observers > 0 && <span className="text-xs text-[var(--d-muted)]">· {observers} observer{observers === 1 ? "" : "s"}</span>}
          </div>
          {seats.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--d-line-2)] p-8 text-center">
              <Globe2 className="mb-2 text-[var(--d-muted)]" />
              <p className="text-sm font-bold">No delegates yet</p>
              <p className="mt-1 text-xs text-[var(--d-muted)]">Add a country, paste a list, or use a quick bundle.</p>
            </div>
          ) : (
            <ul className="d-scroll -mx-1 min-h-0 flex-1 overflow-y-auto px-1">
              {seats.map((x) => (
                <li key={x.id} className="group flex items-center gap-3 rounded-xl px-2 py-1.5 hover:bg-[var(--d-bg)]">
                  <Flag iso={x.iso} name={x.name} size={26} />
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold">{x.name}</span>
                  {x.observer && <span className="text-[9px] font-bold uppercase tracking-wider text-[var(--d-gold-2)]">Observer</span>}
                  <button
                    title={x.observer ? "Make full member" : "Make observer"}
                    aria-label={x.observer ? `Make ${x.name} a full member` : `Make ${x.name} an observer`}
                    onClick={() => dispatch({ type: "seat.observer", id: x.id, on: !x.observer })}
                    className={cn("rounded-lg p-1.5 transition", x.observer ? "bg-[var(--d-gold-soft)] text-[var(--d-gold-2)]" : "text-[var(--d-line-2)] hover:text-[var(--d-muted)]")}
                  >
                    <Binoculars size={14} />
                  </button>
                  <button aria-label={`Remove ${x.name}`} onClick={() => dispatch({ type: "seat.remove", id: x.id })} className="rounded-lg p-1.5 text-[var(--d-line-2)] hover:text-[var(--d-maroon)]">
                    <X size={14} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <button onClick={() => dispatch({ type: "session.start" })} disabled={!ready} className="d-btn d-btn-maroon d-btn-lg mt-4 w-full">
            Start session <ArrowRight size={16} />
          </button>
          {!ready && <p className="mt-2 text-center text-[11px] text-[var(--d-muted)]">Add a name and at least one delegation</p>}
        </div>
      </div>
      {/* prefetch flags of the bundles in idle time for a snappy first roll call */}
      <link rel="prefetch" href={flagUrl("un") ?? ""} />
    </div>
  );
}

function StepTitle({ n, title }: { n: number; title: string }) {
  return (
    <div className="mb-4 flex items-center gap-2">
      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--d-ink)] text-[11px] font-bold text-white">{n}</span>
      <span className="text-base font-extrabold">{title}</span>
    </div>
  );
}
