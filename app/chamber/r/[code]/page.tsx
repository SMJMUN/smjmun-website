"use client";

import { useEffect, useMemo, useSyncExternalStore } from "react";
import { useParams, useRouter } from "next/navigation";
import { Spinner } from "../../_components/ui";
import { RoomApp } from "../../_components/RoomApp";
import type { Seat } from "../../_lib/store";

const noop = () => () => {};

export default function RoomPage() {
  const { code: raw } = useParams<{ code: string }>();
  const code = String(raw).toUpperCase();
  const router = useRouter();
  // undefined on the server, the stored JSON (or null) in the browser
  const stored = useSyncExternalStore(
    noop,
    () => {
      try {
        return localStorage.getItem(`smj-dais:${code}`);
      } catch {
        return null;
      }
    },
    () => undefined
  );
  const seat = useMemo<Seat | null>(() => {
    if (!stored) return null;
    try {
      return JSON.parse(stored) as Seat;
    } catch {
      return null;
    }
  }, [stored]);
  useEffect(() => {
    if (stored === null) router.replace(`/chamber/join?code=${code}`);
  }, [stored, code, router]);
  if (!seat)
    return (
      <div className="flex min-h-[100dvh] items-center justify-center text-[var(--d-muted)]">
        <Spinner />
      </div>
    );
  return <RoomApp code={code} seat={seat} />;
}
