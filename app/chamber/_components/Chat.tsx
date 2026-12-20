"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowUp, Building2, Check, ImagePlay, Megaphone, Paperclip, Plus, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { canPost, daisThread, dmThread, groupThread, type ChatMsg } from "@/lib/dais/chat";
import { uid } from "@/lib/dais/engine";
import { Flag, Modal, Spinner } from "./ui";
import { useR } from "./ctx";
import { daisFetch, toast } from "../_lib/store";
import { uploadFile, fileUrl } from "./console/DocumentsModal";

export function myKey(actor: ReturnType<typeof useR>["actor"]) {
  return actor.kind === "chair" ? `c:${actor.chair}` : actor.kind === "delegate" ? `s:${actor.seat}` : "";
}

/** Unread counts per thread, remembered per room in this browser. */
export function useUnread() {
  const { msgs, code, actor } = useR();
  const me = myKey(actor);
  const storeKey = `smj-dais:read:${code}`;
  const [read, setRead] = useState<Record<string, number>>(() => {
    try {
      return JSON.parse(localStorage.getItem(storeKey) ?? "{}");
    } catch {
      return {};
    }
  });
  const markRead = (thread: string) => {
    const last = msgs.filter((m) => m.thread === thread).reduce((a, m) => Math.max(a, m.id), 0);
    if ((read[thread] ?? 0) >= last) return;
    const next = { ...read, [thread]: last };
    setRead(next);
    try {
      localStorage.setItem(storeKey, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  };
  const unread = useMemo(() => {
    const u: Record<string, number> = {};
    for (const m of msgs) if (m.id > 0 && m.fromKey !== me && m.id > (read[m.thread] ?? 0)) u[m.thread] = (u[m.thread] ?? 0) + 1;
    return u;
  }, [msgs, read, me]);
  const total = Object.values(unread).reduce((a, b) => a + b, 0);
  return { unread, total, markRead };
}

export function ChatPanel({ open, onClose, unreadApi }: { open: boolean; onClose: () => void; unreadApi: ReturnType<typeof useUnread> }) {
  return (
    <Modal open={open} onClose={onClose} wide className="h-[min(640px,92vh)] max-w-4xl">
      <ChatBody onClose={onClose} unreadApi={unreadApi} />
    </Modal>
  );
}

export function ChatBody({ onClose, unreadApi, embedded }: { onClose?: () => void; unreadApi: ReturnType<typeof useUnread>; embedded?: boolean }) {
  const { state, msgs, actor } = useR();
  const me = myKey(actor);
  const [thread, setThread] = useState<string | null>(embedded ? null : "all");
  const [q, setQ] = useState("");
  const [newGroup, setNewGroup] = useState(false);
  const isChair = actor.kind === "chair";

  const contacts = useMemo(() => {
    const list: { key: string; thread: string; name: string; iso: string | null; initials?: string; sub?: string }[] = [];
    if (isChair) {
      // chair ↔ chair is private; chair ↔ delegation is shared by the whole dais
      for (const c of state.chairs) {
        const k = `c:${c.id}`;
        if (k !== me) list.push({ key: k, thread: dmThread(me, k), name: c.name, iso: null, sub: "Chair" });
      }
      for (const s of [...state.seats].sort((a, b) => a.name.localeCompare(b.name))) list.push({ key: `s:${s.id}`, thread: daisThread(s.id), name: s.name, iso: s.iso });
    } else if (me) {
      const seatId = me.slice(2);
      list.push({ key: "dais", thread: daisThread(seatId), name: "Executive Board", iso: null, sub: state.chairs.map((c) => c.name).join(", ") || "All chairs" });
      if (state.settings.access.chat) {
        for (const s of [...state.seats].sort((a, b) => a.name.localeCompare(b.name))) {
          const k = `s:${s.id}`;
          if (k !== me) list.push({ key: k, thread: dmThread(me, k), name: s.name, iso: s.iso });
        }
      }
    }
    return list;
  }, [state.chairs, state.seats, state.settings.access.chat, me, isChair]);

  const groups = state.groups.filter((g) => isChair || g.members.includes(me));
  const lastByThread = useMemo(() => {
    const m = new Map<string, ChatMsg>();
    for (const x of msgs) m.set(x.thread, x);
    return m;
  }, [msgs]);
  const filtered = contacts.filter((c) => c.name.toLowerCase().includes(q.toLowerCase()));
  // conversations with messages first
  filtered.sort((a, b) => (lastByThread.get(b.thread)?.id ?? 0) - (lastByThread.get(a.thread)?.id ?? 0));

  const titleOf = (t: string) => {
    if (t === "all") return { name: "Everyone", sub: "Everyone in the room" };
    if (t === "org") return { name: "Secretariat General", sub: "Between the chairs and the Secretariat General" };
    if (t.startsWith("g:")) {
      const g = state.groups.find((x) => x.id === t.slice(2));
      return { name: g?.name ?? "Group", sub: `${g?.members.length ?? 0} members` };
    }
    const c = contacts.find((x) => x.thread === t);
    if (t.startsWith("dais:")) return { name: c?.name ?? "Executive Board", sub: isChair ? "Visible to every chair on the Executive Board" : "All chairs see this conversation", iso: c?.iso };
    return { name: c?.name ?? "Conversation", sub: c?.sub ?? "Direct message", iso: c?.iso };
  };

  if (newGroup) return <NewGroup onBack={() => setNewGroup(false)} onCreated={(id) => { setNewGroup(false); setThread(groupThread(id)); }} />;

  const list = (
    <div className={cn("flex min-h-0 flex-col border-[var(--d-line)]", embedded ? "h-full" : "w-[260px] shrink-0 border-r")}>
      <div className="flex items-center justify-between px-3 pt-3">
        <span className="text-base font-extrabold">Chat</span>
        {isChair && <button onClick={() => setNewGroup(true)} title="New group" aria-label="New group" className="flex h-7 w-7 items-center justify-center rounded-full bg-[var(--d-maroon)] text-white"><Plus size={14} /></button>}
      </div>
      <div className="relative px-3 py-2">
        <Search size={13} className="absolute left-5 top-1/2 -translate-y-1/2 text-[var(--d-muted)]" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" className="d-input !py-1.5 pl-7 text-xs" />
      </div>
      <ul className="d-scroll min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
        <ThreadRow active={thread === "all"} onClick={() => setThread("all")} name="Everyone" sub={lastByThread.get("all")?.body || "Everyone in the room"} icon={<Megaphone size={14} />} unread={unreadApi.unread.all} />
        {isChair && <ThreadRow active={thread === "org"} onClick={() => setThread("org")} name="Secretariat General" sub={lastByThread.get("org")?.body || "Message the Secretariat General"} icon={<Building2 size={14} />} unread={unreadApi.unread.org} testId="thread-org" />}
        {groups.map((g) => (
          <ThreadRow key={g.id} active={thread === groupThread(g.id)} onClick={() => setThread(groupThread(g.id))} name={g.name} sub={lastByThread.get(groupThread(g.id))?.body || `${g.members.length} members`} initials={g.name} unread={unreadApi.unread[groupThread(g.id)]} />
        ))}
        <li className="px-2 pb-1 pt-3 text-[9px] font-bold uppercase tracking-wider text-[var(--d-muted)]">Start a conversation</li>
        {filtered.map((c) => (
          <ThreadRow key={c.key} active={thread === c.thread} onClick={() => setThread(c.thread)} name={c.sub === "Chair" ? `${c.name} · Chair` : c.name} sub={lastByThread.get(c.thread)?.body || (c.key === "dais" ? `Message the chairs · ${c.sub}` : "No messages yet")} iso={c.iso} initials={c.iso ? undefined : c.key === "dais" ? "EB" : c.name} unread={unreadApi.unread[c.thread]} />
        ))}
      </ul>
      {embedded && <ReadNotice />}
    </div>
  );

  if (embedded && !thread) return list;
  return (
    <div className="flex h-full min-h-0">
      {!embedded && list}
      {thread && (
        <Thread
          thread={thread}
          title={titleOf(thread)}
          onBack={embedded ? () => setThread(null) : undefined}
          onClose={onClose}
          markRead={unreadApi.markRead}
        />
      )}
    </div>
  );
}

/** Always on screen: nobody should think a direct message is closed to the organisers. */
function ReadNotice() {
  return <p className="border-t border-[var(--d-line)] px-3 py-1.5 text-center text-[10px] text-[var(--d-muted)]" data-testid="chat-notice">The Secretariat General can read all chats in this room.</p>;
}

function ThreadRow({ active, onClick, name, sub, iso, initials, icon, unread, testId }: { active: boolean; onClick: () => void; name: string; sub: string; iso?: string | null; initials?: string; icon?: React.ReactNode; unread?: number; testId?: string }) {
  return (
    <li>
      <button onClick={onClick} data-testid={testId} className={cn("flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left", active ? "bg-[var(--d-gold-soft)]" : "hover:bg-[var(--d-bg-2)]")}>
        {icon ? <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[var(--d-gold)] text-white">{icon}</span> : <Flag iso={iso} name={initials ?? name} size={28} />}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-semibold">{name}</span>
          <span className="block truncate text-[10px] text-[var(--d-muted)]">{sub}</span>
        </span>
        {!!unread && <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--d-maroon)] px-1 text-[9px] font-bold text-white">{unread}</span>}
      </button>
    </li>
  );
}

function Thread({ thread, title, onBack, onClose, markRead }: { thread: string; title: { name: string; sub: string; iso?: string | null }; onBack?: () => void; onClose?: () => void; markRead: (t: string) => void }) {
  const { state, msgs, sendChat, actor, code, seat } = useR();
  const me = myKey(actor);
  const [text, setText] = useState("");
  const [gifOpen, setGifOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const items = msgs.filter((m) => m.thread === thread);
  const why = me ? canPost(state, me, thread) : "View only";
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
    markRead(thread);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items.length, thread]);

  const send = () => {
    const t = text.trim();
    if (!t) return;
    setText("");
    void sendChat(thread, t);
  };
  async function attach(f: File | undefined) {
    if (!f) return;
    setUploading(true);
    try {
      const r = await uploadFile(code, seat.token, f);
      await sendChat(thread, "", { fileId: r.id, fileName: r.name });
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setUploading(false);
    }
  }
  const showDayAt = new Set(items.filter((m, i) => i === 0 || new Date(m.at).toDateString() !== new Date(items[i - 1].at).toDateString()).map((m) => m.id));
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div className="flex items-center gap-2.5 border-b border-[var(--d-line)] px-4 py-3">
        {onBack && <button aria-label="Back" onClick={onBack} className="-ml-1 rounded-lg p-1 hover:bg-[var(--d-bg-2)]"><ArrowLeft size={16} /></button>}
        {thread === "all" || thread === "org" ? <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--d-gold)] text-white">{thread === "org" ? <Building2 size={15} /> : <Megaphone size={15} />}</span> : <Flag iso={title.iso} name={title.name} size={32} />}
        <div className="min-w-0 flex-1"><div className="truncate text-sm font-bold">{title.name}</div><div className="text-[10px] text-[var(--d-muted)]">{title.sub}</div></div>
        {onClose && <button aria-label="Close chat" onClick={onClose} className="rounded-lg p-1.5 hover:bg-[var(--d-bg-2)]"><X size={16} /></button>}
      </div>
      <div className="d-scroll min-h-0 flex-1 overflow-y-auto bg-[var(--d-bg)] px-4 py-3">
        {items.length === 0 && (
          <div className="flex h-full flex-col items-center justify-center text-center text-[var(--d-muted)]">
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--d-gold-soft)] text-[var(--d-gold-2)]"><Megaphone size={20} /></span>
            <p className="mt-2 text-sm font-bold text-[var(--d-ink)]">{title.name}</p>
            <p className="text-xs">Say hello to start this conversation.</p>
          </div>
        )}
        {items.map((m) => {
          const day = new Date(m.at).toDateString();
          const showDay = showDayAt.has(m.id);
          const mine = m.fromKey === me;
          return (
            <div key={m.id}>
              {showDay && <div className="my-2 text-center"><span className="rounded-full bg-[var(--d-paper)] px-2 py-0.5 text-[9px] font-semibold text-[var(--d-muted)] ring-1 ring-[var(--d-line)]">{day === new Date().toDateString() ? "Today" : day}</span></div>}
              <div className={cn("mb-1.5 flex", mine ? "justify-end" : "justify-start")}>
                <div className={cn("max-w-[78%] rounded-2xl px-3 py-1.5 text-sm shadow-sm", mine ? "rounded-br-md bg-[var(--d-ink)] text-white" : "rounded-bl-md bg-[var(--d-paper)] ring-1 ring-[var(--d-line)]", m.id < 0 && "opacity-60")}>
                  {!mine && !thread.startsWith("dm:") && <div className="text-[10px] font-bold text-[var(--d-gold-2)]">{m.fromName}</div>}
                  {m.gif && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={m.gif} alt="GIF" className="my-1 max-h-48 rounded-lg" loading="lazy" />
                  )}
                  {m.fileId && (
                    /\.(png|jpe?g|gif|webp)$/i.test(m.fileName ?? "") ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={fileUrl(code, seat.token, m.fileId)} alt={m.fileName ?? ""} className="my-1 max-h-56 rounded-lg" loading="lazy" />
                    ) : (
                      <a href={fileUrl(code, seat.token, m.fileId)} target="_blank" rel="noreferrer" className="flex items-center gap-1 font-semibold underline"><Paperclip size={12} />{m.fileName}</a>
                    )
                  )}
                  {m.body && <div className="whitespace-pre-wrap break-words">{m.body}</div>}
                  <div className={cn("text-right text-[9px]", mine ? "text-white/50" : "text-[var(--d-muted)]")}>{new Date(m.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</div>
                </div>
              </div>
            </div>
          );
        })}
        <div ref={end} />
      </div>
      <ReadNotice />
      {why ? (
        <div className="border-t border-[var(--d-line)] px-4 py-3 text-center text-xs text-[var(--d-muted)]">{why}</div>
      ) : (
        <div className="relative flex items-center gap-1.5 border-t border-[var(--d-line)] px-3 py-2">
          <button aria-label="Attach a file" title="Attach an image or PDF" onClick={() => fileRef.current?.click()} className="rounded-lg p-1.5 text-[var(--d-muted)] hover:bg-[var(--d-bg-2)]">{uploading ? <Spinner /> : <Paperclip size={16} />}</button>
          <input ref={fileRef} type="file" hidden accept="image/png,image/jpeg,image/gif,image/webp,application/pdf" onChange={(e) => void attach(e.target.files?.[0])} />
          <GifButton open={gifOpen} setOpen={setGifOpen} onPick={(url) => void sendChat(thread, "", { gif: url })} />
          <input value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && send()} placeholder="Message…" maxLength={2000} className="min-w-0 flex-1 rounded-full bg-[var(--d-bg-2)] px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--d-gold)]/40" />
          <button aria-label="Send" onClick={send} disabled={!text.trim()} className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--d-maroon)] text-white disabled:opacity-40"><ArrowUp size={15} /></button>
        </div>
      )}
    </div>
  );
}

let gifEnabled: boolean | null = null;

function GifButton({ open, setOpen, onPick }: { open: boolean; setOpen: (v: boolean) => void; onPick: (url: string) => void }) {
  const [enabled, setEnabled] = useState(gifEnabled);
  const [q, setQ] = useState("");
  const [gifs, setGifs] = useState<{ id: string; url: string; thumb: string }[]>([]);
  useEffect(() => {
    if (gifEnabled !== null) return;
    daisFetch<{ enabled: boolean }>("/api/dais/gifs?q=")
      .then((r) => { gifEnabled = r.enabled; setEnabled(r.enabled); })
      .catch(() => { gifEnabled = false; setEnabled(false); });
  }, []);
  useEffect(() => {
    if (!open) return;
    const id = setTimeout(() => {
      daisFetch<{ gifs: { id: string; url: string; thumb: string }[] }>(`/api/dais/gifs?q=${encodeURIComponent(q)}`).then((r) => setGifs(r.gifs)).catch(() => {});
    }, 300);
    return () => clearTimeout(id);
  }, [q, open]);
  if (!enabled) return null;
  return (
    <>
      <button aria-label="Send a GIF" title="GIF" onClick={() => setOpen(!open)} className="rounded-lg p-1.5 text-[var(--d-muted)] hover:bg-[var(--d-bg-2)]"><ImagePlay size={16} /></button>
      {open && (
        <div className="d-pop absolute bottom-full left-2 z-30 mb-2 w-[320px] rounded-2xl border border-[var(--d-line)] bg-[var(--d-paper)] p-2 shadow-2xl">
          <div className="mb-2 flex items-center gap-1.5">
            <Search size={13} className="text-[var(--d-muted)]" />
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search GIFs" className="flex-1 bg-transparent text-xs focus:outline-none" />
            <button aria-label="Close" onClick={() => setOpen(false)}><X size={13} /></button>
          </div>
          <div className="d-scroll grid max-h-[240px] grid-cols-3 gap-1 overflow-y-auto">
            {gifs.map((g) => (
              <button key={g.id} onClick={() => { onPick(g.url); setOpen(false); }} className="overflow-hidden rounded-lg">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={g.thumb} alt="" className="h-20 w-full object-cover" loading="lazy" />
              </button>
            ))}
          </div>
          <div className="mt-1 text-right text-[8px] text-[var(--d-muted)]">Powered by GIPHY</div>
        </div>
      )}
    </>
  );
}

function NewGroup({ onBack, onCreated }: { onBack: () => void; onCreated: (id: string) => void }) {
  const { state, dispatch, actor } = useR();
  const me = myKey(actor);
  const [name, setName] = useState("");
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<string[]>([]);
  const people = [
    ...state.chairs.filter((c) => `c:${c.id}` !== me).map((c) => ({ key: `c:${c.id}`, name: `${c.name} · Chair`, iso: null as string | null })),
    ...[...state.seats].sort((a, b) => a.name.localeCompare(b.name)).map((s) => ({ key: `s:${s.id}`, name: s.name, iso: s.iso })),
  ].filter((p) => p.name.toLowerCase().includes(q.toLowerCase()));
  const create = () => {
    const id = uid("g");
    if (dispatch({ type: "group.create", id, name, members: [...new Set([me, ...sel])] })) onCreated(id);
  };
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b border-[var(--d-line)] px-4 py-3">
        <button aria-label="Back" onClick={onBack} className="rounded-lg p-1 hover:bg-[var(--d-bg-2)]"><ArrowLeft size={16} /></button>
        <span className="flex-1 text-sm font-bold">New group</span>
        <button onClick={create} disabled={!name.trim() || !sel.length} className="d-btn d-btn-maroon d-btn-sm">Create</button>
      </div>
      <div className="mx-auto w-full max-w-md flex-1 overflow-hidden p-4">
        <label className="d-label">Group name</label>
        <input autoFocus className="d-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Name the group" maxLength={60} />
        <div className="mt-3 flex items-center justify-between"><span className="d-label !mb-0">Add members</span><span className="text-[10px] text-[var(--d-muted)]">{sel.length} selected</span></div>
        <input className="d-input mt-1 !py-1.5 text-xs" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" />
        <ul className="d-scroll mt-2 max-h-[300px] overflow-y-auto">
          {people.map((p) => {
            const on = sel.includes(p.key);
            return (
              <li key={p.key}>
                <button onClick={() => setSel((s) => (on ? s.filter((x) => x !== p.key) : [...s, p.key]))} className={cn("flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left text-sm", on && "bg-[var(--d-gold-soft)]")}>
                  <Flag iso={p.iso} name={p.name} size={24} />
                  <span className="flex-1 font-medium">{p.name}</span>
                  <span className={cn("flex h-5 w-5 items-center justify-center rounded-full border", on ? "border-[var(--d-maroon)] bg-[var(--d-maroon)] text-white" : "border-[var(--d-line-2)]")}>{on && <Check size={11} />}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
