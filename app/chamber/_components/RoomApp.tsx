"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { LogOut, WifiOff } from "lucide-react";
import { RoomCtx } from "./ctx";
import { Spinner } from "./ui";
import { clearSeat, useRoom, type Seat } from "../_lib/store";
import { unlockAudio } from "../_lib/sound";
import { Setup } from "./setup/Setup";
import { RollCallScreen } from "./console/RollCallScreen";
import { Console } from "./console/Console";
import { DelegateApp } from "./delegate/DelegateApp";

export function RoomApp({ code, seat }: { code: string; seat: Seat }) {
  const room = useRoom(code, seat);
  const router = useRouter();

  useEffect(() => {
    const on = () => unlockAudio();
    window.addEventListener("pointerdown", on, { once: true });
    return () => window.removeEventListener("pointerdown", on);
  }, []);

  if (room.error && !room.state) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center p-6">
        <div className="d-card max-w-sm p-7 text-center">
          <p className="font-bold">{room.error}</p>
          <button
            className="d-btn d-btn-maroon mt-5"
            onClick={() => {
              clearSeat(code);
              router.replace(`/chamber/join?code=${code}&fresh=1`);
            }}
          >
            <LogOut size={14} /> Join again
          </button>
        </div>
      </div>
    );
  }
  if (!room.state) {
    return (
      <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-3 text-[var(--d-muted)]">
        <Spinner />
        <span className="text-xs">Connecting to {code}…</span>
      </div>
    );
  }
  const s = room.state;
  const me = s.members[room.actor.kind === "system" ? "" : room.actor.member];
  if (room.actor.kind !== "chair" && me?.status === "out") {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center p-6">
        <div className="d-card max-w-sm p-7 text-center">
          <p className="font-bold">You were removed from this session.</p>
          <button className="d-btn d-btn-ink mt-5" onClick={() => { clearSeat(code); router.replace(`/chamber/join?code=${code}&fresh=1`); }}>Join again</button>
        </div>
      </div>
    );
  }

  let body: React.ReactNode;
  if (room.actor.kind === "chair") {
    if (s.phase === "setup") body = <Setup />;
    else if (s.phase === "rollcall") body = <RollCallScreen />;
    else body = <Console />;
  } else body = <DelegateApp />;

  return (
    <RoomCtx.Provider value={{ ...room, code }}>
      {body}
      {room.online && room.syncing && (
        <div className="fixed bottom-3 right-3 z-[130] flex items-center gap-2 rounded-full bg-[var(--d-ink)] px-3 py-1.5 text-[11px] font-semibold text-white shadow-lg" role="status">
          <Spinner className="h-3 w-3" /> Saving…
        </div>
      )}
      {!room.online && (
        <div className="fixed left-1/2 top-3 z-[130] flex -translate-x-1/2 items-center gap-2 rounded-full bg-[var(--d-maroon)] px-4 py-1.5 text-xs font-semibold text-white shadow-lg">
          <WifiOff size={13} /> Reconnecting…
        </div>
      )}
    </RoomCtx.Provider>
  );
}
