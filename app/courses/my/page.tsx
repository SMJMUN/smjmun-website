import type { Metadata } from "next";
import { ArrowRight, BookOpen, Clock, CreditCard, PlayCircle } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getLearner } from "@/lib/courses/auth";
import { listCatalog, myCourses } from "@/lib/courses/catalog";
import { daysLeft, formatDateIST, formatDuration, formatPrice } from "@/lib/courses/format";
import { reconcileLearnerOrders } from "@/lib/courses/orders";
import { Badge } from "@/app/courses/_components/ui";
import { CourseCover } from "../_components/CourseCover";
import { CheckPayment } from "./CheckPayment";

export const metadata: Metadata = { title: "My courses", robots: { index: false } };

export default async function MyCoursesPage() {
  const learner = await getLearner();
  if (!learner) redirect("/courses/login?next=/courses/my");

  // T2: Hobby cron runs once a day, so also reconcile open orders here.
  await reconcileLearnerOrders(learner.id).catch(() => 0);
  const courses = await myCourses(learner.id);
  const catalog = courses.length === 0 ? await listCatalog(learner.id) : [];

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="section-label mb-3 block">Welcome{learner.name ? `, ${learner.name.split(" ")[0]}` : ""}</span>
          <h1 className="text-3xl text-ink sm:text-4xl">My courses</h1>
          <p className="mt-2 text-sm text-ink/65">Signed in as {learner.email}</p>
        </div>
        <CheckPayment />
      </div>

      {courses.length === 0 ? (
        <div className="space-y-8">
          <section className="relative overflow-hidden rounded-[24px] border border-[#BB8B57]/20 bg-gradient-to-br from-[#BB8B57]/[0.09] via-paper to-[#83090E]/[0.12] p-6 sm:p-10">
            <div className="pointer-events-none absolute -right-20 -top-20 size-64 rounded-full bg-[#BB8B57]/10 blur-3xl" />
            <div className="relative grid gap-8 lg:grid-cols-[1.2fr_1fr] lg:items-center">
              <div>
                <span className="flex size-12 items-center justify-center rounded-[14px] bg-[#BB8B57]/15 text-[#8a6238]">
                  <BookOpen className="size-6" />
                </span>
                <h2 className="mt-5 text-2xl text-ink sm:text-3xl">Your learning shelf is empty</h2>
                <p className="mt-2 max-w-md text-sm leading-relaxed text-ink/65">
                  Every course has free preview lessons. Watch a few, then unlock the full course. It will show up here with your progress.
                </p>
                <Link
                  href="/courses"
                  className="mt-6 inline-flex h-11 items-center gap-2 rounded-full bg-[#BB8B57] px-5 text-sm font-semibold text-black transition hover:bg-[#d9b48a]"
                >
                  Browse courses <ArrowRight className="size-4" />
                </Link>
              </div>
              <ol className="grid gap-3">
                {[
                  { icon: PlayCircle, t: "Watch free previews", d: "No payment needed to start." },
                  { icon: CreditCard, t: "Pick an access plan", d: "Pay securely, unlocks instantly." },
                  { icon: BookOpen, t: "Learn at your pace", d: "Progress is saved on any device." },
                ].map((s, i) => (
                  <li key={s.t} className="flex items-center gap-4 rounded-[16px] border border-line bg-paper p-3.5">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-full border border-[#BB8B57]/40 text-sm font-semibold text-[#8a6238]">
                      {i + 1}
                    </span>
                    <span>
                      <span className="block text-sm font-semibold text-ink">{s.t}</span>
                      <span className="block text-xs text-ink/60">{s.d}</span>
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          </section>

          {catalog.length > 0 && (
            <section>
              <h3 className="mb-4 text-xl text-ink">Start with a free preview</h3>
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3">
                {catalog.slice(0, 3).map((c) => (
                  <Link
                    key={c.id}
                    href={`/courses/${c.slug}`}
                    className="group overflow-hidden rounded-[20px] border border-line bg-paper transition hover:-translate-y-1 hover:border-[#BB8B57]/45"
                  >
                    <CourseCover title={c.title} src={c.coverImageUrl} />
                    <div className="p-4">
                      <div className="font-[family-name:var(--font-playfair)] text-lg font-bold text-ink group-hover:text-[#8a6238]">{c.title}</div>
                      <div className="mt-3 flex items-center justify-between text-xs text-ink/62">
                        <span className="inline-flex items-center gap-1.5">
                          <Clock className="size-3.5" /> {c.lessonCount} lessons · {formatDuration(c.totalSec)}
                        </span>
                        {c.fromPaise !== null && <span className="font-semibold text-ink">{formatPrice(c.fromPaise, c.currency)}</span>}
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {courses.map((c) => {
            const pct = c.total ? Math.round((c.completed / c.total) * 100) : 0;
            const active = c.state.kind === "active";
            const left = active && c.state.kind === "active" ? daysLeft(c.state.expiresAt) : null;
            return (
              <div key={c.courseId} className="overflow-hidden rounded-[20px] border border-line bg-paper">
                <Link href={`/courses/${c.slug}`}>
                  <CourseCover title={c.title} src={c.coverImageUrl} />
                </Link>
                <div className="space-y-4 p-5">
                  <div>
                    <div className="mb-2 flex flex-wrap gap-1.5">
                      {c.state.kind === "active" && (
                        <Badge tone={left !== null && left <= 3 ? "amber" : "green"}>
                          {c.state.expiresAt ? `${left} day${left === 1 ? "" : "s"} left` : "Lifetime"}
                        </Badge>
                      )}
                      {c.state.kind === "expired" && <Badge tone="amber">Expired</Badge>}
                      {c.state.kind === "revoked" && <Badge tone="red">Access removed</Badge>}
                    </div>
                    <Link href={`/courses/${c.slug}`} className="font-[family-name:var(--font-playfair)] text-xl font-bold text-ink hover:text-[#8a6238]">
                      {c.title}
                    </Link>
                    <div className="mt-1 text-xs text-ink/60">
                      {c.state.kind === "active" && (c.state.expiresAt ? `Access until ${formatDateIST(c.state.expiresAt)}` : "Lifetime access")}
                      {c.state.kind === "expired" && `Access ended ${formatDateIST(c.state.expiresAt)}`}
                    </div>
                  </div>
                  <div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-ink/[0.07]">
                      <div className="h-full rounded-full bg-[#BB8B57]" style={{ width: `${pct}%` }} />
                    </div>
                    <div className="mt-1.5 text-[11px] text-ink/60">
                      {c.completed}/{c.total} lessons · {pct}%
                    </div>
                  </div>
                  {active ? (
                    <Link href={`/courses/${c.slug}`} className="inline-flex h-10 w-full items-center justify-center rounded-[14px] bg-[#83090E] text-sm font-medium text-white hover:opacity-90">
                      {c.completed ? "Continue learning" : "Start learning"}
                    </Link>
                  ) : c.state.kind === "expired" && c.courseStatus === "PUBLISHED" ? (
                    <Link href={`/courses/${c.slug}`} className="inline-flex h-10 w-full items-center justify-center rounded-[14px] border border-[#BB8B57]/70 text-sm text-ink hover:bg-[#BB8B57]/10">
                      Renew access
                    </Link>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
