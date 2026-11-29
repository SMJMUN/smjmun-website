import { NextResponse } from "next/server";
import { allowComment, commentInputSchema, createComment, hashIp, likeComment, listComments } from "@/lib/blog-comments";

export const dynamic = "force-dynamic";

const ipOf = (req: Request) => req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || undefined;

// GET /api/blogs/comments?slug=my-post
export async function GET(req: Request) {
  const slug = new URL(req.url).searchParams.get("slug") ?? "";
  if (!/^[a-z0-9-]{1,200}$/i.test(slug)) return NextResponse.json({ comments: [] }, { status: 400 });
  try {
    return NextResponse.json({ comments: await listComments(slug) });
  } catch (e) {
    console.error("[GET /api/blogs/comments]", e);
    return NextResponse.json({ comments: [], message: "Comments are unavailable right now." }, { status: 503 });
  }
}

// POST { postSlug, name, body, parentId?, website? }   → create
// POST { like: "<commentId>" }                          → +1 like
export async function POST(req: Request) {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return NextResponse.json({ message: "Invalid request." }, { status: 400 });
  }
  const ipHash = hashIp(ipOf(req));

  if (json && typeof json === "object" && "like" in json) {
    const id = String((json as { like: unknown }).like);
    if (!/^[a-z0-9]{10,40}$/i.test(id) || !allowComment(`like:${ipHash}:${id}`, 1, 24 * 3600_000)) {
      return NextResponse.json({ message: "Already liked." }, { status: 429 });
    }
    try {
      return NextResponse.json({ likes: await likeComment(id) });
    } catch {
      return NextResponse.json({ message: "Comment not found." }, { status: 404 });
    }
  }

  const parsed = commentInputSchema.safeParse(json);
  if (!parsed.success) {
    // Honeypot hits get a fake success so bots don't learn anything.
    if (parsed.error.issues.some((i) => i.path[0] === "website")) return NextResponse.json({ ok: true, pending: true });
    return NextResponse.json({ message: parsed.error.issues[0]?.message ?? "Invalid comment." }, { status: 400 });
  }
  if (!allowComment(`c:${ipHash ?? "anon"}`)) {
    return NextResponse.json({ message: "You're commenting a lot. Please wait a few minutes." }, { status: 429 });
  }
  try {
    const { comment, pending } = await createComment(parsed.data, ipHash);
    return NextResponse.json({ ok: true, pending, comment: pending ? null : comment });
  } catch (e) {
    if ((e as Error).message === "PARENT_NOT_FOUND") return NextResponse.json({ message: "That comment no longer exists." }, { status: 404 });
    console.error("[POST /api/blogs/comments]", e);
    return NextResponse.json({ message: "Couldn't post your comment. Please try again." }, { status: 500 });
  }
}
