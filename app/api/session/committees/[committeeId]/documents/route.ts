import { z } from "zod";
import { db } from "@/lib/db";
import { requireCommittee } from "@/lib/live-command/access";
import { logActivity } from "@/lib/live-command/activity";
import { safeFileName, validateUpload } from "@/lib/live-command/documents";
import { badRequest, conflict, forbidden, route } from "@/lib/live-command/http";

type Ctx = { params: Promise<{ committeeId: string }> };

const DELEGATE_TYPES = ["POSITION_PAPER", "WORKING_PAPER", "DRAFT_RESOLUTION", "AMENDMENT", "OTHER"] as const;
const ALL_TYPES = ["BACKGROUND_GUIDE", ...DELEGATE_TYPES] as const;

const meta = z.object({
  title: z.string().trim().min(2, "Give the document a title").max(200),
  type: z.enum(ALL_TYPES),
  sponsors: z.string().trim().max(500).optional(),
  visibility: z.enum(["COMMITTEE", "STAFF"]).optional(),
});

export const POST = route<Ctx>(async (request, ctx) => {
  const { committeeId } = await ctx.params;
  const c = await requireCommittee(committeeId, "view");
  if (!c.isStaff && !c.delegate) throw forbidden();
  if (!c.isStaff && c.delegate?.category === "PRESS") {
    throw forbidden("Press participants cannot submit committee documents.");
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw badRequest("Upload the document as multipart form data (max 4 MB).");
  }
  const file = form.get("file");
  if (!(file instanceof File)) throw badRequest("Choose a file to upload.");
  const m = meta.parse({
    title: form.get("title"),
    type: form.get("type"),
    sponsors: form.get("sponsors") || undefined,
    visibility: form.get("visibility") || undefined,
  });
  if (!c.isStaff && !(DELEGATE_TYPES as readonly string[]).includes(m.type)) {
    throw forbidden("Delegates can submit position papers, working papers, draft resolutions and amendments.");
  }
  if (!c.isStaff) {
    const count = await db.lcDocument.count({ where: { committeeId, participantId: c.delegate!.id } });
    if (count >= 25) throw conflict("You have reached the limit of 25 submitted documents.");
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const { mime } = validateUpload(file.name, bytes);

  const doc = await db.lcDocument.create({
    data: {
      committeeId,
      title: m.title,
      type: m.type,
      status: c.isStaff ? (m.type === "BACKGROUND_GUIDE" ? "PUBLISHED" : "APPROVED") : "SUBMITTED",
      visibility: c.isStaff ? (m.visibility ?? "COMMITTEE") : "STAFF",
      participantId: c.isStaff ? null : c.delegate!.id,
      uploadedBy: c.access.user.email,
      sponsors: m.sponsors || null,
      fileName: safeFileName(file.name),
      mimeType: mime,
      sizeBytes: bytes.length,
      data: Buffer.from(bytes),
    },
    select: { id: true, title: true },
  });
  await db.lcCommittee.update({ where: { id: committeeId }, data: { liveVersion: { increment: 1 } } });
  await logActivity({
    conferenceId: c.committee.conferenceId,
    committeeId,
    actor: c.access.user.email,
    type: "DOCUMENT_SUBMITTED",
    message: `${c.isStaff ? "Staff uploaded" : `${c.delegate!.portfolio ?? "A delegate"} submitted`} ${m.type.toLowerCase().replace("_", " ")}: "${m.title}"`,
  });
  return { ok: true, document: doc };
});
