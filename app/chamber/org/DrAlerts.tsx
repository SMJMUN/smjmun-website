"use client";

import { useEffect, useRef, useState } from "react";
import { FileText } from "lucide-react";
import { CommitteeIcon, Modal } from "../_components/ui";
import { daisFetch } from "../_lib/store";

interface Room {
  code: string;
  committee: { short: string; full: string; icon: string | null };
  live: { drs?: { id: string; code: string; title: string; debating: boolean }[] };
}
interface Alert {
  key: string;
  room: Room;
  dr: { code: string; title: string };
  kind: "approved" | "debate";
}

const SEEN = "smj-dais:dr-alerts";

/**
 * Founder review: the Secretariat General sees a pop-up wherever they are on
 * the desk when a committee's draft resolution is uploaded and approved, and
 * when debate on it starts. Alerts already on screen at load are not repeated.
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
        for (const room of r.rooms) {
          for (const dr of room.live.drs ?? []) {
            for (const kind of ["approved", ...(dr.debating ? ["debate"] : [])] as Alert["kind"][]) {
              const key = `${room.code}:${dr.id}:${kind}`;
              if (seen.current!.has(key)) continue;
              seen.current!.add(key);
              // first load: remember what already happened without a pop-up storm
              if (!first) fresh.push({ key, room, dr, kind });
            }
          }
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
    <Modal open onClose={next} title={<span className="flex items-center gap-2"><FileText size={17} /> Draft resolution</span>}>
      <div className="p-6 text-center" data-testid="dr-alert">
        <CommitteeIcon icon={a.room.committee.icon} size={56} className="mx-auto" />
        <div className="mt-3 text-xs font-bold uppercase tracking-wider text-[var(--d-maroon)]">{a.room.committee.short}</div>
        <p className="mt-1 text-lg font-extrabold">
          {a.kind === "approved" ? "Draft resolution uploaded and approved" : "Debate on the draft resolution has started"}
        </p>
        <p className="mt-1 text-sm text-[var(--d-muted)]">{a.dr.code} · {a.dr.title}</p>
        <button onClick={next} className="d-btn d-btn-ink mt-5">{queue.length > 1 ? `OK (${queue.length - 1} more)` : "OK"}</button>
      </div>
    </Modal>
  );
}
