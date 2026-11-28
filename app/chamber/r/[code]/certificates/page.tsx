"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Printer } from "lucide-react";
import type { RoomState } from "@/lib/dais/types";
import { findCountry } from "@/lib/dais/countries";
import { migrate } from "@/lib/dais/defaults";
import { seatName } from "@/lib/dais/derive";
import { Flag, Spinner } from "../../../_components/ui";
import { daisFetch, loadSeat } from "../../../_lib/store";

type Person = { portfolio: string; name: string; institution: string | null };

/**
 * Award certificates for the winners the organizer approved — one A4
 * landscape page each. Names are prefilled from SMJ Live Command allocations
 * when available and can be edited before printing.
 */
export default function CertificatesPage() {
  const { code: raw } = useParams<{ code: string }>();
  const code = String(raw).toUpperCase();
  const [state, setState] = useState<RoomState | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [edits, setEdits] = useState<Record<string, { name?: string; school?: string }>>({});
  const [date, setDate] = useState(() => new Date().toLocaleDateString([], { day: "numeric", month: "long", year: "numeric" }));

  useEffect(() => {
    let dead = false;
    (async () => {
      try {
        const r = await daisFetch<{ state: RoomState; people?: Person[] }>(`/api/dais/org/rooms/${code}?people=1`);
        if (dead) return;
        setState(migrate(r.state));
        setPeople(r.people ?? []);
        return;
      } catch {
        /* not an organizer in this browser — try the chair's seat */
      }
      const seat = loadSeat(code);
      if (seat?.kind === "chair") {
        try {
          const r = await daisFetch<{ state?: RoomState }>(`/api/dais/r/${code}/state?v=-1`, { token: seat.token });
          if (r.state && !dead) return setState(migrate(r.state));
        } catch {
          /* fall through */
        }
      }
      if (!dead) setError("Sign in as an SMJMUN organizer, or open this from the chair console.");
    })();
    return () => {
      dead = true;
    };
  }, [code]);

  const prefill = useMemo(() => {
    const m = new Map<string, Person>();
    for (const p of people) m.set((findCountry(p.portfolio)?.name ?? p.portfolio).toLowerCase(), p);
    return m;
  }, [people]);

  if (error)
    return (
      <div className="flex min-h-[100dvh] items-center justify-center p-6">
        <div className="d-card max-w-sm p-7 text-center">
          <p className="font-bold">{error}</p>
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

  const aw = state.awards;
  if (aw.status !== "approved")
    return (
      <div className="flex min-h-[100dvh] items-center justify-center p-6">
        <div className="d-card max-w-sm p-7 text-center" data-testid="cert-locked">
          <p className="font-bold">Certificates unlock once the organizer approves the winners.</p>
          <p className="mt-1 text-xs text-[var(--d-muted)]">Current status: {aw.status}</p>
        </div>
      </div>
    );

  const committee = state.committee.full || state.committee.short;
  return (
    <div className="min-h-[100dvh] bg-[var(--d-bg-2)] py-4 print:bg-white print:py-0">
      <style>{`
        @media print {
          @page { size: A4 landscape; margin: 0; }
          body, .d-stage { background: #fff !important; }
          .no-print { display: none !important; }
          .cert { break-after: page; box-shadow: none !important; margin: 0 !important; }
        }
        .cert { width: 297mm; height: 210mm; }
      `}</style>
      <div className="no-print mx-auto mb-4 max-w-[1100px] rounded-xl bg-[var(--d-paper)] p-4 shadow-sm">
        <div className="flex flex-wrap items-center gap-3">
          <b>Certificates · {state.committee.short}</b>
          <span className="text-xs text-[var(--d-muted)]">{aw.noms.length} approved winner{aw.noms.length === 1 ? "" : "s"}. Check the names, then print or save as PDF (A4 landscape).</span>
          <button onClick={() => window.print()} className="d-btn d-btn-maroon d-btn-sm ml-auto" data-testid="cert-print"><Printer size={13} /> Print / Save as PDF</button>
        </div>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {aw.noms.map((n) => {
            const seat = seatName(state, n.seat);
            const p = prefill.get(seat.toLowerCase());
            const e = edits[n.id] ?? {};
            return (
              <div key={n.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--d-line)] bg-white p-2 text-xs">
                <Flag iso={state.seats.find((x) => x.id === n.seat)?.iso} name={seat} size={18} />
                <b className="w-32 truncate">{n.award}</b>
                <input className="d-input !w-40 !py-1 text-xs" aria-label={`Name for ${seat}`} placeholder="Delegate's name" value={e.name ?? p?.name ?? ""} onChange={(ev) => setEdits({ ...edits, [n.id]: { ...e, name: ev.target.value } })} />
                <input className="d-input !w-40 !py-1 text-xs" aria-label={`School for ${seat}`} placeholder="School" value={e.school ?? p?.institution ?? ""} onChange={(ev) => setEdits({ ...edits, [n.id]: { ...e, school: ev.target.value } })} />
              </div>
            );
          })}
        </div>
        <label className="mt-3 flex items-center gap-2 text-xs font-semibold">Date on certificates <input className="d-input !w-48 !py-1 text-xs" value={date} onChange={(e) => setDate(e.target.value)} /></label>
      </div>
      {aw.noms.map((n) => {
        const seat = seatName(state, n.seat);
        const p = prefill.get(seat.toLowerCase());
        const e = edits[n.id] ?? {};
        const name = (e.name ?? p?.name ?? "").trim();
        const school = (e.school ?? p?.institution ?? "")?.trim();
        return (
          <div key={n.id} className="cert relative mx-auto mb-6 overflow-hidden bg-[#fffdf8] shadow-xl" data-testid="certificate">
            <div className="absolute inset-[10mm] border-[3px] border-[var(--d-maroon)]" />
            <div className="absolute inset-[13mm] border border-[var(--d-gold)]" />
            <div className="relative flex h-full flex-col items-center justify-center px-[30mm] text-center text-[#1a1213]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <span className="block h-[30mm] w-[30mm] overflow-hidden rounded-full"><img src="/smjmunlogo-6.jpeg" alt="SMJMUN" className="h-full w-full scale-[1.85] object-cover" /></span>
              <div className="mt-[5mm] text-[11pt] font-bold uppercase tracking-[0.35em] text-[var(--d-gold-2)]">SMJMUN</div>
              <div className="mt-[3mm] font-serif text-[34pt] font-black leading-none text-[var(--d-maroon)]">{n.award}</div>
              <div className="mt-[6mm] text-[12pt] italic">This certificate is presented to</div>
              <div className="mt-[3mm] min-h-[14mm] min-w-[120mm] border-b border-[var(--d-gold)] px-[10mm] font-serif text-[28pt] font-bold">{name || " "}</div>
              {school && <div className="mt-[2mm] text-[12pt]">{school}</div>}
              <div className="mt-[5mm] text-[13pt]">
                representing <b>{seat}</b> in the <b>{committee}</b>
              </div>
              {state.committee.topic && <div className="mt-[1.5mm] text-[11pt] italic text-[#5a4a45]">Agenda: {state.committee.topic}</div>}
              <div className="mt-[12mm] flex w-full items-end justify-between px-[10mm] text-[10pt]">
                <div className="w-[60mm] border-t border-[#1a1213] pt-[1.5mm]">{state.chairs.map((c) => c.name).join(" · ") || "Chairperson"}<div className="text-[8pt] uppercase tracking-wider text-[#7d7065]">Executive Board</div></div>
                <div className="text-[10pt]">{date}</div>
                <div className="w-[60mm] border-t border-[#1a1213] pt-[1.5mm]">{aw.reviewedBy && !aw.reviewedBy.includes("@") ? aw.reviewedBy : "Secretary-General"}<div className="text-[8pt] uppercase tracking-wider text-[#7d7065]">SMJMUN</div></div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
