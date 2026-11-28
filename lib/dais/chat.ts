/**
 * Chat thread helpers shared by client and server.
 * Participant keys: "c:<chairId>" | "s:<seatId>".
 * Threads:
 *  - "all"              everyone in the room (announcements)
 *  - "dais:<seatId>"    a delegation ↔ the whole dais (every chair sees it)
 *  - "dm:<keyA>|<keyB>" private: chair ↔ chair, or delegation ↔ delegation
 *  - "g:<groupId>"      group chat created by a chair
 *  - "org"              the chairs ↔ conference organizers (organizer desk)
 */
import type { RoomState } from "./types";

export const dmThread = (a: string, b: string) => `dm:${[a, b].sort().join("|")}`;
export const groupThread = (id: string) => `g:${id}`;
export const daisThread = (seatId: string) => `dais:${seatId}`;

/** Group threads need the room state; every other thread can be checked without it. */
export function canSee(state: RoomState | null, key: string, thread: string): boolean {
  if (thread === "all") return true;
  if (thread === "org") return key.startsWith("c:") || key.startsWith("o:");
  if (thread.startsWith("dais:")) return key.startsWith("c:") || key === `s:${thread.slice(5)}`;
  if (thread.startsWith("dm:")) return thread.slice(3).split("|").includes(key);
  if (thread.startsWith("g:")) {
    if (!state) return false;
    const g = state.groups.find((x) => x.id === thread.slice(2));
    return !!g && (g.members.includes(key) || key.startsWith("c:"));
  }
  return false;
}

export function canPost(state: RoomState, key: string, thread: string): string | null {
  if (!canSee(state, key, thread)) return "You are not part of this conversation.";
  if (key.startsWith("c:")) return null;
  if (thread.startsWith("dais:")) return null; // delegates can always reach the dais
  if (thread === "all") return state.settings.access.chat ? null : "Only chairs can post to everyone.";
  return state.settings.access.chat ? null : "The chairs have turned off delegate-to-delegate chat.";
}

export interface ChatMsg {
  id: number;
  thread: string;
  fromKey: string;
  fromName: string;
  body: string;
  gif: string | null;
  fileId: string | null;
  fileName: string | null;
  at: number;
}
