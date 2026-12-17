"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { FileText, Scale } from "lucide-react";
import { CommitteeIcon, Modal } from "../_components/ui";
import { daisFetch } from "../_lib/store";

interface Room {
  code: string;
  committee: { short: string; full: string; icon: string | null };
  live: {
    drs?: { id: string; code: string; title: string; debating: boolean }[];
    appeals?: { id: string; seat: string; kind: "appeal" | "plea"; text: string; response: string; day: number }[];
    impeach?: { id: string; chairName: string; status: string; reason: string }[];
  };
}
type Alert =
  | { key: string; room: Room; kind: "approved" | "debate"; dr: { code: string; title: string } }
  | { key: string; room: Room; kind: "appeal"; appeal: NonNullable<Room["live"]["appeals"]>[number] }
  | { key: string; room: Room; kind: "impeach"; im: NonNullable<Room["live"]["impeach"]>[number] };

const SEEN = "smj-dais:dr-alerts";

/**
 * Founder review: the Secretariat General sees a pop-up wherever they are on
 * the desk when a committee's draft resolution is uploaded and approved, and
 * when debate on it starts. Also every appeal / plea to follow up (with what
 * was said) and every impeachment the committee passed (the SG decides it on
 * the committee's monitor). Alerts already on screen at load are not repeated.
 */
export function DrAlerts() {
  const [queue, setQueue] = useState<Alert[]>([]);
  const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    let stop = false;
    const tick = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const r = await daisFetch<{ rooms: Room[] }>("/api/dais/org/overview");
        if (stop) return;
        const first = seen.current === null;
        if (first) {
          try {
            seen.current = new Set(JSON.parse(localStorage.getItem(SEEN) ?? "[]") as string[]);
          } catch {
            seen.current = new Set();
          }
        }
        const fresh: Alert[] = [];
        // first load: remember what already happened without a pop-up storm
        const add = (a: Alert) => {
          if (seen.current!.has(a.key)) return;
          seen.current!.add(a.key);
          if (!first) fresh.push(a);
        };
        for (const room of r.rooms) {
          for (const dr of room.live.drs ?? []) {
            for (const kind of ["approved", ...(dr.debating ? ["debate"] : [])] as ("approved" | "debate")[]) add({ key: `${room.code}:${dr.id}:${kind}`, room, dr, kind });
          }
          for (const appeal of room.live.appeals ?? []) add({ key: `${room.code}:${appeal.id}:appeal`, room, kind: "appeal", appeal });
          for (const im of room.live.impeach ?? []) if (im.status === "sent") add({ key: `${room.code}:${im.id}:impeach`, room, kind: "impeach", im });
        }
        localStorage.setItem(SEEN, JSON.stringify([...seen.current!].slice(-500)));
        if (fresh.length) setQueue((q) => [...q, ...fresh]);
      } catch {
        /* the overview shows its own errors */
      }
    };
    void tick();
    const id = setInterval(() => void tick(), 5000);
    return () => {
      stop = true;
      clearInterval(id);
    };
  }, []);
  const a = queue[0];
  if (!a) return null;
  const next = () => setQueue((q) => q.slice(1));
  return (
    <Modal open onClose={next} title={a.kind === "appeal" || a.kind === "impeach" ? <span className="flex items-center gap-2"><Scale size={17} /> {a.kind === "impeach" ? "Impeachment" : a.appeal.kind === "plea" ? "Plea to follow up" : "Appeal"}</span> : <span className="flex items-center gap-2"><FileText size={17} /> Draft resolution</span>}>
      <div className="p-6 text-center" data-testid={a.kind === "appeal" ? "appeal-alert" : a.kind === "impeach" ? "impeach-alert" : "dr-alert"}>
        <CommitteeIcon icon={a.room.committee.icon} size={56} className="mx-auto" />
        <div className="mt-3 text-xs font-bold uppercase tracking-wider text-[var(--d-maroon)]">{a.room.committee.short}</div>
        {a.kind === "appeal" ? (
          <>
            <p className="mt-1 text-lg font-extrabold">{a.appeal.seat} {a.appeal.kind === "plea" ? "followed up an appeal (it came again)" : "made an appeal"}</p>
            <p className="mt-1 text-sm">“{a.appeal.text}”</p>
          </>
        ) : a.kind === "impeach" ? (
          <>
            <p className="mt-1 text-lg font-extrabold">The committee voted to impeach {a.im.chairName}</p>
            <p className="mt-1 text-sm">“{a.im.reason}”</p>
            <p className="mt-1 text-xs text-[var(--d-muted)]">Open the committee to see the appeal history and decide.</p>
          </>
        ) : (
          <>
            <p className="mt-1 text-lg font-extrabold">
              {a.kind === "approved" ? "Draft resolution uploaded and approved" : "Debate on the draft resolution has started"}
            </p>
            <p className="mt-1 text-sm text-[var(--d-muted)]">{a.dr.code} · {a.dr.title}</p>
          </>
        )}
        <div className="mt-5 flex justify-center gap-2">
          {(a.kind === "appeal" || a.kind === "impeach") && <Link href={`/chamber/org/${a.room.code}`} onClick={next} className="d-btn d-btn-maroon">Open committee</Link>}
          <button onClick={next} className="d-btn d-btn-ink">{queue.length > 1 ? `OK (${queue.length - 1} more)` : "OK"}</button>
        </div>
      </div>
    </Modal>
  );
}
