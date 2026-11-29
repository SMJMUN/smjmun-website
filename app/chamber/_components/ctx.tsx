"use client";

import { createContext, useContext } from "react";
import type { RoomApi } from "../_lib/store";

export const RoomCtx = createContext<(RoomApi & { code: string }) | null>(null);

export function useR() {
  const r = useContext(RoomCtx);
  if (!r || !r.state) throw new Error("Room context missing");
  return r as RoomApi & { code: string; state: NonNullable<RoomApi["state"]> };
}

/** The signed-in chair holds the gavel (or is the organizer). */
export function useIsModerator() {
  const { actor, state } = useR();
  if (actor.kind !== "chair") return false;
  return !!actor.organizer || !state.moderator || state.moderator === actor.chair;
}
