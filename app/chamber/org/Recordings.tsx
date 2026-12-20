"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Disc, ExternalLink, RotateCcw } from "lucide-react";
import { cn } from "@/lib/utils";
import { Spinner } from "../_components/ui";
import { daisFetch, toast } from "../_lib/store";

interface Rec {
  id: string;
  day: number;
  status: "recording" | "saving" | "saved" | "failed";
  startedAt: number;
  driveUrl: string | null;
  error: string | null;
  code: string;
  committee: string;
  conference: string | null;
  canRetry: boolean;
}

const STATUS: Record<Rec["status"], [string, string]> = {
  recording: ["Recording now", "bg-[var(--d-maroon)] text-white"],
  saving: ["Saving", "bg-[var(--d-gold-soft)] text-[var(--d-gold-2)]"],
  saved: ["In Drive", "bg-emerald-700 text-white"],
  failed: ["Not saved", "bg-[var(--d-maroon-soft)] text-[var(--d-maroon)]"],
};

/** Session recordings and whether each reached Google Drive. With `code`, one committee's; without, all. */
export function Recordings({ code }: { code?: string }) {
  const [data, setData] = useState<{ enabled: boolean; recordings: Rec[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await daisFetch(`/api/dais/org/recordings${code ? `?code=${code}` : ""}`));
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [code]);
  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    const id = setInterval(() => document.visibilityState === "visible" && void load(), 20_000);
    return () => { clearTimeout(first); clearInterval(id); };
  }, [load]);

  async function retry(id: string) {
    setBusy(id);
    try {
      const r = await daisFetch<{ ok: boolean; error?: string }>("/api/dais/org/recordings", { method: "POST", json: { id } });
      toast(r.ok ? "Saved to Google Drive" : `Still not saved: ${r.error}`, r.ok ? "ok" : "error");
      await load();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="d-deck !p-4" data-testid="recordings">
      <h3 className="flex items-center gap-2 text-sm font-extrabold">
        <Disc size={14} className="text-[var(--d-gold-2)]" /> Recordings
        {data && <span className="rounded-full bg-[var(--d-bg-2)] px-2 text-[10px]">{data.recordings.length}</span>}
      </h3>
      {data && !data.enabled && (
        <p className="mt-2 flex items-start gap-2 rounded-xl bg-[var(--d-maroon-soft)] px-3 py-2 text-xs font-semibold text-[var(--d-maroon)]" data-testid="drive-off">
          <AlertTriangle size={14} className="mt-0.5 shrink-0" /> Google Drive is not connected, so sessions are not being recorded.
        </p>
      )}
      {err && <p className="mt-2 text-xs font-semibold text-[var(--d-maroon)]">{err}</p>}
      {!data && !err && <div className="py-4 text-center"><Spinner /></div>}
      {data?.recordings.length === 0 && <p className="mt-2 text-xs text-[var(--d-muted)]">No recordings yet.</p>}
      {!!data?.recordings.length && (
        <ul className={cn("mt-2 space-y-1.5", code && "d-scroll max-h-[300px] overflow-y-auto")}>
          {data.recordings.map((r) => (
            <li key={r.id} className="rounded-xl bg-[var(--d-bg)] px-3 py-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 flex-1">
                  {!code && <span className="block truncate font-bold">{r.committee}{r.conference ? <span className="font-normal text-[var(--d-muted)]"> · {r.conference}</span> : null}</span>}
                  <span className={code ? "font-semibold" : "text-[var(--d-muted)]"}>Day {r.day} · {new Date(r.startedAt).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
                </span>
                <span className={cn("rounded-full px-2 py-0.5 text-[9px] font-bold uppercase", STATUS[r.status]?.[1])}>{STATUS[r.status]?.[0] ?? r.status}</span>
                {r.driveUrl && <a href={r.driveUrl} target="_blank" rel="noreferrer" className="d-btn d-btn-ink d-btn-sm" title="Opens for the Google account that owns the recordings folder"><ExternalLink size={12} /> Open</a>}
                {r.canRetry && <button onClick={() => void retry(r.id)} disabled={busy === r.id} className="d-btn d-btn-maroon d-btn-sm" data-testid="rec-retry">{busy === r.id ? <Spinner /> : <RotateCcw size={12} />} Retry</button>}
              </div>
              {r.status !== "saved" && r.error && <p className="mt-1 text-[11px] text-[var(--d-maroon)]">{r.error}{r.canRetry ? " The audio is kept and is retried by itself." : ""}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
