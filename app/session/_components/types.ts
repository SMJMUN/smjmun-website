import type { OrganizerDashboard } from "@/lib/live-command/dashboard";
import type { LiveState } from "@/lib/live-command/live";
import type { CommitteeReport } from "@/lib/live-command/reports";

/** Shape of a server object after JSON serialisation (Dates → strings). */
export type Json<T> = T extends Date
  ? string
  : T extends Uint8Array
    ? never
    : T extends (infer U)[]
      ? Json<U>[]
      : T extends object
        ? { [K in keyof T]: Json<T[K]> }
        : T;

export type Dash = Json<OrganizerDashboard>;
export type DashParticipant = Dash["participants"][number];
export type DashCommittee = Dash["committees"][number];
export type Live = Json<LiveState>;
export type Report = Json<CommitteeReport>;

export const CATEGORY_LABEL: Record<string, string> = {
  DELEGATE: "Delegate",
  VIP: "VIP",
  COMPLIMENTARY: "Complimentary",
  PRESS: "Press",
};
