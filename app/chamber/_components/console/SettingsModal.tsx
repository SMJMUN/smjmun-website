"use client";

import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Check, Copy, Eye, EyeOff, Gavel, Languages, ListOrdered, Pencil, Plus, Shield, Star, Trash2, UserX, Users, Volume2, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { SMJ_MOTIONS, type CoreMotion, type Settings } from "@/lib/dais/types";
import { SCORE_LABELS } from "@/lib/dais/defaults";
import { uid } from "@/lib/dais/engine";
import { Flag, Info, Modal, Toggle } from "../ui";
import { useR } from "../ctx";
import { daisFetch, toast } from "../../_lib/store";
import { knock } from "../../_lib/sound";
import { LANGS, setLang, useLang } from "../../_lib/i18n";
import { AbstainPanel, DevicesPanel, ThresholdPanel } from "./VoteView";

type Section = "access" | "motions" | "voting" | "points" | "people";

export function SettingsModal({ open, onClose, initial = "access" }: { open: boolean; onClose: () => void; initial?: Section }) {
  return (
    <Modal open={open} onClose={onClose} wide className="h-[min(720px,94vh)] max-w-5xl">
      {open && <SettingsBody onClose={onClose} initial={initial} />}
    </Modal>
  );
}

function SettingsBody({ onClose, initial }: { onClose: () => void; initial: Section }) {
  const [sec, setSec] = useState<Section>(initial);
  const lang = useLang();
  const nav: [Section, React.ElementType, string][] = [
    ["access", Shield, "Access"],
    ["motions", ListOrdered, "Motions"],
    ["voting", Gavel, "Voting"],
    ["points", Star, "Points"],
    ["people", Users, "People"],
  ];
  return (
    <>
      <div className="flex h-full min-h-0">
        <nav className="d-side flex w-[64px] shrink-0 flex-col p-2 sm:w-[190px]">
          <div className="mb-3 hidden px-2 pt-1 text-lg font-extrabold sm:block">Settings</div>
          {nav.map(([k, Icon, label]) => (
            <button key={k} onClick={() => setSec(k)} className={cn("mb-1 flex items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold", sec === k ? "bg-[var(--d-gold)] text-white" : "text-[var(--d-side-muted)] hover:bg-white/10 hover:text-white")}>
              <Icon size={14} /> <span className="hidden sm:inline">{label}</span>
            </button>
          ))}
          <div className="mt-auto px-1">
            <div className="mb-1 hidden items-center gap-1 text-[9px] font-bold uppercase tracking-wider text-[var(--d-side-muted)] sm:flex"><Languages size={11} /> Language</div>
            <div className="grid grid-cols-1 gap-1 sm:grid-cols-5">
              {LANGS.map((l) => (
                <button key={l.code} title={l.name} onClick={() => setLang(l.code)} className={cn("rounded-md py-1 text-[10px] font-bold", lang === l.code ? "bg-white text-[var(--d-ink)]" : "text-[var(--d-side-muted)] hover:text-white")}>{l.label}</button>
              ))}
            </div>
            <a href="/contact" target="_blank" className="mt-2 hidden text-[10px] text-[var(--d-side-muted)] underline sm:block">+ Request a language</a>
          </div>
        </nav>
        <div className="d-scroll min-w-0 flex-1 overflow-y-auto p-5 sm:p-7">
          <div className="mb-1 flex items-start justify-between">
            <div />
            <button aria-label="Close settings" onClick={onClose} className="rounded-lg p-1.5 hover:bg-[var(--d-bg-2)]"><X size={18} /></button>
          </div>
          {sec === "access" && <Access />}
          {sec === "motions" && <Motions />}
          {sec === "voting" && <Voting />}
          {sec === "points" && <Points />}
          {sec === "people" && <People />}
        </div>
      </div>
    </>
  );
}

function H({ title, sub }: { title: string; sub: string }) {
  return (
    <div className="-mt-8 mb-5">
      <h2 className="text-2xl font-extrabold tracking-tight">{title}</h2>
      <p className="text-xs text-[var(--d-muted)]">{sub}</p>
    </div>
  );
}
function Sub({ icon: Icon, title, info }: { icon: React.ElementType; title: string; info?: string }) {
  return <h3 className="mb-2 mt-6 flex items-center gap-1.5 text-sm font-extrabold"><Icon size={14} className="text-[var(--d-gold-2)]" /> {title}{info && <Info text={info} />}</h3>;
}

function usePatch() {
  const { dispatch } = useR();
  return <K extends keyof Settings>(section: K, value: Partial<Settings[K]>) => dispatch({ type: "settings.patch", section, value });
}

interface Person { id: string; kind: string; name: string; seatId: string | null; chairId: string | null; online: boolean; lastSeenAt: number }

function usePeople() {
  const { code, seat } = useR();
  const [people, setPeople] = useState<Person[]>([]);
  const [chairPassword, setPw] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const load = () =>
      daisFetch<{ people: Person[]; chairPassword: string | null }>(`/api/dais/r/${code}/people`, { token: seat.token })
        .then((r) => {
          if (!live) return;
          setPeople(r.people);
          setPw(r.chairPassword);
        })
        .catch(() => {});
    void load();
    const id = setInterval(load, 5000);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, [code, seat.token]);
  return { people, chairPassword };
}

function Access() {
  const { state, code } = useR();
  const patch = usePatch();
  const { people, chairPassword: pw } = usePeople();
  const [show, setShow] = useState(false);
  const a = state.settings.access;
  const chairOnline = (id: string) => people.some((p) => p.kind === "chair" && p.chairId === id && p.online);
  const copy = (t: string) => { void navigator.clipboard?.writeText(t); toast("Copied"); };
  return (
    <div>
      <H title="Access and the floor" sub="Codes, the Executive Board and what delegates can do." />
      <Sub icon={Shield} title="Join codes" info="Delegates join with the session code. Co-chairs also need the chair code." />
      <div className="grid gap-2 sm:grid-cols-2">
        <button onClick={() => copy(code)} className="flex items-center justify-between rounded-xl bg-[var(--d-side)] px-4 py-3 text-left text-white">
          <span><span className="block text-[9px] font-bold uppercase tracking-widest text-white/50">Session code</span><span className="font-mono text-2xl font-black tracking-[0.2em]">{code}</span></span>
          <Copy size={15} className="opacity-60" />
        </button>
        <div className="flex items-center justify-between rounded-xl border border-[var(--d-line)] bg-[var(--d-paper)] px-4 py-3">
          <span><span className="block text-[9px] font-bold uppercase tracking-widest text-[var(--d-muted)]">Chair code</span><span className="font-mono text-2xl font-black tracking-[0.2em]">{pw ? (show ? pw : "••••") : "—"}</span></span>
          {pw ? (
            <span className="flex gap-1">
              <button aria-label={show ? "Hide" : "Show"} onClick={() => setShow(!show)} className="rounded-lg p-1.5 hover:bg-[var(--d-bg-2)]">{show ? <EyeOff size={14} /> : <Eye size={14} />}</button>
              <button aria-label="Copy" onClick={() => copy(pw)} className="rounded-lg p-1.5 hover:bg-[var(--d-bg-2)]"><Copy size={14} /></button>
            </span>
          ) : <span className="text-[10px] text-[var(--d-muted)]">Ask the Secretariat General</span>}
        </div>
      </div>
      <Sub icon={Gavel} title="Executive Board" />
      <div className="flex flex-wrap gap-2">
        {state.chairs.length === 0 && <p className="text-xs text-[var(--d-muted)]">No chairs named yet.</p>}
        {state.chairs.map((c) => (
          <div key={c.id} className="flex items-center gap-2 rounded-xl border border-[var(--d-line)] bg-[var(--d-paper)] px-3 py-2">
            <Flag iso={null} name={c.name} size={26} />
            <div className="text-xs">
              <div className="font-bold">{c.name}</div>
              <div className={cn("flex items-center gap-1", chairOnline(c.id) ? "text-[var(--d-gold-2)]" : "text-[var(--d-muted)]")}>
                <span className={cn("h-1.5 w-1.5 rounded-full", chairOnline(c.id) ? "bg-[var(--d-gold)]" : "bg-[var(--d-line-2)]")} />
                {state.moderator === c.id ? "Moderator" : chairOnline(c.id) ? "Online" : "Offline"}
              </div>
            </div>
          </div>
        ))}
      </div>
      <Sub icon={Users} title="What delegates can do" info="Applies to delegates who joined on their own device." />
      <div className="grid gap-2 sm:grid-cols-2">
        <Card title="Chat" sub="Message other delegations and post to Everyone. Messages to the chairs are always allowed." on={a.chat} onChange={(v) => patch("access", { chat: v })} />
        <Card title="Change own status" sub="Mark themselves present or present and voting in roll call." on={a.ownStatus} onChange={(v) => patch("access", { ownStatus: v })} />
        <Card title="Join without approval" sub="Off: delegates wait in a waiting room until a chair lets them in." on={a.noApproval} onChange={(v) => patch("access", { noApproval: v })} />
        <Card title="Submit papers" sub="Send working papers and draft resolutions from their device." on={a.delegateDocs} onChange={(v) => patch("access", { delegateDocs: v })} />
      </div>
      <Sub icon={Volume2} title="Timer sound" info="Plays on every screen in the room, including delegates' phones." />
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[var(--d-line)] bg-[var(--d-paper)] p-3">
        <span className="text-sm font-medium">Gavel knock</span>
        <Toggle on={state.settings.sound.gavel} onChange={(v) => patch("sound", { gavel: v })} />
        <span className="ml-auto text-xs text-[var(--d-muted)]">Knock at</span>
        <button onClick={() => patch("sound", { knockAt: Math.max(0, state.settings.sound.knockAt - 5) })} className="rounded-lg border border-[var(--d-line)] px-2 py-1 text-xs font-bold">−5s</button>
        <span className="w-12 text-center text-sm font-black tnum">0:{String(state.settings.sound.knockAt).padStart(2, "0")}</span>
        <button onClick={() => patch("sound", { knockAt: Math.min(60, state.settings.sound.knockAt + 5) })} className="rounded-lg bg-[var(--d-ink)] px-2 py-1 text-xs font-bold text-white">+5s</button>
        <button onClick={() => knock(2)} className="d-btn d-btn-ghost d-btn-sm"><Volume2 size={12} /> Test sound</button>
      </div>
      <Sub icon={ListOrdered} title="Speaker clock" />
      <div className="flex items-center justify-between rounded-xl border border-[var(--d-line)] bg-[var(--d-paper)] p-3">
        <span className="text-sm">Start the clock automatically on Next</span>
        <Toggle on={state.settings.clock.startOnNext} onChange={(v) => patch("clock", { startOnNext: v })} />
      </div>
    </div>
  );
}

function Card({ title, sub, on, onChange }: { title: string; sub: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-[var(--d-line)] bg-[var(--d-paper)] p-3">
      <div className="flex-1"><div className="text-sm font-bold">{title}</div><div className="text-[11px] text-[var(--d-muted)]">{sub}</div></div>
      <div className="flex flex-col items-end gap-1"><Toggle on={on} onChange={onChange} label={title} /><span className="text-[9px] font-bold uppercase text-[var(--d-muted)]">{on ? "Allowed" : "Off"}</span></div>
    </div>
  );
}

function Bars({ n }: { n: number }) {
  return (
    <span className="flex items-end gap-0.5" title="Disruptiveness">
      {[1, 2, 3, 4].map((i) => <span key={i} className={cn("w-1 rounded-sm", i <= n ? "bg-[var(--d-maroon)]" : "bg-[var(--d-line)]")} style={{ height: 4 + i * 3 }} />)}
    </span>
  );
}

function Motions() {
  const { state } = useR();
  const patch = usePatch();
  const m = state.settings.motions;
  const d = state.settings.docs;
  const [editing, setEditing] = useState<string | null>(null);
  const shown = m.order.filter((k) => (SMJ_MOTIONS as readonly string[]).includes(k));
  const move = (i: number, dir: -1 | 1) => {
    const order = [...shown];
    const j = i + dir;
    if (j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j], order[i]];
    patch("motions", { order: [...order, ...m.order.filter((k) => !shown.includes(k))] });
  };
  const rename = (k: string, v: string) => patch("motions", { names: { ...m.names, [k]: v.trim() || m.names[k as CoreMotion] } });
  return (
    <div>
      <H title="Motions and documents" sub="Motion order, names and papers." />
      <div className="grid gap-5 lg:grid-cols-[1.2fr_1fr]">
        <div>
          <Sub icon={ListOrdered} title="Motion types" info="Top = most disruptive, voted on first. Rename to match your rules of procedure (e.g. Round Robin)." />
          <ul className="space-y-1.5">
            {shown.map((k, i) => (
              <li key={k} className="flex items-center gap-2 rounded-xl border border-[var(--d-line)] bg-[var(--d-paper)] px-3 py-2">
                <span className="w-4 text-sm font-black text-[var(--d-gold-2)]">{i + 1}</span>
                {editing === k ? (
                  <input autoFocus defaultValue={m.names[k]} onBlur={(e) => { rename(k, e.target.value); setEditing(null); }} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} className="d-input !py-1 text-sm" />
                ) : (
                  <button onClick={() => setEditing(k)} className="flex min-w-0 flex-1 items-center gap-1 text-left text-sm font-semibold">{m.names[k]} <Pencil size={11} className="text-[var(--d-muted)]" /></button>
                )}
                <Bars n={4 - i} />
                <select value={m.thresholds[k]} onChange={(e) => patch("motions", { thresholds: { ...m.thresholds, [k]: e.target.value as "simple" } })} className="rounded-md border border-[var(--d-line)] bg-[var(--d-bg)] px-1 py-0.5 text-[10px]" aria-label="Majority needed">
                  <option value="simple">½+1</option>
                  <option value="two3">2/3</option>
                </select>
                <span className="flex flex-col">
                  <button aria-label="Move up" onClick={() => move(i, -1)} disabled={i === 0} className="disabled:opacity-20"><ArrowUp size={11} /></button>
                  <button aria-label="Move down" onClick={() => move(i, 1)} disabled={i === shown.length - 1} className="disabled:opacity-20"><ArrowDown size={11} /></button>
                </span>
                <Toggle on={m.enabled[k]} onChange={(v) => patch("motions", { enabled: { ...m.enabled, [k]: v } })} label={`Enable ${m.names[k]}`} />
              </li>
            ))}
          </ul>
          <div className="mt-3 flex items-center justify-between rounded-xl border border-[var(--d-line)] bg-[var(--d-paper)] p-3 text-sm">
            <span>Proposer of a moderated caucus speaks</span>
            <select value={m.proposer} onChange={(e) => patch("motions", { proposer: e.target.value as "last" })} className="rounded-md border border-[var(--d-line)] bg-[var(--d-bg)] px-2 py-1 text-xs">
              <option value="first">First</option>
              <option value="last">Last</option>
              <option value="none">Not automatically</option>
            </select>
          </div>
        </div>
        <div>
          <Sub icon={Gavel} title="Other motions" />
          <ul className="space-y-1.5 text-sm">
            {(["custom", "suspend", "close"] as const).map((k) => (
              <li key={k} className="flex items-center justify-between rounded-xl border border-[var(--d-line)] bg-[var(--d-paper)] px-3 py-2">
                <span className="font-semibold">{k === "custom" ? "Custom" : m.names[k]}</span>
                <span className="flex items-center gap-2">
                  {k !== "custom" && <Bars n={4} />}
                  <select value={m.thresholds[k]} onChange={(e) => patch("motions", { thresholds: { ...m.thresholds, [k]: e.target.value as "simple" } })} className="rounded-md border border-[var(--d-line)] bg-[var(--d-bg)] px-1 py-0.5 text-[10px]" aria-label="Majority needed">
                    <option value="simple">½+1</option>
                    <option value="two3">2/3</option>
                  </select>
                  <span className="text-[9px] font-bold uppercase text-[var(--d-muted)]">Always on</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <Sub icon={ListOrdered} title="Documents" info="Names and codes used everywhere, including delegates' phones." />
      <div className="grid gap-3 lg:grid-cols-3">
        {(["wp", "dr", "js"] as const).map((k) => (
          <div key={k} className="rounded-xl border border-[var(--d-line)] bg-[var(--d-paper)] p-3 text-xs">
            <div className="grid grid-cols-[52px_1fr] items-center gap-1.5">
              <span className="text-[var(--d-muted)]">Code</span>
              <input defaultValue={d[k].abbr} onBlur={(e) => patch("docs", { [k]: { ...d[k], abbr: e.target.value.trim().slice(0, 6) || d[k].abbr } })} className="d-input !py-1 text-xs" />
              <span className="text-[var(--d-muted)]">Singular</span>
              <input defaultValue={d[k].one} onBlur={(e) => patch("docs", { [k]: { ...d[k], one: e.target.value.trim() || d[k].one } })} className="d-input !py-1 text-xs" />
              <span className="text-[var(--d-muted)]">Plural</span>
              <input defaultValue={d[k].many} onBlur={(e) => patch("docs", { [k]: { ...d[k], many: e.target.value.trim() || d[k].many } })} className="d-input !py-1 text-xs" />
              <span className="text-[var(--d-muted)]">Maximum</span>
              <input type="number" min={0} defaultValue={d[k].max || ""} placeholder="No limit" onBlur={(e) => patch("docs", { [k]: { ...d[k], max: Math.max(0, Number(e.target.value) || 0) } })} className="d-input !py-1 text-xs" />
            </div>
          </div>
        ))}
        <div className="space-y-2 rounded-xl border border-[var(--d-line)] bg-[var(--d-paper)] p-3 text-xs">
          <div className="flex items-center justify-between"><span>Approve papers first<Info text="Papers submitted by delegates wait for a chair's approval." /></span><Toggle on={d.approve} onChange={(v) => patch("docs", { approve: v })} /></div>
          <label className="block text-[var(--d-muted)]">Sponsors label</label>
          <input defaultValue={d.sponsorsLabel} onBlur={(e) => patch("docs", { sponsorsLabel: e.target.value.trim() || "Signatories" })} className="d-input !py-1 text-xs" placeholder="Sponsors" />
        </div>
      </div>
    </div>
  );
}

function Voting() {
  return (
    <div>
      <H title="Voting rules" sub="What it takes to pass a resolution." />
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="d-card p-4"><Sub icon={Gavel} title="Pass threshold" /><ThresholdPanel /></div>
        <div className="d-card p-4"><Sub icon={Check} title="Abstentions & ballot" /><AbstainPanel /></div>
        <div className="d-card p-4"><Sub icon={Users} title="How delegations vote" /><DevicesPanel /></div>
      </div>
    </div>
  );
}

function Points() {
  const { state } = useR();
  const patch = usePatch();
  const p = state.settings.points;
  const [newF, setNewF] = useState("");
  const setSrc = (k: keyof typeof p.src, v: Partial<{ on: boolean; pts: number }>) => patch("points", { src: { ...p.src, [k]: { ...p.src[k], ...v } } });
  const setFactors = (factors: typeof p.quality.factors) => patch("points", { quality: { ...p.quality, factors } });
  const pct = p.blend;
  return (
    <div>
      <H title="Points and ranking" sub="How delegates are scored and ranked for awards." />
      <div className="grid gap-5 lg:grid-cols-[1fr_auto_1fr]">
        <div>
          <Sub icon={Star} title="Score sources" info="Objective points recorded automatically from the session." />
          <ul className="space-y-1">
            {(Object.keys(p.src) as (keyof typeof p.src)[]).map((k) => (
              <li key={k} className="flex items-center gap-2 rounded-xl border border-[var(--d-line)] bg-[var(--d-paper)] px-2.5 py-1.5 text-xs">
                <Toggle on={p.src[k].on} onChange={(v) => setSrc(k, { on: v })} label={SCORE_LABELS[k]} />
                <span className={cn("flex-1 font-medium", !p.src[k].on && "text-[var(--d-muted)]")}>{SCORE_LABELS[k]}</span>
                <button aria-label="Fewer points" onClick={() => setSrc(k, { pts: Math.max(0, p.src[k].pts - 1) })} className="rounded border border-[var(--d-line)] px-1.5">−</button>
                <span className="w-8 text-center font-black tnum">{p.src[k].pts}</span>
                <span className="text-[9px] text-[var(--d-muted)]">pts</span>
                <button aria-label="More points" onClick={() => setSrc(k, { pts: Math.min(100, p.src[k].pts + 1) })} className="rounded border border-[var(--d-line)] px-1.5">+</button>
              </li>
            ))}
          </ul>
        </div>
        <div className="flex flex-col items-center justify-center py-4">
          <div className="relative flex h-44 w-44 items-center justify-center rounded-full" style={{ background: `conic-gradient(var(--d-side) ${pct * 3.6}deg, var(--d-gold) 0)` }}>
            <div className="flex h-36 w-36 flex-col items-center justify-center rounded-full bg-[var(--d-bg)] text-center">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--d-muted)]">Ranking blend</span>
              <span className="text-2xl font-black tnum">{pct} / {100 - pct}</span>
              <span className="text-[9px] text-[var(--d-muted)]">Objective · Quality</span>
            </div>
          </div>
          <input type="range" min={0} max={100} step={5} value={pct} onChange={(e) => patch("points", { blend: Number(e.target.value) })} className="mt-3 w-44 accent-[var(--d-maroon)]" aria-label="Objective share of the ranking" />
        </div>
        <div>
          <Sub icon={Star} title="Quality factors" info="Chairs rate each speech on these factors in the commenter view." />
          <div className="mb-2 flex items-center justify-between rounded-xl border border-[var(--d-line)] bg-[var(--d-paper)] px-3 py-2 text-xs">Rate speeches <Toggle on={p.quality.on} onChange={(v) => patch("points", { quality: { ...p.quality, on: v } })} /></div>
          <ul className="space-y-1">
            {p.quality.factors.map((f) => (
              <li key={f.id} className="flex items-center gap-2 rounded-xl border border-[var(--d-line)] bg-[var(--d-paper)] px-3 py-1.5 text-xs">
                <input defaultValue={f.name} onBlur={(e) => setFactors(p.quality.factors.map((x) => (x.id === f.id ? { ...x, name: e.target.value.trim() || x.name } : x)))} className="min-w-0 flex-1 bg-transparent font-medium focus:outline-none" aria-label="Factor name" />
                <Toggle on={f.on} onChange={(v) => setFactors(p.quality.factors.map((x) => (x.id === f.id ? { ...x, on: v } : x)))} />
                <button aria-label={`Delete ${f.name}`} onClick={() => setFactors(p.quality.factors.filter((x) => x.id !== f.id))} className="text-[var(--d-muted)] hover:text-[var(--d-maroon)]"><Trash2 size={12} /></button>
              </li>
            ))}
          </ul>
          <div className="mt-1.5 flex gap-1.5">
            <input value={newF} onChange={(e) => setNewF(e.target.value)} placeholder="Add factor" className="d-input !py-1 text-xs" onKeyDown={(e) => { if (e.key === "Enter" && newF.trim()) { setFactors([...p.quality.factors, { id: uid("f"), name: newF.trim(), on: true }]); setNewF(""); } }} />
            <button onClick={() => { if (newF.trim()) { setFactors([...p.quality.factors, { id: uid("f"), name: newF.trim(), on: true }]); setNewF(""); } }} className="d-btn d-btn-ink d-btn-sm"><Plus size={12} /></button>
          </div>
          <div className="mt-3 text-xs">
            <div className="flex justify-between"><span className="font-semibold">Rating scale max</span><b className="tnum">0–{p.quality.max}</b></div>
            <input type="range" min={2} max={100} value={p.quality.max} onChange={(e) => patch("points", { quality: { ...p.quality, max: Number(e.target.value) } })} className="w-full accent-[var(--d-maroon)]" aria-label="Rating scale maximum" />
          </div>
          <div className="mt-3 flex items-center justify-between rounded-xl border border-[var(--d-line)] bg-[var(--d-paper)] px-3 py-2 text-xs">Ask for marks after each speech <Toggle on={p.ask} onChange={(v) => patch("points", { ask: v })} /></div>
          <div className="mt-1.5 flex items-center justify-between gap-2 rounded-xl border border-[var(--d-line)] bg-[var(--d-paper)] px-3 py-2 text-xs">
            <span>Marks for a Parliamentary Inquiry / Clarification (ROP)</span>
            <input type="number" min={0} max={100} value={p.pointMarks} onChange={(e) => patch("points", { pointMarks: Number(e.target.value) })} className="d-input !w-16 !py-1 text-center text-xs" aria-label="Marks for a point" />
          </div>
          <div className="mt-1.5 flex items-center justify-between gap-2 rounded-xl border border-[var(--d-line)] bg-[var(--d-paper)] px-3 py-2 text-xs">
            <span>Marks taken off for a missing Point of Information source</span>
            <input type="number" min={0} max={100} value={p.sourcePenalty} onChange={(e) => patch("points", { sourcePenalty: Number(e.target.value) })} className="d-input !w-16 !py-1 text-center text-xs" aria-label="Marks taken off for a missing source" />
          </div>
        </div>
      </div>
    </div>
  );
}

function People() {
  const { state, dispatch } = useR();
  const { people } = usePeople();
  const [q, setQ] = useState("");
  const members = Object.entries(state.members);
  const waiting = members.filter(([, m]) => m.status === "waiting");
  const onlineSeat = new Set(people.filter((p) => p.kind === "delegate" && p.online).map((p) => p.seatId));
  const joinedSeat = new Set(members.filter(([, m]) => m.kind === "delegate" && m.status === "in").map(([, m]) => m.seat));
  const seats = [...state.seats].sort((a, b) => a.name.localeCompare(b.name)).filter((x) => x.name.toLowerCase().includes(q.toLowerCase()));
  const advisors = members.filter(([, m]) => m.kind === "advisor" && m.status !== "out");
  return (
    <div>
      <H title="People in the room" sub="Everyone connected right now." />
      <div className="flex flex-wrap gap-3">
        {state.chairs.map((c) => {
          const on = people.some((p) => p.kind === "chair" && p.chairId === c.id && p.online);
          return (
            <div key={c.id} className="flex flex-col items-center text-[10px]">
              <span className={cn("rounded-full p-0.5", on ? "ring-2 ring-[var(--d-gold)]" : "")}><Flag iso={null} name={c.name} size={36} /></span>
              <b className="mt-1">{c.name}</b>
              <span className="text-[var(--d-muted)]">{state.moderator === c.id ? "(moderating)" : on ? "(online)" : "(offline)"}</span>
            </div>
          );
        })}
      </div>
      {waiting.length > 0 && (
        <>
          <Sub icon={Users} title={`Waiting room · ${waiting.length}`} />
          <ul className="space-y-1">
            {waiting.map(([id, m]) => {
              const x = state.seats.find((s) => s.id === m.seat);
              return (
                <li key={id} className="flex items-center gap-2 rounded-xl border border-[var(--d-gold)]/50 bg-[var(--d-gold-soft)] px-3 py-2 text-sm">
                  <Flag iso={x?.iso} name={x?.name ?? m.name} size={24} />
                  <span className="flex-1"><b>{x?.name}</b> <span className="text-xs text-[var(--d-muted)]">{m.name !== x?.name ? m.name : ""}</span></span>
                  <button onClick={() => dispatch({ type: "member.approve", id })} className="d-btn d-btn-ink d-btn-sm"><Check size={12} /> Let in</button>
                  <button onClick={() => dispatch({ type: "member.remove", id })} className="d-btn d-btn-ghost d-btn-sm">Deny</button>
                </li>
              );
            })}
          </ul>
        </>
      )}
      <div className="mt-6 flex items-center justify-between">
        <h3 className="flex items-center gap-1.5 text-sm font-extrabold"><Users size={14} className="text-[var(--d-gold-2)]" /> Delegations</h3>
        <span className="text-xs text-[var(--d-muted)]">{joinedSeat.size} of {state.seats.length} joined</span>
      </div>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a delegation" className="d-input mt-2 !py-1.5 text-xs sm:max-w-[240px]" />
      <ul className="mt-2 grid gap-x-4 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
        {seats.map((x) => {
          const mem = members.filter(([, m]) => m.seat === x.id && m.status === "in");
          return (
            <li key={x.id} className="group flex items-center gap-2 rounded-lg px-2 py-1 text-xs hover:bg-[var(--d-paper)]">
              <Flag iso={x.iso} name={x.name} size={20} />
              <span className={cn("h-1.5 w-1.5 rounded-full", onlineSeat.has(x.id) ? "bg-[var(--d-gold)]" : joinedSeat.has(x.id) ? "bg-[var(--d-line-2)]" : "bg-transparent ring-1 ring-[var(--d-line-2)]")} title={onlineSeat.has(x.id) ? "Online" : joinedSeat.has(x.id) ? "Joined, not active" : "Not joined yet"} />
              <span className="flex-1 truncate">{x.name}</span>
              {mem.length > 0 && <button aria-label={`Remove ${x.name}'s device`} title="Remove device" onClick={() => mem.forEach(([id]) => dispatch({ type: "member.remove", id }))} className="hidden text-[var(--d-muted)] hover:text-[var(--d-maroon)] group-hover:block"><UserX size={12} /></button>}
            </li>
          );
        })}
      </ul>
      {advisors.length > 0 && (
        <>
          <Sub icon={Users} title="Faculty advisors" />
          <ul className="flex flex-wrap gap-2 text-xs">
            {advisors.map(([id, m]) => <li key={id} className="d-chip">{m.name}<button aria-label="Remove" onClick={() => dispatch({ type: "member.remove", id })}><X size={10} /></button></li>)}
          </ul>
        </>
      )}
    </div>
  );
}
