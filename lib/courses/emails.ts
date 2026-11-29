import { sendEmail } from "@/lib/email/send-email";
import { getBaseEmailWrapper } from "@/lib/email/templates/base-email-wrapper";
import { appUrl, SUPPORT_EMAIL } from "./config";
import { formatDateIST, formatPrice } from "./format";

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const h2 = (t: string) => `<h2 style="margin-bottom:16px;color:#18171C;">${t}</h2>`;
const p = (t: string) => `<p style="color:#333;margin-bottom:16px;line-height:1.6;">${t}</p>`;
const small = (t: string) => `<p style="color:#64748b;font-size:13px;line-height:1.6;">${t}</p>`;
const button = (href: string, label: string) =>
  `<p style="margin:24px 0;"><a href="${href}" style="background:#83090E;color:#fff;padding:12px 24px;border-radius:10px;text-decoration:none;font-weight:600;display:inline-block;">${label}</a></p>`;

async function send(to: string, subject: string, body: string, type: string) {
  const r = await sendEmail({ to, subject, html: getBaseEmailWrapper(body, subject), type });
  return r.success;
}

export function sendLoginCodeEmail(email: string, code: string) {
  return send(
    email,
    "SMJMUN Courses — your sign-in code",
    h2("Your SMJMUN Courses sign-in code") +
      p("Use this code to sign in. It expires in 10 minutes.") +
      `<div style="font-size:32px;font-weight:700;letter-spacing:8px;color:#83090E;margin-bottom:24px;">${code}</div>` +
      small("Signing in will sign you out of SMJMUN Courses on any other device. If you did not request this code, you can ignore this email."),
    "COURSES_LOGIN"
  );
}

export function sendSignedInElsewhereEmail(email: string, userAgent: string | null) {
  const device = userAgent ? esc(describeDevice(userAgent)) : "a new device";
  return send(
    email,
    "SMJMUN Courses — new sign-in on another device",
    h2("You signed in on another device") +
      p(`Your SMJMUN Courses account was just signed in on ${device}. Your other device has been signed out, because each account can be used on one device at a time.`) +
      small(`If this wasn't you, sign in again to take your account back and contact ${SUPPORT_EMAIL}.`),
    "COURSES_SIGNED_IN_ELSEWHERE"
  );
}

export function sendDeviceLockedEmail(email: string, until: Date) {
  return send(
    email,
    "SMJMUN Courses — account temporarily locked",
    h2("Your account is temporarily locked") +
      p(`Your account was signed in on different devices too many times in 24 hours, which usually means it is being shared. Each SMJMUN Courses account is for one person on one device at a time.`) +
      p(`You can sign in again after <b>${esc(until.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }))} IST</b>.`) +
      small(`If you think this is a mistake, reply to this email or write to ${SUPPORT_EMAIL} and we will unlock it.`),
    "COURSES_LOCKED"
  );
}

export function sendReceiptEmail(input: {
  email: string;
  name: string | null;
  courseTitle: string;
  courseSlug: string;
  planName: string;
  amountPaise: number;
  currency: string;
  hdfcOrderId: string;
  expiresAt: Date | null;
}) {
  const until = input.expiresAt ? `until <b>${formatDateIST(input.expiresAt)}</b> (11:59 PM IST)` : "with <b>lifetime access</b>";
  return send(
    input.email,
    `Payment received — ${input.courseTitle}`,
    h2("Payment received. You're enrolled!") +
      p(`${input.name ? `Hi ${esc(input.name)}, ` : ""}thank you for your purchase. You can now watch <b>${esc(input.courseTitle)}</b> ${until}.`) +
      `<table style="width:100%;border-collapse:collapse;margin:8px 0 16px;font-size:14px;color:#333;">
        <tr><td style="padding:6px 0;color:#64748b;">Plan</td><td style="padding:6px 0;text-align:right;">${esc(input.planName)}</td></tr>
        <tr><td style="padding:6px 0;color:#64748b;">Amount paid</td><td style="padding:6px 0;text-align:right;">${formatPrice(input.amountPaise, input.currency)}</td></tr>
        <tr><td style="padding:6px 0;color:#64748b;">Order ID</td><td style="padding:6px 0;text-align:right;">${esc(input.hdfcOrderId)}</td></tr>
      </table>` +
      button(`${appUrl()}/courses/${input.courseSlug}`, "Start learning") +
      small("Videos are for your personal use. Each video carries your name as a watermark, and your account works on one device at a time."),
    "COURSES_RECEIPT"
  );
}

export function sendExpiryReminderEmail(input: { email: string; courseTitle: string; courseSlug: string; expiresAt: Date }) {
  return send(
    input.email,
    `Your access to ${input.courseTitle} ends soon`,
    h2("Your course access ends soon") +
      p(`Your access to <b>${esc(input.courseTitle)}</b> ends on <b>${formatDateIST(input.expiresAt)}</b> at 11:59 PM IST. Renew before then and the new days are added on top, so you lose nothing.`) +
      button(`${appUrl()}/courses/${input.courseSlug}`, "Renew access"),
    "COURSES_EXPIRY_REMINDER"
  );
}

export function sendAccessEndedEmail(input: { email: string; courseTitle: string; courseSlug: string }) {
  return send(
    input.email,
    `Your access to ${input.courseTitle} has ended`,
    h2("Your course access has ended") +
      p(`Your access to <b>${esc(input.courseTitle)}</b> has ended. Your progress is saved: renew any time to continue where you left off.`) +
      button(`${appUrl()}/courses/${input.courseSlug}`, "Renew access"),
    "COURSES_ACCESS_ENDED"
  );
}

function describeDevice(ua: string): string {
  const os = /iPhone|iPad/.test(ua) ? "iPhone/iPad" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "a device";
  const br = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "a browser";
  return `${br} on ${os}`;
}

/** Learner feedback → founder/owner (COURSE_FEEDBACK_EMAILS). Reply goes straight to the learner. */
export async function sendFeedbackEmail(input: {
  to: string[];
  learnerName: string | null;
  learnerEmail: string;
  courseTitle: string;
  courseId: string;
  lessonTitle: string | null;
  rating: number;
  message: string;
}) {
  const stars = "★".repeat(input.rating) + "☆".repeat(5 - input.rating);
  const subject = `New feedback (${input.rating}/5) — ${input.courseTitle}`;
  const body =
    h2("New course feedback") +
    `<div style="font-size:26px;letter-spacing:4px;color:#83090E;margin-bottom:12px;">${stars}</div>` +
    `<table style="width:100%;border-collapse:collapse;margin:0 0 16px;font-size:14px;color:#333;">
      <tr><td style="padding:6px 0;color:#64748b;width:120px;">From</td><td style="padding:6px 0;">${esc(input.learnerName || "—")}</td></tr>
      <tr><td style="padding:6px 0;color:#64748b;">Email</td><td style="padding:6px 0;"><a href="mailto:${esc(input.learnerEmail)}">${esc(input.learnerEmail)}</a></td></tr>
      <tr><td style="padding:6px 0;color:#64748b;">Course</td><td style="padding:6px 0;">${esc(input.courseTitle)}</td></tr>
      ${input.lessonTitle ? `<tr><td style="padding:6px 0;color:#64748b;">Lesson</td><td style="padding:6px 0;">${esc(input.lessonTitle)}</td></tr>` : ""}
    </table>` +
    `<blockquote style="margin:0 0 16px;padding:12px 16px;border-left:3px solid #83090E;background:#faf6f1;color:#222;white-space:pre-line;line-height:1.6;">${esc(input.message)}</blockquote>` +
    button(`${appUrl()}/courses/admin/${input.courseId}#feedback`, "See all feedback") +
    small("Reply to this email to answer the learner directly.");
  const r = await sendEmail({ to: input.to, subject, html: getBaseEmailWrapper(body, subject), type: "COURSES_FEEDBACK", replyTo: input.learnerEmail });
  return r.success;
}
