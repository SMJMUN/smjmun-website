import type { z } from "zod";
import { db } from "@/lib/db";
import { audit } from "./admin";
import { normalizeEmail, revokeAllSessions } from "./auth";
import { endOfDayIST, extendEnrollment, revokeEnrollment, setEnrollmentExpiry } from "./enrollment";
import { badRequest, conflict, notFound } from "./http";
import { markPaidAndEnroll, verifyOrder } from "./orders";
import type { enrollmentActionSchema, orderActionSchema } from "./validations";

/** Admin: Learners tab (A4, S2–S4, P7). */
export async function runEnrollmentAction(actor: string, input: z.infer<typeof enrollmentActionSchema>) {
  switch (input.action) {
    case "grant": {
      const course = await db.course.findUnique({ where: { id: input.courseId } });
      if (!course) throw notFound("Course");
      const email = normalizeEmail(input.email);
      const learner = await db.learner.upsert({
        where: { email },
        update: input.name ? { name: input.name } : {},
        create: { email, name: input.name ?? null },
      });
      const e = await db.$transaction((tx) =>
        extendEnrollment(tx, { learnerId: learner.id, courseId: input.courseId, durationDays: input.durationDays, source: "ADMIN_GRANT" })
      );
      await audit(actor, "ENROLLMENT_GRANT", "Enrollment", e.id, { email, durationDays: input.durationDays });
      return { ok: true, message: `Access granted to ${email}.` };
    }
    case "extend": {
      const e = await db.enrollment.findUnique({ where: { learnerId_courseId: { learnerId: input.learnerId, courseId: input.courseId } } });
      if (!e) throw notFound("Enrollment");
      if (input.days > 0) {
        await db.$transaction((tx) =>
          extendEnrollment(tx, { learnerId: input.learnerId, courseId: input.courseId, durationDays: input.days, source: e.source })
        );
      } else if (input.days < 0) {
        if (!e.expiresAt) throw badRequest("This is lifetime access. Set an end date instead.");
        await db.enrollment.update({
          where: { id: e.id },
          data: { expiresAt: endOfDayIST(new Date(e.expiresAt.getTime() + input.days * 86400_000)) },
        });
      }
      await audit(actor, "ENROLLMENT_EXTEND", "Enrollment", e.id, { days: input.days });
      return { ok: true, message: input.days >= 0 ? `Added ${input.days} days.` : `Removed ${-input.days} days.` };
    }
    case "setExpiry": {
      const expiresAt = input.expiresOn ? endOfDayIST(new Date(`${input.expiresOn}T12:00:00+05:30`)) : null;
      const e = await setEnrollmentExpiry(input.learnerId, input.courseId, expiresAt);
      await audit(actor, "ENROLLMENT_SET_EXPIRY", "Enrollment", e.id, { expiresOn: input.expiresOn });
      return { ok: true, message: expiresAt ? "End date updated." : "Changed to lifetime access." };
    }
    case "revoke": {
      const r = await revokeEnrollment(input.learnerId, input.courseId, input.reason);
      if (!r.count) throw badRequest("Access was already removed.");
      await audit(actor, "ENROLLMENT_REVOKE", "Learner", input.learnerId, { courseId: input.courseId, reason: input.reason });
      return { ok: true, message: "Access removed. Their player stops within 30 seconds." };
    }
    case "restore": {
      const r = await db.enrollment.updateMany({
        where: { learnerId: input.learnerId, courseId: input.courseId, revokedAt: { not: null } },
        data: { revokedAt: null, revokedReason: null },
      });
      if (!r.count) throw badRequest("Access is not revoked.");
      await audit(actor, "ENROLLMENT_RESTORE", "Learner", input.learnerId, { courseId: input.courseId });
      return { ok: true, message: "Access restored." };
    }
    case "signOut": {
      const r = await revokeAllSessions(input.learnerId, "ADMIN");
      await audit(actor, "LEARNER_SIGN_OUT", "Learner", input.learnerId, { sessions: r.count });
      return { ok: true, message: r.count ? "Signed out of all devices." : "No active device to sign out." };
    }
    case "unlock": {
      await db.learner.update({ where: { id: input.learnerId }, data: { lockedUntil: null } });
      await audit(actor, "LEARNER_UNLOCK", "Learner", input.learnerId);
      return { ok: true, message: "Account unlocked." };
    }
    case "changeEmail": {
      const email = normalizeEmail(input.email);
      const learner = await db.learner.findUnique({ where: { id: input.learnerId } });
      if (!learner) throw notFound("Learner");
      if (await db.learner.findUnique({ where: { email } })) throw conflict("Another account already uses that email.");
      await db.learner.update({ where: { id: learner.id }, data: { email } });
      await revokeAllSessions(learner.id, "ADMIN");
      await audit(actor, "LEARNER_CHANGE_EMAIL", "Learner", learner.id, { from: learner.email, to: email });
      return { ok: true, message: `Email changed to ${email}. They must sign in again.` };
    }
  }
}

/** Admin: Orders tab (T2, T4, T5, T11). */
export async function runOrderAction(actor: string, orderId: string, input: z.infer<typeof orderActionSchema>) {
  const order = await db.courseOrder.findUnique({ where: { id: orderId } });
  if (!order) throw notFound("Order");
  switch (input.action) {
    case "reconcile": {
      const r = await verifyOrder(orderId, null);
      await audit(actor, "ORDER_RECONCILE", "CourseOrder", orderId, { outcome: r.outcome });
      return { ok: true, message: `Order is ${r.outcome}.` };
    }
    case "refund": {
      if (order.status !== "PAID") throw badRequest("Only paid orders can be marked refunded.");
      await db.courseOrder.update({ where: { id: orderId }, data: { status: "REFUNDED" } });
      if (input.revoke) {
        await revokeEnrollment(order.learnerId, order.courseId, `Refunded order ${order.hdfcOrderId}`);
      } else if (input.reduceDays) {
        const e = await db.enrollment.findUnique({ where: { learnerId_courseId: { learnerId: order.learnerId, courseId: order.courseId } } });
        if (e?.expiresAt) {
          await db.enrollment.update({
            where: { id: e.id },
            data: { expiresAt: endOfDayIST(new Date(e.expiresAt.getTime() - input.reduceDays * 86400_000)) },
          });
        }
      }
      await audit(actor, "ORDER_REFUND", "CourseOrder", orderId, { revoke: input.revoke, reduceDays: input.reduceDays ?? 0, note: input.note });
      return { ok: true, message: "Order marked refunded. Remember to issue the refund in the HDFC dashboard." };
    }
    case "clearFlag": {
      if (!order.flaggedReason) throw badRequest("This order is not flagged.");
      if (input.grant) {
        if (order.status === "PAID") {
          await db.courseOrder.update({ where: { id: orderId }, data: { flaggedReason: null } });
        } else {
          await db.courseOrder.update({ where: { id: orderId }, data: { flaggedReason: null } });
          await markPaidAndEnroll(orderId, { paymentId: order.paymentId, hdfcStatus: order.hdfcStatus ?? "ADMIN_APPROVED" });
        }
      } else {
        await db.courseOrder.update({
          where: { id: orderId },
          data: { flaggedReason: null, ...(order.status !== "PAID" ? { status: "FAILED" } : {}) },
        });
      }
      await audit(actor, "ORDER_CLEAR_FLAG", "CourseOrder", orderId, { grant: input.grant, flaggedReason: order.flaggedReason });
      return { ok: true, message: input.grant ? "Flag cleared." : "Flag cleared without granting access." };
    }
  }
}
