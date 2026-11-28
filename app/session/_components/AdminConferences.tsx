"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, Badge, Button, Card, Empty, Input, Spinner, useAction } from "./ui";

type Source = {
  sanityConferenceId: string;
  title: string;
  slug: string | null;
  date: string | null;
  venue: string | null;
  status: string | null;
  committeeCount: number;
  registrationCount: number;
  paidCount: number;
  workspaceId: string | null;
  inSanity: boolean;
};

/** Platform administrator: open operational workspaces for existing SMJMUN conferences. */
export function AdminConferences() {
  const [data, setData] = useState<{ sources: Source[]; sanityAvailable: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const { busy, run } = useAction();
  const router = useRouter();

  useEffect(() => {
    api<{ sources: Source[]; sanityAvailable: boolean }>("/api/session/conferences")
      .then(setData)
      .catch((e) => setError(e.message));
  }, []);

  async function open(s: Source) {
    const r = await run(s.sanityConferenceId, () =>
      api<{ conference: { id: string } }>("/api/session/conferences", { sanityConferenceId: s.sanityConferenceId })
    );
    if (r) router.push(`/session/org/${r.conference.id}`);
  }

  const list = (data?.sources ?? []).filter((s) => s.title.toLowerCase().includes(q.toLowerCase()));

  return (
    <section>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <span className="section-label mb-1 block">Platform administrator</span>
          <p className="text-sm text-white/55">Select an existing SMJMUN conference to open (or enter) its operations workspace.</p>
        </div>
        <Input placeholder="Search conferences…" value={q} onChange={(e) => setQ(e.target.value)} className="sm:max-w-xs" />
      </div>
      {data && !data.sanityAvailable && (
        <div className="mb-3 rounded-[14px] border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
          Conference details could not be loaded from the website CMS (Sanity). Conferences are listed from existing registration
          records instead; committee prefill is unavailable until the CMS is reachable.
        </div>
      )}
      {error && <p className="text-sm text-red-300">{error}</p>}
      {!data && !error && (
        <div className="flex items-center gap-2 text-sm text-white/50">
          <Spinner /> Loading conferences…
        </div>
      )}
      {data && list.length === 0 && <Empty title="No conferences found">Conferences appear here once published on the website or registered for.</Empty>}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {list.map((s) => (
          <Card key={s.sanityConferenceId} className="flex flex-col gap-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="font-[family-name:var(--font-playfair)] text-lg font-bold text-white">{s.title}</div>
                <div className="mt-0.5 text-xs text-white/50">
                  {s.date ? new Date(s.date).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "Date TBA"}
                  {s.venue ? ` · ${s.venue}` : ""}
                </div>
              </div>
              <div className="flex shrink-0 flex-wrap justify-end gap-1">
                {s.status && <Badge tone={s.status === "live" ? "green" : s.status === "upcoming" ? "gold" : "muted"}>{s.status}</Badge>}
                {!s.inSanity && <Badge tone="amber">Not in CMS</Badge>}
              </div>
            </div>
            <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-white/60">
              <span><b className="text-white">{s.paidCount}</b> paid</span>
              <span><b className="text-white">{s.registrationCount}</b> registrations</span>
              {s.inSanity && <span><b className="text-white">{s.committeeCount}</b> committees published</span>}
            </div>
            <div className="mt-auto">
              {s.workspaceId ? (
                <Link href={`/session/org/${s.workspaceId}`} className="btn-ds-secondary !px-4 !py-2 !text-sm">
                  Open dashboard →
                </Link>
              ) : (
                <Button variant="primary" busy={busy === s.sanityConferenceId} onClick={() => open(s)}>
                  Open operations workspace
                </Button>
              )}
            </div>
          </Card>
        ))}
      </div>
    </section>
  );
}
