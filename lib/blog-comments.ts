import { createHash } from "node:crypto";
import { z } from "zod";
import { db } from "@/lib/db";

export const commentInputSchema = z.object({
  postSlug: z.string().trim().min(1).max(200).regex(/^[a-z0-9-]+$/i, "Invalid post"),
  parentId: z.string().trim().max(40).optional().nullable(),
  name: z.string().trim().min(2, "Please add your name").max(80),
  body: z.string().trim().min(3, "Comment is too short").max(2000, "Keep it under 2000 characters"),
  /** honeypot: real users never fill this */
  website: z.string().max(0).optional(),
});

export type PublicComment = {
  id: string;
  parentId: string | null;
  name: string;
  body: string;
  likes: number;
  createdAt: string;
};

const moderated = () => process.env.BLOG_COMMENTS_MODERATION === "true";

export function hashIp(ip: string | undefined) {
  if (!ip) return undefined;
  return createHash("sha256").update(`${ip}:${process.env.COMMENTS_SALT ?? "smjmun"}`).digest("hex");
}

// Per-instance sliding window. Good enough against casual spam on serverless;
// swap for a shared store (Upstash/Redis) if abuse appears.
const hits = new Map<string, number[]>();
export function allowComment(key: string, limit = 5, windowMs = 10 * 60_000) {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= limit) {
    hits.set(key, recent);
    return false;
  }
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 5000) hits.clear();
  return true;
}

// Links are the main spam vector: allow at most two.
export function looksLikeSpam(body: string) {
  return (body.match(/https?:\/\//gi)?.length ?? 0) > 2;
}

export async function listComments(postSlug: string): Promise<PublicComment[]> {
  const rows = await db.blogComment.findMany({
    where: { postSlug, status: "VISIBLE" },
    orderBy: { createdAt: "asc" },
    take: 500,
    select: { id: true, parentId: true, name: true, body: true, likes: true, createdAt: true },
  });
  return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
}

export async function createComment(input: z.infer<typeof commentInputSchema>, ipHash?: string) {
  if (input.parentId) {
    const parent = await db.blogComment.findFirst({ where: { id: input.parentId, postSlug: input.postSlug }, select: { id: true, parentId: true } });
    if (!parent) throw new Error("PARENT_NOT_FOUND");
    // One level of threading: replies to a reply attach to the top comment.
    if (parent.parentId) input.parentId = parent.parentId;
  }
  const row = await db.blogComment.create({
    data: {
      postSlug: input.postSlug,
      parentId: input.parentId || null,
      name: input.name,
      body: input.body,
      status: moderated() || looksLikeSpam(input.body) ? "PENDING" : "VISIBLE",
      ipHash,
    },
    select: { id: true, parentId: true, name: true, body: true, likes: true, createdAt: true, status: true },
  });
  return { comment: { ...row, createdAt: row.createdAt.toISOString() }, pending: row.status !== "VISIBLE" };
}

export async function likeComment(id: string) {
  const row = await db.blogComment.update({ where: { id }, data: { likes: { increment: 1 } }, select: { likes: true } });
  return row.likes;
}
