import { db } from "@/lib/db";
import { requireCommittee } from "@/lib/live-command/access";
import { logActivity } from "@/lib/live-command/activity";
import { contentDisposition } from "@/lib/live-command/documents";
import { conflict, forbidden, notFound, route } from "@/lib/live-command/http";

type Ctx = { params: Promise<{ documentId: string }> };

async function loadForViewer(documentId: string) {
  const meta = await db.lcDocument.findUnique({
    where: { id: documentId },
    select: { id: true, committeeId: true, visibility: true, participantId: true, status: true, title: true },
  });
  if (!meta) throw notFound("Document");
  const c = await requireCommittee(meta.committeeId, "view").catch(() => {
    throw notFound("Document");
  });
  const own = !!c.delegate && meta.participantId === c.delegate.id;
  if (!c.isStaff && !own && meta.visibility !== "COMMITTEE") throw notFound("Document");
  return { meta, c, own };
}

export const GET = route<Ctx>(async (request, ctx) => {
  const { documentId } = await ctx.params;
  await loadForViewer(documentId);
  const doc = await db.lcDocument.findUniqueOrThrow({ where: { id: documentId } });
  const inline = new URL(request.url).searchParams.get("inline") === "1" && doc.mimeType === "application/pdf";
  return new Response(new Uint8Array(doc.data), {
    headers: {
      "Content-Type": doc.mimeType,
      "Content-Length": String(doc.sizeBytes),
      "Content-Disposition": contentDisposition(doc.fileName, inline),
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
      "Content-Security-Policy": "sandbox",
    },
  });
});

export const DELETE = route<Ctx>(async (_req, ctx) => {
  const { documentId } = await ctx.params;
  const { meta, c, own } = await loadForViewer(documentId);
  if (!c.isStaff) {
    if (!own) throw forbidden();
    if (meta.status !== "SUBMITTED") throw conflict("This document has already been reviewed and can no longer be withdrawn.");
  }
  const voting = await db.lcVote.findFirst({ where: { documentId, status: "OPEN" } });
  if (voting) throw conflict("A vote on this document is in progress.");
  await db.lcDocument.delete({ where: { id: documentId } });
  await db.lcCommittee.update({ where: { id: meta.committeeId }, data: { liveVersion: { increment: 1 } } });
  await logActivity({
    conferenceId: c.committee.conferenceId,
    committeeId: meta.committeeId,
    actor: c.access.user.email,
    type: "DOCUMENT_DELETED",
    message: `Document ${own && !c.isStaff ? "withdrawn" : "removed"}: "${meta.title}"`,
  });
  return { ok: true };
});
