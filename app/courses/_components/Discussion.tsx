"use client";

import { MessageCircle, ShieldCheck, ThumbsUp, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { Avatar } from "./Avatar";
import { courseApi, loginHref } from "./api";
import { Spinner, toast } from "./ui";

type Author = { name: string; avatarUrl: string | null; instructor: boolean; initials: string };
type Comment = {
  id: string;
  body: string;
  createdAt: string;
  likeCount: number;
  likedByMe: boolean;
  mine: boolean;
  deleted: boolean;
  author: Author;
  replies: Comment[];
};
type Data = { total: number; canPost: boolean; canModerate: boolean; comments: Comment[] };

export function timeAgo(iso: string) {
  const s = Math.max(1, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  const steps: [number, string][] = [
    [31536000, "year"],
    [2592000, "month"],
    [604800, "week"],
    [86400, "day"],
    [3600, "hour"],
    [60, "minute"],
  ];
  for (const [sec, label] of steps) {
    const n = Math.floor(s / sec);
    if (n >= 1) return `${n} ${label}${n === 1 ? "" : "s"} ago`;
  }
  return "just now";
}

export function Discussion({
  lessonId,
  viewer,
  onCount,
}: {
  lessonId: string;
  viewer: { name: string; avatarUrl: string | null } | null;
  onCount?: (n: number) => void;
}) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sort, setSort] = useState<"top" | "new">("top");

  const load = useCallback(async () => {
    try {
      const d = await courseApi<Data>(`/api/courses/lessons/${lessonId}/comments?sort=${sort}`);
      setData(d);
      setError(null);
      onCount?.(d.total);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load the discussion.");
    }
  }, [lessonId, sort, onCount]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  async function post(body: string, parentId?: string) {
    await courseApi(`/api/courses/lessons/${lessonId}/comments`, { body, parentId: parentId ?? null });
    await load();
  }

  async function like(c: Comment) {
    if (!data?.canPost) {
      window.location.href = loginHref();
      return;
    }
    // Optimistic.
    const flip = (list: Comment[]): Comment[] =>
      list.map((x) =>
        x.id === c.id
          ? { ...x, likedByMe: !x.likedByMe, likeCount: x.likeCount + (x.likedByMe ? -1 : 1) }
          : { ...x, replies: flip(x.replies) }
      );
    setData((d) => (d ? { ...d, comments: flip(d.comments) } : d));
    try {
      await courseApi(`/api/courses/comments/${c.id}/like`, {});
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not like that comment.");
      void load();
    }
  }

  async function remove(c: Comment) {
    if (!window.confirm("Delete this comment?")) return;
    try {
      await courseApi(`/api/courses/comments/${c.id}`, undefined, "DELETE");
      toast.ok("Comment deleted.");
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not delete the comment.");
    }
  }

  if (error) return <p className="rounded-[16px] border border-line bg-ink/[0.015] p-5 text-sm text-ink/65">{error}</p>;
  if (!data)
    return (
      <div className="flex items-center gap-2 py-8 text-sm text-ink/62">
        <Spinner /> Loading discussion…
      </div>
    );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-lg text-ink">
          {data.total} comment{data.total === 1 ? "" : "s"}
        </h3>
        <div className="flex rounded-[12px] border border-line bg-ink/[0.015] p-0.5 text-[12.5px]">
          {(["top", "new"] as const).map((k) => (
            <button
              key={k}
              onClick={() => setSort(k)}
              className={cn("rounded-[10px] px-3 py-1 transition", sort === k ? "bg-[#BB8B57]/20 text-ink" : "text-ink/65 hover:text-ink")}
            >
              {k === "top" ? "Top" : "Newest"}
            </button>
          ))}
        </div>
      </div>

      {data.canPost && viewer ? (
        <Composer viewer={viewer} placeholder="Add a comment…" onSubmit={(b) => post(b)} />
      ) : (
        <a
          href={loginHref()}
          className="flex items-center gap-3 rounded-[16px] border border-dashed border-line-2 px-4 py-3 text-sm text-ink/70 transition hover:border-[#BB8B57]/60 hover:text-ink"
        >
          <MessageCircle className="size-4 text-[#a57541]" /> Sign in to join the discussion
        </a>
      )}

      {data.comments.length === 0 ? (
        <div className="rounded-[18px] border border-line bg-[radial-gradient(120%_120%_at_0%_0%,rgba(187,139,87,0.08),transparent_60%)] px-5 py-8 text-center">
          <MessageCircle className="mx-auto size-6 text-[#a57541]" />
          <p className="mt-2 text-sm text-ink/76">No comments yet. Ask a question or share a takeaway.</p>
        </div>
      ) : (
        <ul className="space-y-5">
          {data.comments.map((c) => (
            <Thread key={c.id} c={c} data={data} viewer={viewer} onLike={like} onDelete={remove} onReply={(b) => post(b, c.id)} />
          ))}
        </ul>
      )}
    </div>
  );
}

function Thread({
  c,
  data,
  viewer,
  onLike,
  onDelete,
  onReply,
}: {
  c: Comment;
  data: Data;
  viewer: { name: string; avatarUrl: string | null } | null;
  onLike: (c: Comment) => void;
  onDelete: (c: Comment) => void;
  onReply: (body: string) => Promise<void>;
}) {
  const [replying, setReplying] = useState(false);
  const [open, setOpen] = useState(c.replies.length <= 2);
  return (
    <li>
      <Item c={c} canModerate={data.canModerate} onLike={onLike} onDelete={onDelete} onReply={data.canPost && !c.deleted ? () => setReplying(true) : undefined} />
      <div className="ml-[52px] mt-2 space-y-3">
        {replying && viewer && (
          <Composer
            viewer={viewer}
            small
            autoFocus
            placeholder={`Reply to ${c.author.name}…`}
            onCancel={() => setReplying(false)}
            onSubmit={async (b) => {
              await onReply(b);
              setReplying(false);
              setOpen(true);
            }}
          />
        )}
        {c.replies.length > 0 && (
          <>
            <button onClick={() => setOpen((o) => !o)} className="text-[12.5px] font-medium text-[#8a6238] hover:text-ink">
              {open ? "Hide replies" : `View ${c.replies.length} repl${c.replies.length === 1 ? "y" : "ies"}`}
            </button>
            {open && (
              <ul className="space-y-3">
                {c.replies.map((r) => (
                  <li key={r.id}>
                    <Item c={r} small canModerate={data.canModerate} onLike={onLike} onDelete={onDelete} />
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </li>
  );
}

function Item({
  c,
  small,
  canModerate,
  onLike,
  onDelete,
  onReply,
}: {
  c: Comment;
  small?: boolean;
  canModerate: boolean;
  onLike: (c: Comment) => void;
  onDelete: (c: Comment) => void;
  onReply?: () => void;
}) {
  return (
    <div className="flex gap-3">
      <Avatar name={c.author.name} src={c.author.avatarUrl} size={small ? 30 : 40} className={small ? "" : "mt-0.5"} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className={cn("text-[13px] font-semibold", c.deleted ? "text-ink/50" : "text-ink")}>{c.author.name}</span>
          {c.author.instructor && (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#BB8B57]/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#8a6238]">
              <ShieldCheck className="size-3" /> Instructor
            </span>
          )}
          <span className="text-[11.5px] text-ink/50">{timeAgo(c.createdAt)}</span>
        </div>
        {c.deleted ? (
          <p className="mt-1 text-[13.5px] italic text-ink/50">This comment was deleted.</p>
        ) : (
          <p className="mt-1 whitespace-pre-line break-words text-[14px] leading-relaxed text-ink/88">{c.body}</p>
        )}
        {!c.deleted && (
          <div className="mt-1.5 flex items-center gap-1 text-[12px] text-ink/65">
            <button
              onClick={() => onLike(c)}
              aria-pressed={c.likedByMe}
              className={cn("inline-flex items-center gap-1.5 rounded-full px-2 py-1 transition hover:bg-ink/[0.042]", c.likedByMe && "text-[#8a6238]")}
            >
              <ThumbsUp className={cn("size-3.5", c.likedByMe && "fill-[#BB8B57]/40")} />
              {c.likeCount > 0 && <span className="tabular-nums">{c.likeCount}</span>}
            </button>
            {onReply && (
              <button onClick={onReply} className="rounded-full px-2.5 py-1 font-medium transition hover:bg-ink/[0.042] hover:text-ink">
                Reply
              </button>
            )}
            {(c.mine || canModerate) && (
              <button onClick={() => onDelete(c)} className="inline-flex items-center gap-1 rounded-full px-2 py-1 transition hover:bg-ink/[0.042] hover:text-red-700" title="Delete">
                <Trash2 className="size-3.5" />
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function Composer({
  viewer,
  placeholder,
  onSubmit,
  onCancel,
  small,
  autoFocus,
}: {
  viewer: { name: string; avatarUrl: string | null };
  placeholder: string;
  onSubmit: (body: string) => Promise<void>;
  onCancel?: () => void;
  small?: boolean;
  autoFocus?: boolean;
}) {
  const [body, setBody] = useState("");
  const [focused, setFocused] = useState(!!autoFocus);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(240, el.scrollHeight)}px`;
  }, [body]);

  async function submit() {
    if (!body.trim()) return;
    setBusy(true);
    try {
      await onSubmit(body.trim());
      setBody("");
      setFocused(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not post.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex gap-3">
      <Avatar name={viewer.name} src={viewer.avatarUrl} size={small ? 30 : 40} />
      <div className="min-w-0 flex-1">
        <textarea
          ref={ref}
          rows={1}
          autoFocus={autoFocus}
          value={body}
          maxLength={2000}
          onFocus={() => setFocused(true)}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void submit();
          }}
          placeholder={placeholder}
          className="w-full resize-none border-0 border-b border-line-2 bg-transparent px-0 py-2 text-[14px] text-ink outline-none transition placeholder:text-ink/50 focus:border-[#BB8B57]"
        />
        {(focused || body) && (
          <div className="mt-2 flex items-center justify-end gap-2">
            <span className="mr-auto text-[11px] text-ink/45">Commenting as {viewer.name}</span>
            <button
              type="button"
              onClick={() => {
                setBody("");
                setFocused(false);
                onCancel?.();
              }}
              className="h-8 rounded-full px-3.5 text-[13px] text-ink/76 transition hover:bg-ink/[0.042]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={submit}
              disabled={busy || !body.trim()}
              className="inline-flex h-8 items-center gap-2 rounded-full bg-[#BB8B57] px-4 text-[13px] font-semibold text-[#0A0A0A] transition hover:bg-[#c99a66] disabled:opacity-40"
            >
              {busy && <Spinner />} {small ? "Reply" : "Comment"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
