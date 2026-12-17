"use client";

import type { useRouter } from "next/navigation";
import { daisFetch, saveSeat } from "../_lib/store";

/** Opens a committee's chair console as the organizer (full control). */
export async function openConsole(code: string, router: ReturnType<typeof useRouter>) {
  const r = await daisFetch<{ token: string }>(`/api/dais/r/${code}/join`, { method: "POST", json: { kind: "organizer" } });
  saveSeat(code, { token: r.token, kind: "chair", name: "Secretariat General", chairId: "org", organizer: true });
  router.push(`/chamber/r/${code}`);
}
