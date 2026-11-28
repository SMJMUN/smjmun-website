"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import type { RoomState } from "@/lib/dais/types";
import { migrate } from "@/lib/dais/defaults";
import { Spinner } from "../../../_components/ui";
import { Report } from "../../../_components/report/Report";
import { daisFetch, loadSeat } from "../../../_lib/store";

/**
 * Printable committee report. Opened by a chair from the console (uses the
 * chair's seat token) or by an organizer / Committee Head from the organizer
 * page (uses their SMJ Live Command sign-in).
 */
export default function ReportPage() {
  const { code: raw } = useParams<{ code: string }>();
  const code = String(raw).toUpperCase();
  const [state, setState] = useState<RoomState | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let dead = false;
    (async () => {
      const seat = loadSeat(code);
      if (seat?.kind === "chair") {
        try {
          const r = await daisFetch<{ state?: RoomState }>(`/api/dais/r/${code}/state?v=-1`, { token: seat.token });
          if (r.state && !dead) return setState(migrate(r.state));
        } catch {
          /* fall through to organizer access */
        }
      }
      try {
        const r = await daisFetch<{ state: RoomState }>(`/api/dais/org/rooms/${code}`);
        if (!dead) setState(migrate(r.state));
      } catch (e) {
        if (!dead) setError((e as Error).message || "You can't open this report.");
      }
    })();
    return () => {
      dead = true;
    };
  }, [code]);

  useEffect(() => {
    if (state) document.title = `${state.committee.short || "Committee"} report · SMJMUN`;
  }, [state]);

  if (error)
    return (
      <div className="flex min-h-[100dvh] items-center justify-center p-6">
        <div className="d-card max-w-sm p-7 text-center">
          <p className="font-bold">Only the committee’s chairs and SMJMUN organizers can open this report.</p>
          <p className="mt-1 text-xs text-[var(--d-muted)]">{error}</p>
          <Link href="/chamber/org" className="d-btn d-btn-maroon mt-5">Organizer sign-in</Link>
        </div>
      </div>
    );
  if (!state)
    return (
      <div className="flex min-h-[100dvh] items-center justify-center text-[var(--d-muted)]">
        <Spinner />
      </div>
    );
  return (
    <div className="min-h-[100dvh] bg-[var(--d-bg-2)] py-4 print:bg-white print:py-0">
      <Report state={state} code={code} />
    </div>
  );
}
