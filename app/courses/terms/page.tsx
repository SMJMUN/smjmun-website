import type { Metadata } from "next";

export const metadata: Metadata = { title: "Course terms & refund policy" };

/**
 * Plan Phase 4: terms covering watermarking, no-recording, single device and
 * refunds. ⚠ The refund window is a placeholder until the client answers
 * plan §10 question 2 — keep REFUND_POLICY in sync with that decision.
 */
const REFUND_POLICY =
  "If you are not satisfied, write to us within 7 days of purchase. Refunds are considered when less than 20% of the course has been watched. Approved refunds are returned to the original payment method within 7–10 working days.";

const sections: { title: string; body: string[] }[] = [
  {
    title: "Your access",
    body: [
      "Each purchase gives one person access to one course for the plan's duration. Access ends at 11:59 PM IST on the last day shown on your account.",
      "Renewing before your access ends adds the new days after your current end date. Renewing after it ends starts the new period from the day you pay. Your progress is kept either way.",
      "Courses that are retired stay available to enrolled learners until their access ends.",
    ],
  },
  {
    title: "One device at a time",
    body: [
      "Your account can be signed in on one device at a time. Signing in on a new device signs the previous one out.",
      "Accounts are personal. If an account keeps switching between devices in a way that suggests sharing, it is locked for 24 hours. Contact us if this happens by mistake.",
    ],
  },
  {
    title: "Watermarks, downloads and recording",
    body: [
      "Course videos are streamed only on smjmun.com and can't be downloaded.",
      "Every video shows your name, part of your email address and a learner ID as a watermark. Removing or hiding the watermark stops playback.",
      "Recording, copying, re-uploading or sharing course videos is not allowed. Copies can be traced to the account through the watermark, and the account will be closed without a refund.",
    ],
  },
  { title: "Refunds", body: [REFUND_POLICY, "Accidental duplicate payments for the same course are always refunded on request."] },
  {
    title: "Contact",
    body: ["Questions about a payment, your access or a refund: use the contact page on smjmun.com and include your order ID."],
  },
];

export default function TermsPage() {
  return (
    <article className="mx-auto max-w-3xl space-y-10 py-4">
      <header>
        <span className="section-label mb-3 block">SMJMUN Courses</span>
        <h1 className="text-3xl text-ink sm:text-5xl">Course terms &amp; refund policy</h1>
      </header>
      {sections.map((s) => (
        <section key={s.title}>
          <h2 className="mb-3 text-xl text-ink sm:text-2xl">{s.title}</h2>
          <div className="space-y-3 text-[15px] leading-relaxed text-ink/76">
            {s.body.map((p) => (
              <p key={p}>{p}</p>
            ))}
          </div>
        </section>
      ))}
    </article>
  );
}
