"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CornerDownRight, Heart, Loader2, MessageCircle, Send } from "lucide-react";
import type { PublicComment } from "@/lib/blog-comments";

const NAME_KEY = "smjmun-comment-name";

function ago(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "just now";
  const units: [number, string][] = [[31536000, "y"], [2592000, "mo"], [604800, "w"], [86400, "d"], [3600, "h"], [60, "m"]];
  for (const [sec, u] of units) if (s >= sec) return `${Math.floor(s / sec)}${u} ago`;
  return "just now";
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join("");
}

function Composer({
  slug,
  parentId,
  onPosted,
  onCancel,
  compact,
}: {
  slug: string;
  parentId?: string;
  onPosted: (c: PublicComment | null, pending: boolean) => void;
  onCancel?: () => void;
  compact?: boolean;
}) {
  const [name, setName] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const hp = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      // Restore the remembered name after hydration (localStorage is client-only).
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setName(localStorage.getItem(NAME_KEY) ?? "");
    } catch {}
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    setBusy(true);
    try {
      const res = await fetch("/api/blogs/comments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ postSlug: slug, parentId, name, body, website: hp.current?.value || undefined }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || "Couldn't post your comment.");
      try {
        localStorage.setItem(NAME_KEY, name.trim());
      } catch {}
      setBody("");
      onPosted(data.comment ?? null, !!data.pending);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className={compact ? "mt-4" : "panel p-5 md:p-6"}>
      <input ref={hp} name="website" tabIndex={-1} autoComplete="off" aria-hidden className="absolute -left-[9999px] h-0 w-0 opacity-0" />
      <div className="grid gap-3">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Your name"
          maxLength={80}
          required
          aria-label="Your name"
          className="rounded-xl border border-white/10 bg-black/30 px-4 py-3 text-sm text-white placeholder:text-white/40 outline-none focus:border-[#BB8B57]"
        />
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder={parentId ? "Write a reply…" : "Share a thought, a question, or your own experience…"}
          rows={compact ? 3 : 4}
          maxLength={2000}
          required
          aria-label="Comment"
          className="resize-none rounded-xl border border-white/10 bg-black/30 px-4 py-3 text-sm leading-relaxed text-white placeholder:text-white/40 outline-none focus:border-[#BB8B57]"
        />
      </div>
      {err && <p className="mt-3 text-sm text-[#ff9b9b]">{err}</p>}
      <div className="mt-4 flex items-center justify-between gap-3">
        <span className="text-[11px] text-white/35">{body.length}/2000 · Be kind. No links spam.</span>
        <div className="flex gap-2">
          {onCancel && (
            <button type="button" onClick={onCancel} className="rounded-full px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/55 hover:text-white">
              Cancel
            </button>
          )}
          <button
            type="submit"
            disabled={busy}
            className="group inline-flex items-center gap-2 rounded-full bg-[#BB8B57] px-5 py-2.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-black transition-colors hover:bg-white disabled:opacity-60"
          >
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} className="ico ico-nudge" />}
            {parentId ? "Reply" : "Post comment"}
          </button>
        </div>
      </div>
    </form>
  );
}

function CommentItem({ c, onReply, isReply }: { c: PublicComment; onReply?: () => void; isReply?: boolean }) {
  const [likes, setLikes] = useState(c.likes);
  const [liked, setLiked] = useState(false);

  async function like() {
    if (liked) return;
    setLiked(true);
    setLikes((n) => n + 1);
    const res = await fetch("/api/blogs/comments", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ like: c.id }) }).catch(() => null);
    if (!res?.ok && res?.status !== 429) setLikes((n) => n - 1);
  }

  return (
    <div className="flex gap-4">
      <span className={`grid shrink-0 place-items-center rounded-full border border-[#BB8B57]/40 bg-[#BB8B57]/10 font-semibold text-[#BB8B57] ${isReply ? "size-9 text-[11px]" : "size-11 text-xs"}`}>{initials(c.name)}</span>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-baseline gap-x-3 text-sm">
          <span className="font-semibold text-white">{c.name}</span>
          <time dateTime={c.createdAt} className="text-[11px] text-white/40" suppressHydrationWarning>
            {ago(c.createdAt)}
          </time>
        </p>
        <p className="mt-1.5 whitespace-pre-line break-words text-[15px] leading-relaxed text-[#C8C8C8]">{c.body}</p>
        <div className="mt-2 flex items-center gap-5 text-[11px] font-semibold uppercase tracking-[0.12em]">
          <button type="button" onClick={like} aria-pressed={liked} className={`group inline-flex items-center gap-1.5 transition-colors ${liked ? "text-[#c8262d]" : "text-white/45 hover:text-white"}`}>
            <Heart size={13} className={`ico ${liked ? "like-pop" : ""}`} fill={liked ? "currentColor" : "none"} /> {likes > 0 ? likes : "Like"}
          </button>
          {onReply && (
            <button type="button" onClick={onReply} className="inline-flex items-center gap-1.5 text-white/45 transition-colors hover:text-white">
              <CornerDownRight size={13} /> Reply
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/* Reader comments under each article (one level of replies). */
export default function Comments({ slug }: { slug: string }) {
  const [comments, setComments] = useState<PublicComment[] | null>(null);
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const ref = useRef<HTMLElement>(null);

  // Load only when the section approaches the viewport.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        io.disconnect();
        fetch(`/api/blogs/comments?slug=${encodeURIComponent(slug)}`)
          .then((r) => r.json())
          .then((d) => setComments(d.comments ?? []))
          .catch(() => setComments([]));
      },
      { rootMargin: "400px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [slug]);

  const { top, replies } = useMemo(() => {
    const top: PublicComment[] = [];
    const replies = new Map<string, PublicComment[]>();
    for (const c of comments ?? []) {
      if (c.parentId) replies.set(c.parentId, [...(replies.get(c.parentId) ?? []), c]);
      else top.push(c);
    }
    return { top: top.reverse(), replies };
  }, [comments]);

  const posted = (c: PublicComment | null, pending: boolean) => {
    setReplyTo(null);
    if (c) setComments((list) => [...(list ?? []), c]);
    setNotice(pending ? "Thanks! Your comment will appear once it's reviewed." : "");
  };

  return (
    <section ref={ref} id="comments" className="scroll-mt-28 border-t border-white/[0.06] bg-[#0A0A0A] py-20">
      <div className="mx-auto w-full max-w-[760px] px-5">
        <div className="flex items-end justify-between gap-4">
          <div>
            <p className="kicker">Discussion</p>
            <h2 className="display mt-4 text-[clamp(1.8rem,3.6vw,2.6rem)]">
              {comments === null ? "Comments" : comments.length === 0 ? <>Start the <em>conversation.</em></> : <>{comments.length} {comments.length === 1 ? "comment" : "comments"}</>}
            </h2>
          </div>
          <MessageCircle size={28} className="mb-2 text-[#BB8B57]/50" />
        </div>

        <div className="mt-8">
          <Composer slug={slug} onPosted={posted} />
          {notice && <p className="mt-3 text-sm text-[#BB8B57]">{notice}</p>}
        </div>

        <ul className="mt-12 space-y-8">
          {comments === null &&
            [0, 1].map((i) => (
              <li key={i} className="flex animate-pulse gap-4">
                <span className="size-11 rounded-full bg-white/5" />
                <span className="flex-1 space-y-2 pt-1">
                  <span className="block h-3 w-32 rounded bg-white/5" />
                  <span className="block h-3 w-full rounded bg-white/5" />
                  <span className="block h-3 w-2/3 rounded bg-white/5" />
                </span>
              </li>
            ))}
          {top.map((c) => (
            <li key={c.id} className="site-rise border-b border-white/[0.06] pb-8 last:border-0">
              <CommentItem c={c} onReply={() => setReplyTo(replyTo === c.id ? null : c.id)} />
              {(replies.get(c.id)?.length || replyTo === c.id) && (
                <div className="ml-[22px] mt-5 space-y-5 border-l border-white/[0.08] pl-6">
                  {replies.get(c.id)?.map((r) => <CommentItem key={r.id} c={r} isReply />)}
                  {replyTo === c.id && <Composer slug={slug} parentId={c.id} onPosted={posted} onCancel={() => setReplyTo(null)} compact />}
                </div>
              )}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
