"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CircleHelp, ClipboardCheck, FileText, Gavel, Hand, MessageCircle, PanelLeftOpen, QrCode, Settings as Cog, Trophy, Power, Eye, Scale } from "lucide-react";
import { cn } from "@/lib/utils";
import { IconBtn } from "../ui";
import { useIsModerator, useR } from "../ctx";
import { useT } from "../../_lib/i18n";
import { Sidebar } from "./Sidebar";
import { AsideCard, SpeakerStage } from "./SpeakerStage";
import { CotwStage, NoticeStage, UnmodStage } from "./ClockStages";
import { MotionsModal } from "./MotionsModal";
import { DocumentsModal } from "./DocumentsModal";
import { IntroView } from "./IntroView";
import { VoteView } from "./VoteView";
import { SettingsModal } from "./SettingsModal";
import { ScoreboardModal } from "./Scoreboard";
import { CodeFullscreen, ModeratorMenu, Tutorial } from "./Overlays";
import { CommenterView } from "./CommenterView";
import { SoundWatcher } from "./timers";
import { ChatPanel, useUnread } from "../Chat";
import { AnnounceBanner, DayChip } from "../Announce";
import { MicRequestBanner, MicSync } from "./RoomMic";
import { RecordButton, RecSync } from "./RoomRecorder";
import { OverdueSources, PointsModal } from "./Points";
import { RemarkModal, SpeechMarksCard } from "./FloorRemarks";
import { pendingSources } from "@/lib/dais/derive";
import { AppealPopup, DisciplineModal, disciplineBadge } from "./Discipline";
import { EmergencyBar, PresDraftPopup, QaStage } from "./NewMotions";
import { useNow } from "../../_lib/store";

type Modal = null | "motions" | "points" | "appeals" | "docs" | "settings" | "score" | "code" | "chat" | "tutorial";

/** Per-browser UI preference. The console only renders client-side (after the room loads), so reading storage on init is safe. */
function useStored(key: string, initial: number) {
  const [v, setV] = useState(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw == null ? initial : Number(raw);
    } catch {
      return initial;
    }
  });
  const set = useCallback(
    (x: number) => {
      setV(x);
      try {
        localStorage.setItem(key, String(x));
      } catch {
        /* ignore */
      }
    },
    [key]
  );
  return [v, set] as const;
}

export function Console() {
  const { state, code, dispatch, actor } = useR();
  const t = useT();
  const mod = useIsModerator();
  const [modal, setModal] = useState<Modal>(() => {
    try {
      return !localStorage.getItem("smj-dais:tutorial") && mod ? "tutorial" : null;
    } catch {
      return null;
    }
  });
  const [rollcall, setRollcall] = useState(false);
  const [width, setWidth] = useStored("smj-dais:sidebar", 280);
  const [collapsed, setCollapsed] = useStored("smj-dais:collapsed", 0);
  const [floorPeek, setFloorPeek] = useState(false);
  const [mobileSide, setMobileSide] = useState(false);
  const unread = useUnread();
  const close = useCallback(() => setModal(null), []);

  // keyboard: Space = start/pause, N / → = next speaker (moderator only, not while typing)
  useEffect(() => {
    if (!mod) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (modal || el.closest("input,textarea,select,[contenteditable]")) return;
      const f = state.floor;
      const list = f.k === "gsl" || f.k === "mod" || f.k === "tour";
      if (e.code === "Space" && !state.vote && !state.intro) {
        e.preventDefault();
        if (list) dispatch({ type: "sp.toggle" });
        else if (f.k === "unmod" || f.k === "cotw") dispatch({ type: "clock.toggle" });
      } else if ((e.key === "n" || e.key === "ArrowRight") && list && !state.vote && !state.intro) dispatch({ type: "sp.next" });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mod, modal, state.floor, state.vote, state.intro, dispatch]);

  // sidebar resize
  const dragging = useRef(false);
  useEffect(() => {
    const move = (e: PointerEvent) => {
      if (dragging.current) setWidth(Math.max(220, Math.min(460, e.clientX)));
    };
    const up = () => (dragging.current = false);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
  }, [setWidth]);

  const showCommenter = actor.kind === "chair" && !mod && !floorPeek;
  let stage: React.ReactNode;
  if (state.phase === "ended") stage = <Ended />;
  else if (showCommenter) stage = <CommenterView />;
  else if (state.vote) stage = <VoteView />;
  else if (state.intro) stage = <IntroView />;
  else {
    const k = state.floor.k;
    stage = k === "gsl" || k === "mod" || k === "tour" ? <SpeakerStage /> : k === "qa" ? <QaStage /> : k === "unmod" ? <UnmodStage /> : k === "cotw" ? <CotwStage /> : <NoticeStage />;
  }
  const pendingDocs = state.docs.filter((d) => d.status === "pending").length;
  const now = useNow();
  const owed = pendingSources(state, now);
  const waiting = Object.values(state.members).filter((m) => m.status === "waiting").length;

  return (
    <div className="flex h-[100dvh] overflow-hidden">
      <SoundWatcher state={state} />
      <MicSync />
      <RecSync />
      {!collapsed && (
        <div className="relative hidden shrink-0 md:block" style={{ width }}>
          <Sidebar width={width} onCollapse={() => setCollapsed(1)} rollcall={rollcall} />
          <div
            role="separator"
            aria-label="Resize sidebar"
            onPointerDown={() => (dragging.current = true)}
            className="absolute right-0 top-0 z-10 h-full w-1.5 cursor-col-resize hover:bg-[var(--d-gold)]/40"
          />
        </div>
      )}
      <main className="d-stage relative flex min-w-0 flex-1 flex-col">
        <div className="d-laurel" />
        <header className="relative z-10 flex items-center gap-1 border-b border-[var(--d-line)] bg-[var(--d-bg)]/85 px-2 py-1.5 backdrop-blur sm:gap-2 sm:px-3">
          <IconBtn
            label="Show sidebar"
            onClick={() => (window.innerWidth < 768 ? setMobileSide(true) : setCollapsed(0))}
            className={cn(!collapsed && "md:hidden")}
          >
            <PanelLeftOpen size={17} />
          </IconBtn>
          <div className="flex flex-1 justify-center">
            <nav className="d-tray" data-tour="tabs" aria-label="Committee">
              <Tab active={rollcall} onClick={() => { setRollcall(!rollcall); if (collapsed) setCollapsed(0); if (window.innerWidth < 768) setMobileSide(true); }} icon={<ClipboardCheck size={14} />}>{t("rollCall")}</Tab>
              <Tab onClick={() => setModal("motions")} icon={<Gavel size={14} />} badge={state.motions.length}>{t("motions")}</Tab>
              {actor.kind === "chair" && (
                <Tab onClick={() => setModal("points")} icon={<Hand size={14} />} badge={owed.length || undefined}>Points</Tab>
              )}
              {actor.kind === "chair" && (
                <Tab onClick={() => setModal("appeals")} icon={<Scale size={14} />} badge={disciplineBadge(state) || undefined}>Appeals</Tab>
              )}
              <Tab onClick={() => setModal("docs")} icon={<FileText size={14} />} badge={pendingDocs || undefined}>{t("documents")}</Tab>
            </nav>
          </div>
          <div className="flex items-center gap-1.5" data-tour="tools">
            <div className="d-tray hidden sm:inline-flex" role="group" aria-label="Session">
              <DayChip />
              <ModeratorMenu />
              {actor.kind === "chair" && !mod && (
                <IconBtn label={floorPeek ? "Back to notes" : "View the floor"} onClick={() => setFloorPeek(!floorPeek)} active={floorPeek} className="!h-8 !w-8"><Eye size={15} /></IconBtn>
              )}
              <RecordButton />
            </div>
            <div className="d-tray" role="group" aria-label="Tools">
              <button onClick={() => setModal("code")} className="d-tool d-tool-sm !px-2 font-mono !tracking-[0.15em]" data-tour="code" title="Show the session code">
                <QrCode size={12} /> {code}
              </button>
              <IconBtn label={t("chat")} onClick={() => setModal("chat")} className="!h-8 !w-8">
                <MessageCircle size={16} />
                {unread.total > 0 && <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--d-maroon)] px-1 text-[9px] font-bold text-white">{unread.total}</span>}
              </IconBtn>
              <IconBtn label={t("scoreboard")} onClick={() => setModal("score")} className="!h-8 !w-8"><Trophy size={15} /></IconBtn>
              <IconBtn label={t("settings")} onClick={() => setModal("settings")} className="!h-8 !w-8">
                <Cog size={15} />
                {waiting > 0 && <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--d-gold)] px-1 text-[9px] font-bold text-white">{waiting}</span>}
              </IconBtn>
              <IconBtn label="Tutorial" onClick={() => setModal("tutorial")} className="hidden !h-8 !w-8 sm:inline-flex"><CircleHelp size={15} /></IconBtn>
              {mod && state.phase !== "ended" && (
                <IconBtn label="End session" onClick={() => confirm("End this session? You can reopen it later.") && dispatch({ type: "session.end" })} className="hidden !h-8 !w-8 sm:inline-flex"><Power size={14} /></IconBtn>
              )}
            </div>
          </div>
        </header>
        <AnnounceBanner />
        <EmergencyBar />
        <MicRequestBanner />
        {waiting > 0 && mod && (
          <button onClick={() => setModal("settings")} className="relative z-10 bg-[var(--d-gold-soft)] px-4 py-1.5 text-center text-xs font-semibold text-[var(--d-gold-2)]">
            {waiting} delegation{waiting === 1 ? " is" : "s are"} waiting to join — open People to let them in
          </button>
        )}
        <div className="relative z-[1] min-h-0 flex-1">
          {stage}
          {!showCommenter && !state.vote && <AsideCard />}
          {!showCommenter && !state.vote && <SpeechMarksCard />}
        </div>
      </main>
      {/* mobile sidebar */}
      {mobileSide && (
        <div className="fixed inset-0 z-40 md:hidden" onClick={() => setMobileSide(false)}>
          <div className="absolute inset-0 bg-black/40" />
          <div className="relative h-full w-[86vw] max-w-[340px]" onClick={(e) => e.stopPropagation()}>
            <Sidebar width={340} onCollapse={() => setMobileSide(false)} rollcall={rollcall} />
          </div>
        </div>
      )}
      <MotionsModal open={modal === "motions"} onClose={close} />
      <PointsModal open={modal === "points"} onClose={close} />
      <RemarkModal />
      {modal === null && <OverdueSources />}
      <DisciplineModal open={modal === "appeals"} onClose={close} />
      {modal === null && <AppealPopup />}
      {modal === null && <PresDraftPopup />}
      <DocumentsModal open={modal === "docs"} onClose={close} />
      <SettingsModal open={modal === "settings"} onClose={close} initial={waiting ? "people" : "access"} />
      <ScoreboardModal open={modal === "score"} onClose={close} />
      <CodeFullscreen open={modal === "code"} onClose={close} />
      <ChatPanel open={modal === "chat"} onClose={close} unreadApi={unread} />
      <Tutorial open={modal === "tutorial"} onClose={close} />
    </div>
  );
}

function Tab({ children, onClick, active, icon, badge }: { children: React.ReactNode; onClick: () => void; active?: boolean; icon: React.ReactNode; badge?: number }) {
  return (
    <button onClick={onClick} aria-label={typeof children === "string" ? children : undefined} className={cn("relative flex h-8 items-center gap-1.5 whitespace-nowrap rounded-[0.7rem] px-2.5 text-[12px] font-bold transition sm:px-3", active ? "bg-[var(--d-ink)] text-white" : "text-[var(--d-ink)] hover:bg-[var(--d-paper)]")}>
      {icon}
      <span className="hidden sm:inline">{children}</span>
      {!!badge && <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--d-maroon)] px-1 text-[9px] text-white">{badge}</span>}
    </button>
  );
}

function Ended() {
  const { dispatch } = useR();
  const mod = useIsModerator();
  return (
    <div className="flex h-full flex-col items-center justify-center p-6 text-center">
      <h2 className="text-4xl font-extrabold tracking-tight">Session ended</h2>
      <p className="mt-2 text-sm text-[var(--d-muted)]">The record and scoreboard are saved. Download it from the trophy icon.</p>
      {mod && <button onClick={() => dispatch({ type: "session.reopen" })} className="d-btn d-btn-maroon mt-5">Reopen session</button>}
    </div>
  );
}
