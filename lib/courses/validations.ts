import { z } from "zod";

const id = z.string().min(1).max(64);
const text = (max: number) => z.string().trim().max(max);
const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

export const emailSchema = z.object({ email: z.string().trim().toLowerCase().email().max(200) });
export const verifySchema = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
  code: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code."),
});
export const profileSchema = z.object({
  name: text(100).min(2, "Enter your full name."),
  phone: z
    .string()
    .trim()
    .transform((v) => v.replace(/[\s-]/g, ""))
    .pipe(z.string().regex(/^(\+91)?[6-9]\d{9}$/, "Enter a valid 10-digit Indian mobile number.")),
});

export const orderSchema = z.object({ courseId: id, planId: id });

export const heartbeatSchema = z.object({
  lessonId: id,
  positionSec: z.number().min(0).max(24 * 3600),
  watchedDeltaSec: z.number().min(0).max(3600).default(0),
  tabId: z.string().min(4).max(64),
  claim: z.boolean().default(false),
  playing: z.boolean().default(false),
});

export const playbackSchema = z.object({
  startSec: z.number().min(0).max(24 * 3600).optional(),
  autoplay: z.boolean().optional(),
});

export const completeSchema = z.object({ positionSec: z.number().min(0).max(24 * 3600).optional() });

// ─── Admin ─────────────────────────────────────────────────────────

const slug = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers and dashes.")
  .max(80);

const url = z
  .string()
  .trim()
  .max(1000)
  .refine((v) => v === "" || /^https:\/\//.test(v) || v.startsWith("/"), "Use an https:// URL or a site path.")
  .nullish()
  .transform((v) => (v ? v : null));

export const courseCreateSchema = z.object({
  title: text(160).min(3),
  slug: slug.optional(),
  subtitle: optText(240).optional(),
  level: optText(60).optional(),
});

export const courseUpdateSchema = z.object({
  title: text(160).min(3).optional(),
  slug: slug.optional(),
  subtitle: optText(240).optional(),
  description: text(20000).optional(),
  coverImageUrl: url.optional(),
  level: optText(60).optional(),
  bunnyCollectionId: optText(64).optional(),
  sortOrder: z.number().int().min(-10000).max(10000).optional(),
  status: z.enum(["DRAFT", "PUBLISHED", "ARCHIVED"]).optional(),
});

export const moduleCreateSchema = z.object({ courseId: id, title: text(160).min(1) });
export const moduleUpdateSchema = z.object({ title: text(160).min(1) });

export const lessonCreateSchema = z.object({
  courseId: id,
  moduleId: id.nullish(),
  title: text(160).min(1),
});
export const lessonUpdateSchema = z.object({
  title: text(160).min(1).optional(),
  description: optText(5000).optional(),
  isPreview: z.boolean().optional(),
  status: z.enum(["DRAFT", "PUBLISHED"]).optional(),
  moduleId: id.nullish(),
});

export const reorderSchema = z.object({
  courseId: id,
  modules: z.array(z.object({ id, lessonIds: z.array(id).max(500) })).max(100),
  unassigned: z.array(id).max(500).default([]),
});

export const planCreateSchema = z.object({
  courseId: id,
  name: text(60).min(1),
  priceRupees: z.number().min(1).max(500000),
  durationDays: z.number().int().min(1).max(3650).nullable(),
});
export const planUpdateSchema = z.object({
  name: text(60).min(1).optional(),
  priceRupees: z.number().min(1).max(500000).optional(),
  durationDays: z.number().int().min(1).max(3650).nullable().optional(),
  isActive: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(1000).optional(),
});

export const uploadStartSchema = z.object({ replace: z.boolean().default(false) });
export const videoStatusSchema = z.object({ status: z.enum(["UPLOADING", "PROCESSING"]) });

export const enrollmentActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("grant"),
    courseId: id,
    email: z.string().trim().toLowerCase().email().max(200),
    durationDays: z.number().int().min(1).max(3650).nullable(),
    name: optText(100).optional(),
  }),
  z.object({ action: z.literal("extend"), courseId: id, learnerId: id, days: z.number().int().min(-3650).max(3650) }),
  z.object({ action: z.literal("setExpiry"), courseId: id, learnerId: id, expiresOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable() }),
  z.object({ action: z.literal("revoke"), courseId: id, learnerId: id, reason: text(200).min(2) }),
  z.object({ action: z.literal("restore"), courseId: id, learnerId: id }),
  z.object({ action: z.literal("signOut"), learnerId: id }),
  z.object({ action: z.literal("unlock"), learnerId: id }),
  z.object({ action: z.literal("changeEmail"), learnerId: id, email: z.string().trim().toLowerCase().email().max(200) }),
]);

export const orderActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("reconcile") }),
  z.object({ action: z.literal("refund"), revoke: z.boolean(), reduceDays: z.number().int().min(0).max(3650).optional(), note: text(300).optional() }),
  z.object({ action: z.literal("clearFlag"), grant: z.boolean() }),
]);

export const mockPaySchema = z.object({ outcome: z.enum(["success", "failure", "wrong-amount"]) });

// ─── Discussion + feedback ─────────────────────────────────────────

export const commentSchema = z.object({
  body: z.string().trim().min(1, "Write something first.").max(2000, "Keep comments under 2000 characters."),
  parentId: id.nullish(),
});

export const feedbackSchema = z.object({
  courseId: id,
  lessonId: id.nullish(),
  rating: z.number().int().min(1, "Pick a rating.").max(5),
  message: z.string().trim().min(3, "Tell us a little more.").max(3000),
});
