import type { Metadata } from "next";
import Link from "next/link";
import { getLearner } from "@/lib/courses/auth";
import { isCourseAdminEmail } from "@/lib/courses/admin";
import { Toaster } from "./_components/ui";
import { CoursesHeader } from "./_components/CoursesHeader";

const DESCRIPTION =
  "Model United Nations video courses by SMJMUN: research, public speaking, caucusing and resolution drafting, taught by experienced chairs.";

// Overrides the site-wide keywords / social titles so Courses pages carry their own wording.
export const metadata: Metadata = {
  title: { default: "Courses", template: "%s · SMJMUN Courses" },
  description: DESCRIPTION,
  keywords: ["Model United Nations", "MUN course", "MUN training", "SMJMUN", "public speaking", "position paper", "resolution drafting"],
  openGraph: { title: "SMJMUN Courses", description: DESCRIPTION, siteName: "SMJMUN" },
  twitter: { title: "SMJMUN Courses", description: DESCRIPTION },
};

export const dynamic = "force-dynamic";

export default async function CoursesLayout({ children }: { children: React.ReactNode }) {
  const learner = await getLearner();
  return (
    <div className="courses-theme relative flex min-h-screen flex-col overflow-x-clip bg-cream text-ink lining-nums">
      {/* Warm paper glow (same as the Dais stage) */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 -z-0 h-[720px] bg-[radial-gradient(ellipse_at_50%_0%,rgba(187,139,87,0.12),transparent_65%)]" />
      <CoursesHeader
        user={learner ? { email: learner.email, name: learner.name, avatarUrl: learner.avatarUrl } : null}
        isAdmin={!!learner && isCourseAdminEmail(learner.email)}
      />
      <main className="relative mx-auto w-full flex-1 max-w-[1400px] px-4 pb-24 pt-6 sm:px-6 lg:px-8">{children}</main>
      <footer className="relative border-t border-line py-8">
        <div className="mx-auto flex max-w-[1400px] flex-wrap items-center justify-between gap-3 px-4 text-xs text-ink/55 sm:px-6 lg:px-8">
          <span>© {new Date().getFullYear()} SMJMUN</span>
          <span className="flex gap-4">
            <Link href="/courses/terms" className="hover:text-ink">Course terms &amp; refunds</Link>
            <Link href="/contact" className="hover:text-ink">Support</Link>
            <Link href="/" className="hover:text-ink">smjmun.com</Link>
          </span>
        </div>
      </footer>
      <Toaster />
    </div>
  );
}
