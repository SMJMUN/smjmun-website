"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, Check, Gavel, GraduationCap, MessageSquareText, Search, UserRound } from "lucide-react";
import { cn } from "@/lib/utils";
import { Brand } from "../_components/Brand";
import { CommitteeIcon, Flag, Spinner } from "../_components/ui";
import { daisFetch, loadSeat, saveSeat, toast } from "../_lib/store";

interface Info {
  code: string;
  phase: string;
  committee: { short: string; full: string; icon: string | null; topic: string };
  chairs: { id: string; name: string; role?: string }[];
  moderator: string | null;
  counts: { present: number; total: number };
  flags: { name: string; iso: string | null }[];
  seats: { id: string; name: string; iso: string | null; observer: boolean; joined: boolean; person?: string | null }[];
  approval: boolean;
}

export default function JoinPage() {
  return (
    <Suspense fallback={null}>
      <Join />
    </Suspense>
  );
}

function Join() {
  const router = useRouter();
  const params = useSearchParams();
  const [code, setCode] = useState((params.get("code") ?? "").toUpperCase());
  const [info, setInfo] = useState<Info | null>(null);
  const [loading, setLoading] = useState(!!params.get("code"));
  const [role, setRole] = useState<"delegate" | "chair" | "advisor">((params.get("as") as "chair") ?? "delegate");

  async function find(c = code) {
    const x = c.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!x) return;
    try {
      const r = await daisFetch<Info>(`/api/dais/r/${x}`);
      setInfo(r);
      setCode(r.code);
      const existing = loadSeat(r.code);
      if (existing && params.get("fresh") !== "1") {
        router.replace(`/chamber/r/${r.code}`);
      }
    } catch (e) {
      toast((e as { status?: number }).status === 404 ? "No session with that code. Check the code on the screen." : (e as Error).message, "error");
      setInfo(null);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    const initial = params.get("code");
    if (!initial) return;
    const id = setTimeout(() => void find(initial), 0);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="d-stage min-h-[100dvh]">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-4 py-5 sm:px-6">
        <Brand />
      </header>
      <main className="mx-auto max-w-5xl px-4 pb-16 sm:px-6">
        {!info ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setLoading(true);
              void find();
            }}
            className="d-card mx-auto mt-10 max-w-md p-7"
          >
            <h1 className="text-2xl font-extrabold tracking-tight">Join a session</h1>
            <p className="mt-1 text-sm text-[var(--d-muted)]">Type the session code shown by your chairs.</p>
            <input
              autoFocus
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="9YV8KG"
              maxLength={8}
              aria-label="Session code"
              className="d-input mt-5 text-center font-mono text-3xl font-bold tracking-[0.35em]"
            />
            <button className="d-btn d-btn-maroon mt-4 w-full" disabled={loading || !code.trim()}>
              {loading && <Spinner />} Find session
            </button>
          </form>
        ) : (
          <div className="grid gap-5 lg:grid-cols-[340px_1fr]">
            <SessionCard info={info} />
            <div className="d-card p-5 sm:p-6">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-[var(--d-muted)]">Session code</span>
                <span className="flex items-center gap-1 text-xs font-semibold text-[var(--d-gold-2)]"><Check size={13} /> Session found</span>
              </div>
              <div className="mb-5 rounded-xl border border-[var(--d-line)] bg-[var(--d-bg)] py-2 text-center font-mono text-2xl font-bold tracking-[0.35em]">{info.code}</div>
              <div className="d-label">Join as</div>
              <div className="mb-5 grid grid-cols-3 gap-2">
                {(
                  [
                    ["delegate", UserRound, "Delegate", "Join as a country delegation"],
                    ["chair", Gavel, "Chair", "Executive Board panel"],
                    ["advisor", GraduationCap, "Faculty advisor", "Observer view for advisors"],
                  ] as const
                ).map(([k, Icon, label, sub]) => (
                  <button
                    key={k}
                    onClick={() => setRole(k)}
                    className={cn(
                      "rounded-xl border p-3 text-left transition",
                      role === k ? "border-[var(--d-ink)] bg-[var(--d-ink)] text-white" : "border-[var(--d-line)] bg-[var(--d-paper)] hover:border-[var(--d-gold)]"
                    )}
                  >
                    <Icon size={16} className={role === k ? "text-[var(--d-gold)]" : "text-[var(--d-gold-2)]"} />
                    <div className="mt-1.5 text-[11px] font-extrabold uppercase tracking-wide">{label}</div>
                    <div className={cn("text-[10px] leading-tight", role === k ? "text-white/60" : "text-[var(--d-muted)]")}>{sub}</div>
                  </button>
                ))}
              </div>
              {role === "delegate" && <DelegateJoin info={info} />}
              {role === "chair" && <ChairJoin info={info} />}
              {role === "advisor" && <AdvisorJoin info={info} />}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

function SessionCard({ info }: { info: Info }) {
  return (
    <div className="d-card h-fit p-6">
      <div className="flex items-center gap-3">
        <CommitteeIcon icon={info.committee.icon} size={52} />
        <div className="min-w-0">
          <div className="truncate text-2xl font-extrabold tracking-tight">{info.committee.short || "Committee"}</div>
          <div className="truncate text-xs text-[var(--d-muted)]">{info.committee.full}</div>
        </div>
      </div>
      {info.committee.topic && <p className="mt-4 text-sm font-semibold">{info.committee.topic}</p>}
      <div className="mt-4 flex items-center gap-3">
        <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--d-muted)]">In session</span>
        <span className="text-2xl font-black tnum">{info.counts.present}</span>
        <span className="text-xs text-[var(--d-muted)]">of {info.counts.total} present</span>
      </div>
      <div className="mt-2 flex -space-x-1.5">
        {info.flags.map((f) => (
          <Flag key={f.name} iso={f.iso} name={f.name} size={24} ring />
        ))}
        {info.counts.present > info.flags.length && <span className="ml-3 self-center text-xs text-[var(--d-muted)]">+{info.counts.present - info.flags.length}</span>}
      </div>
      {info.chairs.length > 0 && (
        <p className="mt-4 text-xs text-[var(--d-muted)]">
          Chaired by <span className="font-semibold text-[var(--d-ink)]">{info.chairs.map((c) => c.name).join(" and ")}</span>
        </p>
      )}
    </div>
  );
}

function useJoin(info: Info) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function join(body: Record<string, unknown>) {
    setBusy(true);
    try {
      const r = await daisFetch<{ token: string; kind: "chair" | "delegate" | "advisor"; name: string; chairId?: string; seat?: string }>(`/api/dais/r/${info.code}/join`, { method: "POST", json: body });
      saveSeat(info.code, { token: r.token, kind: r.kind, name: r.name, chairId: r.chairId, seat: r.seat });
      router.push(`/chamber/r/${info.code}`);
    } catch (e) {
      toast((e as Error).message, "error");
      setBusy(false);
    }
  }
  return { busy, join };
}

function DelegateJoin({ info }: { info: Info }) {
  const [q, setQ] = useState("");
  const [seat, setSeat] = useState<string | null>(null);
  const [name, setName] = useState("");
  const { busy, join } = useJoin(info);
  const list = useMemo(() => info.seats.filter((s) => [s.name, s.person ?? ""].some((x) => x.toLowerCase().includes(q.trim().toLowerCase()))).sort((a, b) => a.name.localeCompare(b.name)), [info.seats, q]);
  return (
    <div>
      <div className="d-label">Your delegation</div>
      <div className="relative mb-2">
        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--d-muted)]" />
        <input className="d-input pl-8" placeholder="Find your country or your name…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="d-scroll grid max-h-[300px] grid-cols-2 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-3">
        {list.map((s) => (
          <button
            key={s.id}
            onClick={() => {
              setSeat(s.id);
              if (s.person && (!name || info.seats.some((x) => x.person === name))) setName(s.person);
            }}
            data-testid={`seat-${s.name}`}
            className={cn("flex items-center gap-2 rounded-xl border px-2.5 py-2 text-left text-sm transition", seat === s.id ? "border-[var(--d-maroon)] bg-[var(--d-maroon-soft)]" : "border-[var(--d-line)] bg-[var(--d-paper)] hover:border-[var(--d-gold)]")}
          >
            <Flag iso={s.iso} name={s.name} size={22} />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{s.name}</span>
              {s.person && <span className="block truncate text-[11px] text-[var(--d-muted)]">{s.person}</span>}
            </span>
            {s.joined && <span className="text-[9px] font-bold uppercase text-[var(--d-gold-2)]">joined</span>}
          </button>
        ))}
      </div>
      <label className="d-label mt-4" htmlFor="nm">Your name (optional)</label>
      <input id="nm" className="d-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Aanya Sharma" maxLength={80} />
      {info.approval && <p className="mt-2 text-xs text-[var(--d-muted)]">The chairs will let you in from their screen.</p>}
      <button className="d-btn d-btn-maroon mt-4 w-full" disabled={!seat || busy} onClick={() => join({ kind: "delegate", seat, name: name.trim() || undefined })}>
        {busy && <Spinner />} Join as delegate <ArrowRight size={14} />
      </button>
    </div>
  );
}

function ChairJoin({ info }: { info: Info }) {
  const [mode, setMode] = useState<"moderator" | "commenter">(info.moderator ? "commenter" : "moderator");
  const [chairId, setChairId] = useState<string | null>(info.chairs[0]?.id ?? null);
  const [newName, setNewName] = useState("");
  const [isNew, setIsNew] = useState(info.chairs.length === 0);
  const [password, setPassword] = useState("");
  const { busy, join } = useJoin(info);
  return (
    <div>
      <div className="d-label">How will you chair?</div>
      <div className="mb-4 grid grid-cols-2 gap-2">
        {(
          [
            ["moderator", Gavel, "Moderator", "Runs the floor. Holds the gavel, calls speakers, runs timers and motions.", "One moderator at a time"],
            ["commenter", MessageSquareText, "Commenter", "Follows along and writes private notes and ratings on each speech.", "Any number of commenters"],
          ] as const
        ).map(([k, Icon, title, text, foot]) => (
          <button key={k} onClick={() => setMode(k)} className={cn("rounded-xl border p-3 text-left transition", mode === k ? "border-[var(--d-gold)] bg-[var(--d-gold-soft)] ring-2 ring-[var(--d-gold)]/40" : "border-[var(--d-line)] bg-[var(--d-paper)] hover:border-[var(--d-gold)]")}>
            <div className="flex items-center gap-2 text-sm font-extrabold"><Icon size={15} className="text-[var(--d-maroon)]" /> {title}</div>
            <p className="mt-1 text-[11px] leading-snug text-[var(--d-muted)]">{text}</p>
            <p className="mt-2 text-[10px] font-bold text-[var(--d-ink)]">{foot}</p>
          </button>
        ))}
      </div>
      <div className="d-label">Which chair are you?</div>
      <div className="mb-3 flex flex-wrap gap-1.5">
        {info.chairs.map((c) => (
          <button key={c.id} onClick={() => { setChairId(c.id); setIsNew(false); }} className={cn("d-chip", !isNew && chairId === c.id && "d-chip-on")}>
            {c.name}
            {c.role && <span className="text-[10px] font-medium opacity-60">· {c.role}</span>}
            {info.moderator === c.id && <Gavel size={11} className="text-[var(--d-gold)]" />}
          </button>
        ))}
        <button onClick={() => setIsNew(true)} className={cn("d-chip", isNew && "d-chip-on")}>+ New name</button>
      </div>
      {isNew && <input className="d-input mb-3" placeholder="Your name" value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={60} />}
      <label className="d-label" htmlFor="pw">Chair code</label>
      <input id="pw" type="password" inputMode="numeric" className="d-input font-mono tracking-[0.3em]" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••" maxLength={20} />
      <button
        className="d-btn d-btn-maroon mt-4 w-full"
        disabled={busy || !password || (isNew ? !newName.trim() : !chairId)}
        onClick={() => join({ kind: "chair", password, mode, ...(isNew ? { chairName: newName.trim() } : { chairId }) })}
      >
        {busy && <Spinner />} Open Executive Board panel <ArrowRight size={14} />
      </button>
    </div>
  );
}

function AdvisorJoin({ info }: { info: Info }) {
  const [name, setName] = useState("");
  const { busy, join } = useJoin(info);
  return (
    <div>
      <p className="mb-3 text-sm text-[var(--d-muted)]">Follow the committee live: speakers, motions, documents and votes. View only.</p>
      <label className="d-label" htmlFor="an">Your name</label>
      <input id="an" className="d-input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="e.g. Ms. Kapoor, Delhi Public School" />
      <button className="d-btn d-btn-maroon mt-4 w-full" disabled={busy || !name.trim()} onClick={() => join({ kind: "advisor", name: name.trim() })}>
        {busy && <Spinner />} Join as faculty advisor <ArrowRight size={14} />
      </button>
    </div>
  );
}
