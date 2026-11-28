import type { z } from "zod";
import { db } from "@/lib/db";
import { audit } from "./admin";
import { isPlayableStatus } from "./bunny";
import { slugify } from "./format";
import { assertImage } from "./images";
import { badRequest, conflict, notFound } from "./http";
import type {
  courseUpdateSchema,
  lessonUpdateSchema,
  planCreateSchema,
  planUpdateSchema,
  reorderSchema,
} from "./validations";

/** Admin content operations (plan §6.2, A1–A4, T14). */

/** Static routes under /courses that a course slug must never shadow. */
const RESERVED_SLUGS = new Set(["my", "login", "admin", "terms", "checkout", "learn", "api"]);

function assertSlugAllowed(slug: string) {
  if (RESERVED_SLUGS.has(slug)) throw badRequest(`“${slug}” is reserved. Choose another URL slug.`);
}

export async function uniqueSlug(base: string, excludeId?: string) {
  let root = slugify(base) || "course";
  if (RESERVED_SLUGS.has(root)) root = `${root}-course`;
  for (let i = 0; i < 50; i++) {
    const candidate = i === 0 ? root : `${root}-${i + 1}`;
    const clash = await db.course.findUnique({ where: { slug: candidate } });
    if (!clash || clash.id === excludeId) return candidate;
  }
  return `${root}-${Date.now().toString(36)}`;
}

export async function createCourse(actor: string, input: { title: string; slug?: string; subtitle?: string | null; level?: string | null }) {
  if (input.slug) assertSlugAllowed(input.slug);
  const slug = input.slug ? input.slug : await uniqueSlug(input.title);
  if (input.slug && (await db.course.findUnique({ where: { slug } }))) throw conflict("That URL slug is already used by another course.");
  const max = await db.course.aggregate({ _max: { sortOrder: true } });
  const course = await db.course.create({
    data: {
      title: input.title,
      slug,
      description: "",
      subtitle: input.subtitle ?? null,
      level: input.level ?? null,
      sortOrder: (max._max.sortOrder ?? 0) + 1,
    },
  });
  await audit(actor, "COURSE_CREATE", "Course", course.id, { title: course.title });
  return course;
}

export async function updateCourse(actor: string, courseId: string, input: z.infer<typeof courseUpdateSchema>) {
  const course = await db.course.findUnique({ where: { id: courseId } });
  if (!course) throw notFound("Course");

  // A3: slug is locked once the course has been published.
  if (input.slug && input.slug !== course.slug) {
    assertSlugAllowed(input.slug);
    if (course.publishedAt) throw badRequest("The URL slug can't change after a course has been published (it would break shared links).");
    if (await db.course.findUnique({ where: { slug: input.slug } })) throw conflict("That URL slug is already used by another course.");
  }

  if (input.status === "PUBLISHED" && course.status !== "PUBLISHED") {
    const [lessons, plans] = await Promise.all([
      db.lesson.count({ where: { courseId, status: "PUBLISHED" } }),
      db.coursePlan.count({ where: { courseId, isActive: true } }),
    ]);
    const description = input.description ?? course.description;
    const problems = [
      !description.trim() && "add a description",
      lessons === 0 && "publish at least one lesson",
      plans === 0 && "add an active plan (price)",
    ].filter(Boolean);
    if (problems.length) throw badRequest(`Before publishing, ${problems.join(", ")}.`);
  }

  const updated = await db.course.update({
    where: { id: courseId },
    data: {
      ...input,
      ...(input.status === "PUBLISHED" && !course.publishedAt ? { publishedAt: new Date() } : {}),
    },
  });
  if (input.status && input.status !== course.status) {
    await audit(actor, `COURSE_${input.status}`, "Course", courseId, { from: course.status });
  }
  return updated;
}

export const COVER_MAX_BYTES = 3 * 1024 * 1024;

/** Store an uploaded cover and point the course at it (cache-busted URL). */
export async function setCourseCover(actor: string, courseId: string, image: ArrayBuffer, contentType: string) {
  assertImage(image, contentType, COVER_MAX_BYTES, "1600×900");
  const course = await db.course.findUnique({ where: { id: courseId } });
  if (!course) throw notFound("Course");
  const url = `/api/courses/covers/${courseId}?v=${Date.now().toString(36)}`;
  const bytes = new Uint8Array(image);
  // Two plain writes, not a transaction: sending a few MB to a remote
  // database (Neon us-east-1 from India) can take longer than Prisma's
  // transaction timeout. The bytes go first; if pointing the course at them
  // fails, the old URL still serves the newest image from the same route.
  await db.courseCoverImage.upsert({
    where: { courseId },
    create: { courseId, contentType, bytes },
    update: { contentType, bytes },
  });
  await db.course.update({ where: { id: courseId }, data: { coverImageUrl: url } });
  await audit(actor, "COURSE_COVER_SET", "Course", courseId, { bytes: image.byteLength });
  return url;
}

export async function removeCourseCover(actor: string, courseId: string) {
  await db.$transaction([
    db.courseCoverImage.deleteMany({ where: { courseId } }),
    db.course.update({ where: { id: courseId }, data: { coverImageUrl: null } }),
  ]);
  await audit(actor, "COURSE_COVER_REMOVE", "Course", courseId);
}

/** T14: a course with enrollments or orders can't be deleted — archive it. */
export async function deleteCourse(actor: string, courseId: string) {
  const [enrollments, orders, videos] = await Promise.all([
    db.enrollment.count({ where: { courseId } }),
    db.courseOrder.count({ where: { courseId } }),
    db.lesson.count({ where: { courseId, videoId: { not: null } } }),
  ]);
  if (enrollments || orders) throw badRequest("This course has learners or orders, so it can't be deleted. Archive it instead.");
  if (videos) throw badRequest("Delete the lesson videos first (Curriculum tab), then delete the course.");
  await db.course.delete({ where: { id: courseId } });
  await audit(actor, "COURSE_DELETE", "Course", courseId);
}

export async function createModule(courseId: string, title: string) {
  const max = await db.courseModule.aggregate({ where: { courseId }, _max: { sortOrder: true } });
  return db.courseModule.create({ data: { courseId, title, sortOrder: (max._max.sortOrder ?? -1) + 1 } });
}

export async function deleteModule(moduleId: string) {
  // Lessons survive (moduleId → null via onDelete: SetNull).
  await db.courseModule.delete({ where: { id: moduleId } });
}

export async function createLesson(courseId: string, moduleId: string | null | undefined, title: string) {
  if (moduleId) {
    const m = await db.courseModule.findUnique({ where: { id: moduleId } });
    if (!m || m.courseId !== courseId) throw badRequest("That section belongs to another course.");
  }
  const max = await db.lesson.aggregate({ where: { courseId }, _max: { sortOrder: true } });
  return db.lesson.create({ data: { courseId, moduleId: moduleId ?? null, title, sortOrder: (max._max.sortOrder ?? -1) + 1 } });
}

export async function updateLesson(actor: string, lessonId: string, input: z.infer<typeof lessonUpdateSchema>) {
  const lesson = await db.lesson.findUnique({ where: { id: lessonId }, include: { video: true } });
  if (!lesson) throw notFound("Lesson");
  if (input.status === "PUBLISHED" && (!lesson.video || !isPlayableStatus(lesson.video.status))) {
    throw badRequest("Upload a video and wait until it is ready before publishing this lesson."); // U9
  }
  if (input.moduleId) {
    const m = await db.courseModule.findUnique({ where: { id: input.moduleId } });
    if (!m || m.courseId !== lesson.courseId) throw badRequest("That section belongs to another course.");
  }
  if (input.status === "DRAFT" && lesson.status === "PUBLISHED") {
    const course = await db.course.findUnique({ where: { id: lesson.courseId } });
    const remaining = await db.lesson.count({ where: { courseId: lesson.courseId, status: "PUBLISHED", id: { not: lessonId } } });
    if (course?.status === "PUBLISHED" && remaining === 0) {
      throw badRequest("This is the course's only published lesson. Unpublish the course first.");
    }
  }
  const updated = await db.lesson.update({ where: { id: lessonId }, data: input });
  if (input.status && input.status !== lesson.status) await audit(actor, `LESSON_${input.status}`, "Lesson", lessonId);
  return updated;
}

/** A2: unpublish first; a hard delete cascades progress; the video enters the grace queue. */
export async function deleteLesson(actor: string, lessonId: string) {
  const lesson = await db.lesson.findUnique({ where: { id: lessonId } });
  if (!lesson) throw notFound("Lesson");
  if (lesson.status === "PUBLISHED") throw badRequest("Unpublish the lesson before deleting it.");
  await db.$transaction([
    ...(lesson.videoId ? [db.video.update({ where: { id: lesson.videoId }, data: { detachedAt: new Date() } })] : []),
    db.video.updateMany({ where: { pendingLessonId: lessonId }, data: { pendingLessonId: null, detachedAt: new Date() } }),
    db.lesson.delete({ where: { id: lessonId } }),
  ]);
  await audit(actor, "LESSON_DELETE", "Lesson", lessonId, { title: lesson.title });
}

/** A1: full curriculum order in one transaction. */
export async function reorder(input: z.infer<typeof reorderSchema>) {
  const [modules, lessons] = await Promise.all([
    db.courseModule.findMany({ where: { courseId: input.courseId }, select: { id: true } }),
    db.lesson.findMany({ where: { courseId: input.courseId }, select: { id: true } }),
  ]);
  const moduleIds = new Set(modules.map((m) => m.id));
  const lessonIds = new Set(lessons.map((l) => l.id));
  const seen = new Set<string>();
  for (const m of input.modules) {
    if (!moduleIds.has(m.id)) throw badRequest("Unknown section in reorder.");
    for (const l of m.lessonIds) {
      if (!lessonIds.has(l) || seen.has(l)) throw badRequest("Invalid lesson in reorder.");
      seen.add(l);
    }
  }
  for (const l of input.unassigned) {
    if (!lessonIds.has(l) || seen.has(l)) throw badRequest("Invalid lesson in reorder.");
    seen.add(l);
  }
  let order = 0;
  const ops = [
    ...input.modules.map((m, i) => db.courseModule.update({ where: { id: m.id }, data: { sortOrder: i } })),
    ...input.modules.flatMap((m) =>
      m.lessonIds.map((l) => db.lesson.update({ where: { id: l }, data: { moduleId: m.id, sortOrder: order++ } }))
    ),
    ...input.unassigned.map((l) => db.lesson.update({ where: { id: l }, data: { moduleId: null, sortOrder: order++ } })),
  ];
  await db.$transaction(ops);
}

export async function createPlan(actor: string, input: z.infer<typeof planCreateSchema>) {
  const course = await db.course.findUnique({ where: { id: input.courseId } });
  if (!course) throw notFound("Course");
  const max = await db.coursePlan.aggregate({ where: { courseId: input.courseId }, _max: { sortOrder: true } });
  const plan = await db.coursePlan.create({
    data: {
      courseId: input.courseId,
      name: input.name,
      pricePaise: Math.round(input.priceRupees * 100),
      durationDays: input.durationDays,
      sortOrder: (max._max.sortOrder ?? -1) + 1,
    },
  });
  await audit(actor, "PLAN_CREATE", "CoursePlan", plan.id, { pricePaise: plan.pricePaise, durationDays: plan.durationDays });
  return plan;
}

/** T6: editing a plan never touches existing orders (they hold snapshots). */
export async function updatePlan(actor: string, planId: string, input: z.infer<typeof planUpdateSchema>) {
  const plan = await db.coursePlan.findUnique({ where: { id: planId }, include: { course: true } });
  if (!plan) throw notFound("Plan");
  if (input.isActive === false && plan.course.status === "PUBLISHED") {
    const others = await db.coursePlan.count({ where: { courseId: plan.courseId, isActive: true, id: { not: planId } } });
    if (others === 0) throw badRequest("A published course needs at least one active plan.");
  }
  const { priceRupees, ...rest } = input;
  const updated = await db.coursePlan.update({
    where: { id: planId },
    data: { ...rest, ...(priceRupees !== undefined ? { pricePaise: Math.round(priceRupees * 100) } : {}) },
  });
  await audit(actor, "PLAN_UPDATE", "CoursePlan", planId, input);
  return updated;
}

export async function deletePlan(actor: string, planId: string) {
  const plan = await db.coursePlan.findUnique({ where: { id: planId }, include: { _count: { select: { orders: true } } } });
  if (!plan) throw notFound("Plan");
  if (plan._count.orders > 0) throw badRequest("This plan has orders, so it can't be deleted. Deactivate it instead.");
  await updatePlan(actor, planId, { isActive: false }); // runs the "last active plan" check
  await db.coursePlan.delete({ where: { id: planId } });
  await audit(actor, "PLAN_DELETE", "CoursePlan", planId);
}
