"use client";

import { useCallback, useEffect, useState } from "react";
import { Activity, Building2, Disc, LayoutGrid, LogOut, Wand2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { Brand } from "../_components/Brand";
import { PageLoader, Spinner } from "../_components/ui";
import { daisFetch, toast } from "../_lib/store";
import { Overview } from "./Overview";
import { DrAlerts } from "./DrAlerts";
import { Committees, type OrgRoom } from "./Committees";
import { SetupWizard } from "./Setup";
import { Recordings } from "./Recordings";
import { ConferenceTab, getConferenceId, setConferenceId } from "./Conference";

type Tab = "conference" | "live" | "committees" | "recordings" | "setup";
const TABS: { k: Tab; label: string; icon: typeof Activity }[] = [
  { k: "conference", label: "Conference", icon: Building2 },
  { k: "live", label: "Live floor", icon: Activity },
  { k: "committees", label: "Committees", icon: LayoutGrid },
  { k: "recordings", label: "Recordings", icon: Disc },
  { k: "setup", label: "Set up", icon: Wand2 },
];

export default function OrganizerPage() {
  const [state, setState] = useState<"loading" | "signin" | "forbidden" | "error" | "ok">("loading");
  const [rooms, setRooms] = useState<OrgRoom[]>([]);
  const [email, setEmail] = useState("");
  const [forbiddenMsg, setForbiddenMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [tab, setTabState] = useState<Tab>("live");
  const [conferenceId, setConferenceIdState] = useState<string | null>(null);
  const [conference, setConference] = useState<string | null>(null);

  const selectConference = useCallback((id: string | null, title?: string) => {
    setConferenceId(id);
    setConferenceIdState(id);
    if (!id) setConference(null);
    else if (title) setConference(title);
  }, []);

  const setTab = (t: Tab) => {
    setTabState(t);
    try {
      history.replaceState(null, "", `#${t}`);
    } catch {
      /* ignore */
    }
  };

  const load = useCallback(async () => {
    setState("loading");
    setErrorMsg("");
    try {
      const r = await daisFetch<{ rooms: OrgRoom[]; email: string }>("/api/dais/rooms");
      setRooms(r.rooms);
      setEmail(r.email);
      setState("ok");
    } catch (e) {
      const err = e as { status?: number; message: string };
      if (err.status === 401) setState("signin");
      else if (err.status === 403) {
        setForbiddenMsg(err.message);
        setState("forbidden");
      } else {
        setErrorMsg(err.message || "Could not load the Secretariat General desk.");
        setState("error");
      }
    }
  }, []);
  useEffect(() => {
    const id = setTimeout(() => {
      const savedConf = getConferenceId();
      setConferenceIdState(savedConf);
      const h = location.hash.slice(1) as Tab;
      if (TABS.some((t) => t.k === h)) setTabState(h);
      else if (!savedConf) setTabState("conference");
      void load();
    }, 0);
    return () => clearTimeout(id);
  }, [load]);

  async function signOut() {
    try {
      await daisFetch("/api/session/auth/logout", { method: "POST" });
    } catch {
      /* ignore */
    }
    location.reload();
  }

  return (
    <div className="d-stage min-h-[100dvh]">
      <header className="sticky top-0 z-30 border-b border-[var(--d-line)] bg-[var(--d-bg)]/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3 px-4 py-3 sm:px-6">
          <Brand />
          <span className="hidden rounded-full bg-[var(--d-ink)] px-2.5 py-1 text-[10px] font-bold uppercase tracking-widest text-white sm:inline">Secretariat General desk</span>
          {state === "ok" && conference && tab !== "conference" && (
            <button onClick={() => setTab("conference")} className="hidden max-w-[220px] truncate rounded-full border border-[var(--d-line)] px-2.5 py-1 text-[11px] font-bold md:inline" title="Change conference">{conference}</button>
          )}
          {state === "ok" && (
            <nav className="d-tray order-3 w-full overflow-x-auto sm:order-none sm:ml-auto sm:w-auto" aria-label="Secretariat General">
              {TABS.map(({ k, label, icon: I }) => (
                <button key={k} onClick={() => setTab(k)} data-testid={`tab-${k}`} className={cn("flex h-9 shrink-0 items-center gap-1.5 rounded-[0.7rem] px-3.5 text-[12px] font-bold transition", tab === k ? "bg-[var(--d-ink)] text-white" : "text-[var(--d-ink)] hover:bg-[var(--d-paper)]")}>
                  <I size={14} /> {label}
                  {k === "committees" && rooms.length > 0 && <span className={cn("rounded-full px-1.5 text-[10px]", tab === k ? "bg-white/20" : "bg-[var(--d-paper)]")}>{rooms.length}</span>}
                </button>
              ))}
            </nav>
          )}
          {email && (
            <div className="ml-auto flex items-center gap-2 sm:ml-0">
              <span className="hidden max-w-[180px] truncate text-xs text-[var(--d-muted)] lg:block">{email}</span>
              <button onClick={() => void signOut()} className="d-btn d-btn-ghost d-btn-sm" aria-label="Sign out" title="Sign out"><LogOut size={12} /></button>
            </div>
          )}
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 pb-20 pt-6 sm:px-6">
        {state === "loading" && (
          <PageLoader className="py-24" />
        )}
        {state === "signin" && <SignIn onDone={load} />}
        {state === "forbidden" && (
          <div className="d-card mx-auto mt-10 max-w-md p-8 text-center">
            <h1 className="text-xl font-extrabold">Secretariat General access needed</h1>
            <p className="mt-2 text-sm text-[var(--d-muted)]">{forbiddenMsg}</p>
            <p className="mt-4 text-sm text-[var(--d-muted)]">Chairs and delegates join with a session code instead.</p>
            <a href="/chamber" className="d-btn d-btn-ink mt-5">Join with a code</a>
          </div>
        )}
        {state === "error" && (
          <div className="d-card mx-auto mt-10 max-w-md p-8 text-center">
            <h1 className="text-xl font-extrabold">Could not load the Secretariat General desk</h1>
            <p className="mt-2 text-sm text-[var(--d-muted)]">{errorMsg}</p>
            <button type="button" onClick={() => void load()} className="d-btn d-btn-maroon mt-5">Retry</button>
          </div>
        )}
        {state === "ok" && (
          <div className={tab === "conference" ? "" : "hidden"}>
            <ConferenceTab conferenceId={conferenceId} onSelectId={selectConference} onChange={setConference} />
          </div>
        )}
        {state === "ok" && <DrAlerts />}
        {state === "ok" && tab === "live" && <Overview onSetup={() => setTab("setup")} />}
        {state === "ok" && tab === "committees" && <Committees rooms={rooms} reload={load} onSetup={() => setTab("setup")} />}
        {state === "ok" && tab === "recordings" && <Recordings />}
        {state === "ok" && tab === "setup" && (
          <SetupWizard
            onCreatedConference={(id, title) => selectConference(id, title)}
            onOpenConference={() => { void load(); setTab("conference"); }}
            onDone={() => { void load(); setTab("committees"); }}
          />
        )}
      </main>
    </div>
  );
}

function SignIn({ onDone }: { onDone: () => void }) {
  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState("");
  async function request(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await daisFetch<{ message: string; devCode?: string }>("/api/session/auth/request-code", { method: "POST", json: { email } });
      setInfo(r.message);
      if (r.devCode) setCode(r.devCode);
      setStep("code");
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }
  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await daisFetch("/api/session/auth/verify", { method: "POST", json: { email, code } });
      onDone();
    } catch (err) {
      toast((err as Error).message, "error");
      setBusy(false);
    }
  }
  return (
    <div className="d-card mx-auto mt-8 max-w-md p-7">
      <h1 className="text-2xl font-extrabold tracking-tight">Secretariat General sign-in</h1>
      <p className="mt-1 text-sm text-[var(--d-muted)]">Use your SMJMUN Live Command account (Secretariat, committee heads and chairpersons).</p>
      {step === "email" ? (
        <form onSubmit={request} className="mt-5 space-y-3">
          <label className="d-label" htmlFor="em">Email</label>
          <input id="em" type="email" required className="d-input" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@smjmun.com" />
          <button className="d-btn d-btn-maroon w-full" disabled={busy}>{busy && <Spinner />} Send sign-in code</button>
        </form>
      ) : (
        <form onSubmit={verify} className="mt-5 space-y-3">
          {info && <p className="text-sm text-[var(--d-muted)]">{info}</p>}
          <label className="d-label" htmlFor="cd">6-digit code</label>
          <input id="cd" inputMode="numeric" required className="d-input text-center text-xl font-bold tracking-[0.4em]" value={code} onChange={(e) => setCode(e.target.value)} />
          <button className="d-btn d-btn-maroon w-full" disabled={busy}>{busy && <Spinner />} Sign in</button>
          <button type="button" className="w-full text-xs text-[var(--d-muted)] underline" onClick={() => setStep("email")}>Use a different email</button>
        </form>
      )}
    </div>
  );
}
