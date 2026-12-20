"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowLeftRight, Building2, Megaphone, MessagesSquare, Paperclip, Search, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ChatMsg } from "@/lib/dais/chat";
import type { RoomState } from "@/lib/dais/types";
import { Flag, Modal, Spinner } from "../../_components/ui";
import { daisFetch } from "../../_lib/store";
import { orgFileUrl } from "./PaperView";

interface Party { name: string; iso: string | null }
interface Convo { thread: string; kind: "all" | "org" | "dais" | "dm" | "g"; title: string; sub: string; parties: Party[]; right: string | null; msgs: ChatMsg[] }

const stamp = (t: number) => new Date(t).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const preview = (m: ChatMsg) => m.body || (m.gif ? "GIF" : m.fileName || "Attachment");

/** Secretariat General: every conversation in the committee, read-only. */
export function AllChats({ code, s, onClose }: { code: string; s: RoomState; onClose: () => void }) {
  const [msgs, setMsgs] = useState<ChatMsg[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let stop = false;
    let after = 0;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        let more = document.visibilityState === "visible";
        while (more && !stop) {
          const r = await daisFetch<{ msgs: ChatMsg[]; more: boolean }>(`/api/dais/org/rooms/${code}/chats?after=${after}`);
          if (stop) return;
          if (r.msgs.length) {
            after = r.msgs[r.msgs.length - 1].id;
            setMsgs((m) => [...m, ...r.msgs]);
          }
          more = r.more;
          setErr(null);
          if (!more) setLoaded(true);
        }
      } catch (e) {
        if (!stop) setErr((e as Error).message);
      }
      if (!stop) timer = setTimeout(poll, 3000);
    };
    timer = setTimeout(poll, 0);
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [code]);

  const convos = useMemo(() => {
    const by = new Map<string, ChatMsg[]>();
    for (const m of msgs) {
      const list = by.get(m.thread);
      if (list) list.push(m);
      else by.set(m.thread, [m]);
    }
    const out: Convo[] = [];
    for (const [thread, list] of by) {
      const party = (key: string): Party => {
        const id = key.slice(2);
        const seat = key.startsWith("s:") ? s.seats.find((x) => x.id === id) : undefined;
        if (seat) return { name: seat.name, iso: seat.iso };
        const chair = key.startsWith("c:") ? s.chairs.find((x) => x.id === id) : undefined;
        if (chair) return { name: `${chair.name} · Chair`, iso: null };
        // someone since removed from the committee: use the name they wrote under
        return { name: list.find((m) => m.fromKey === key)?.fromName ?? (key === "c:org" ? "Secretariat General" : "Former member"), iso: null };
      };
      const base = { thread, msgs: list, right: null, parties: [] as Party[] };
      if (thread === "all") out.push({ ...base, kind: "all", title: "Everyone", sub: "Whole room" });
      else if (thread === "org") out.push({ ...base, kind: "org", title: "Secretariat General desk", sub: "Executive Board and Secretariat General" });
      else if (thread.startsWith("dais:")) {
        const p = party(`s:${thread.slice(5)}`);
        out.push({ ...base, kind: "dais", title: `${p.name} ↔ Executive Board`, sub: "Delegate and chairs", parties: [p] });
      } else if (thread.startsWith("g:")) {
        const g = s.groups.find((x) => x.id === thread.slice(2));
        out.push({ ...base, kind: "g", title: g?.name ?? "Group", sub: g ? g.members.map((k) => party(k).name).join(", ") : "Group" });
      } else {
        const [a, b] = thread.slice(3).split("|");
        const parties = [party(a), party(b)];
        out.push({ ...base, kind: "dm", title: `${parties[0].name} ↔ ${parties[1].name}`, sub: "Direct message", parties, right: b });
      }
    }
    return out.sort((a, b) => b.msgs[b.msgs.length - 1].id - a.msgs[a.msgs.length - 1].id);
  }, [msgs, s.seats, s.chairs, s.groups]);

  const needle = q.trim().toLowerCase();
  const list = needle ? convos.filter((c) => c.title.toLowerCase().includes(needle) || c.sub.toLowerCase().includes(needle) || c.msgs.some((m) => m.body.toLowerCase().includes(needle))) : convos;
  const cur = convos.find((c) => c.thread === sel) ?? null;
  const count = cur?.msgs.length ?? 0;
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [sel, count]);

  const isRight = (c: Convo, m: ChatMsg) => (c.kind === "dm" ? m.fromKey === c.right : c.kind === "dais" ? m.fromKey.startsWith("c:") : false);

  return (
    <Modal open onClose={onClose} wide className="h-[min(720px,92vh)]" title={<span className="flex items-center gap-2"><MessagesSquare size={18} className="text-[var(--d-gold-2)]" /> All chats <span className="text-xs font-semibold text-[var(--d-muted)]">{s.committee.short}</span></span>}>
      <div className="flex h-full min-h-0" data-testid="all-chats">
        <div className={cn("min-h-0 w-full shrink-0 flex-col border-[var(--d-line)] sm:flex sm:w-[300px] sm:border-r", cur ? "hidden" : "flex")}>
          <div className="relative px-3 py-2.5">
            <Search size={13} className="absolute left-5 top-1/2 -translate-y-1/2 text-[var(--d-muted)]" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search names or messages" aria-label="Search chats" className="d-input !py-1.5 !pl-7 text-xs" />
          </div>
          {err && <p className="px-4 pb-2 text-xs font-semibold text-[var(--d-maroon)]">{err}</p>}
          <ul className="d-scroll min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
            {!loaded && !err && <li className="flex justify-center py-8 text-[var(--d-muted)]"><Spinner /></li>}
            {loaded && list.length === 0 && <li className="px-3 py-8 text-center text-xs text-[var(--d-muted)]">{needle ? "No chat matches that search." : "Nobody has sent a message yet."}</li>}
            {list.map((c) => {
              const last = c.msgs[c.msgs.length - 1];
              return (
                <li key={c.thread}>
                  <button onClick={() => setSel(c.thread)} data-testid="chat-convo" className={cn("flex w-full items-center gap-2.5 rounded-xl px-2 py-2 text-left", sel === c.thread ? "bg-[var(--d-gold-soft)]" : "hover:bg-[var(--d-bg-2)]")}>
                    <ConvoIcon c={c} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-semibold">{c.title}</span>
                      <span className="block truncate text-[10px] text-[var(--d-muted)]">{last.fromName}: {preview(last)}</span>
                    </span>
                    <span className="shrink-0 rounded-full bg-[var(--d-bg-2)] px-1.5 text-[10px] font-bold" title="Messages">{c.msgs.length}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="border-t border-[var(--d-line)] px-3 py-2 text-[10px] text-[var(--d-muted)]">View only. People in the room are told in their chat that the Secretariat General can read it.</p>
        </div>
        <div className={cn("min-h-0 min-w-0 flex-1 flex-col sm:flex", cur ? "flex" : "hidden")}>
          {!cur ? (
            <div className="flex flex-1 items-center justify-center p-6 text-sm text-[var(--d-muted)]">Pick a conversation to read it.</div>
          ) : (
            <>
              <div className="flex items-center gap-2.5 border-b border-[var(--d-line)] px-4 py-2.5">
                <button aria-label="Back to all chats" onClick={() => setSel(null)} className="rounded-lg p-1 hover:bg-[var(--d-bg-2)] sm:hidden"><ArrowLeft size={16} /></button>
                <ConvoIcon c={cur} />
                <div className="min-w-0"><div className="truncate text-sm font-bold">{cur.title}</div><div className="truncate text-[10px] text-[var(--d-muted)]">{cur.sub}</div></div>
              </div>
              <div className="d-scroll min-h-0 flex-1 space-y-2 overflow-y-auto px-4 py-3" data-testid="chat-messages">
                {cur.msgs.map((m) => {
                  const right = isRight(cur, m);
                  return (
                    <div key={m.id} className={cn("flex", right ? "justify-end" : "justify-start")}>
                      <div className={cn("max-w-[80%] rounded-2xl px-3 py-1.5 text-sm", right ? "rounded-br-md bg-[var(--d-gold-soft)]" : "rounded-bl-md bg-[var(--d-paper)] ring-1 ring-[var(--d-line)]")}>
                        <div className="text-[10px] font-bold text-[var(--d-gold-2)]">{m.fromName}</div>
                        {m.gif && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={m.gif} alt="GIF" className="my-1 max-h-48 rounded-lg" loading="lazy" />
                        )}
                        {m.fileId && (/\.(png|jpe?g|gif|webp)$/i.test(m.fileName ?? "") ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={orgFileUrl(code, m.fileId)} alt={m.fileName ?? ""} className="my-1 max-h-56 rounded-lg" loading="lazy" />
                        ) : (
                          <a href={orgFileUrl(code, m.fileId)} target="_blank" rel="noreferrer" className="flex items-center gap-1 font-semibold underline"><Paperclip size={12} />{m.fileName ?? "Attachment"}</a>
                        ))}
                        {m.body && <div className="whitespace-pre-wrap break-words">{m.body}</div>}
                        <div className="text-right text-[9px] text-[var(--d-muted)]">{stamp(m.at)}</div>
                      </div>
                    </div>
                  );
                })}
                <div ref={end} />
              </div>
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}

function ConvoIcon({ c }: { c: Convo }) {
  if (c.parties.length) return <span className="flex shrink-0 -space-x-2">{c.parties.map((p, i) => <Flag key={i} iso={p.iso} name={p.name} size={26} />)}</span>;
  const I = c.kind === "all" ? Megaphone : c.kind === "org" ? Building2 : c.kind === "g" ? Users : ArrowLeftRight;
  return <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--d-gold)] text-white"><I size={14} /></span>;
}
