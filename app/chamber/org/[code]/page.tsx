"use client";

import { useParams } from "next/navigation";
import { Monitor } from "./Monitor";

/** Organizer / Committee Head: watch one committee live (read-only) and listen in. */
export default function MonitorPage() {
  const { code } = useParams<{ code: string }>();
  return <Monitor code={String(code).toUpperCase()} />;
}
