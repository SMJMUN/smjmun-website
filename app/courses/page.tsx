import { ArrowRight, Clock, PlayCircle, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { getLearner } from "@/lib/courses/auth";
import { listCatalog } from "@/lib/courses/catalog";
import { daysLeft, formatDuration, formatPrice } from "@/lib/courses/format";
import { Badge, Empty } from "./_components/ui";
import { CourseCover } from "./_components/CourseCover";

export default async function CoursesCatalog() {
  const learner = await getLearner();
  const courses = await listCatalog(learner?.id ?? null);
  const continuing = courses.find((c) => c.enrollment.kind === "active");
  const spotlight = continuing ?? courses[0];
  const totalLessons = courses.reduce((s, c) => s + c.lessonCount, 0);
  return (
    <div className="space-y-14">
      <section className="grid items-end gap-8 pt-6 lg:grid-cols-[1.35fr_1fr]">
        <div>
          <span className="mb-5 inline-flex items-center gap-2 rounded-full border border-[#BB8B57]/25 bg-[#BB8B57]/[0.07] px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.26em] text-[#8a6238]">
            <span className="size-1.5 rounded-full bg-[#BB8B57] shadow-[0_0_10px_#BB8B57]" /> SMJMUN · Courses
          </span>
          <h1 className="text-[42px] leading-[1.02] text-ink sm:text-6xl lg:text-7xl">
            Master the art of
            <br />
            <span className="bg-gradient-to-r from-[#a57541] via-[#a57541] to-[#83090E] bg-clip-text italic text-transparent">Model UN.</span>
          </h1>
          <p className="mt-6 max-w-xl text-[15.5px] leading-relaxed text-ink/70">
            Video courses on research, speeches, caucusing and drafting, taught by SMJMUN chairs. Watch the free preview lessons, then pick
            the access plan that suits you.
          </p>
        </div>
        {spotlight && (
          <div className="space-y-3">
            <Link
              href={`/courses/${spotlight.slug}`}
              className="group relative block overflow-hidden rounded-[22px] border border-line bg-paper transition hover:border-[#BB8B57]/45"
            >
              <div className="relative">
                <CourseCover title={spotlight.title} src={spotlight.coverImageUrl} />
                <div className="absolute inset-0 bg-gradient-to-t from-paper via-paper/40 to-transparent" />
                <span className="absolute left-3 top-3">
                  <Badge tone={continuing ? "green" : "gold"} className="bg-paper/90 shadow-sm backdrop-blur">
                    {continuing ? "Continue learning" : "Featured course"}
                  </Badge>
                </span>
              </div>
              <div className="-mt-10 relative p-5 pt-0">
                <h3 className="font-[family-name:var(--font-playfair)] text-xl font-bold text-ink group-hover:text-[#8a6238]">{spotlight.title}</h3>
                <p className="mt-1 text-xs text-ink/62">
                  {spotlight.lessonCount} lesson{spotlight.lessonCount === 1 ? "" : "s"} · {formatDuration(spotlight.totalSec)}
                </p>
                <span className="mt-4 inline-flex items-center gap-2 rounded-full bg-[#BB8B57] px-4 py-2 text-sm font-semibold text-black transition group-hover:bg-[#d9b48a]">
                  <PlayCircle className="size-4" />
                  {continuing ? "Resume" : "Watch free preview"}
                  <ArrowRight className="size-4 transition group-hover:translate-x-0.5" />
                </span>
              </div>
            </Link>
            <dl className="grid grid-cols-2 divide-x divide-line rounded-[18px] border border-line bg-ink/[0.017] py-3 text-center">
              {[
                [courses.length, courses.length === 1 ? "Course" : "Courses"],
                [totalLessons, "Lessons"],
              ].map(([v, l]) => (
                <div key={l as string} className="flex flex-col-reverse">
                  <dt className="text-[11px] uppercase tracking-[0.18em] text-ink/55">{l}</dt>
                  <dd className="mt-0.5 font-[family-name:var(--font-playfair)] text-2xl text-ink">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
      </section>

      <section>
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <h2 className="text-2xl text-ink sm:text-3xl">All courses</h2>
          <span className="inline-flex items-center gap-1.5 text-xs text-ink/60">
            <ShieldCheck className="size-3.5 text-[#a57541]" /> Streams on any device · one device at a time
          </span>
        </div>
        {courses.length === 0 ? (
          <Empty title="Courses are coming soon">Check back shortly: our first MUN courses are being recorded.</Empty>
        ) : (
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {courses.map((c) => {
              const left = c.enrollment.kind === "active" ? daysLeft(c.enrollment.expiresAt) : null;
              return (
                <Link
                  key={c.id}
                  href={`/courses/${c.slug}`}
                  className="group relative block overflow-hidden rounded-[24px] border border-line bg-paper transition duration-300 hover:-translate-y-1 hover:border-[#BB8B57]/45"
                >
                  <div className="relative overflow-hidden">
                    <CourseCover title={c.title} src={c.coverImageUrl} />
                    <div className="absolute inset-0 bg-gradient-to-t from-paper via-transparent to-transparent" />
                    <div className="absolute left-3 top-3 flex gap-1.5">
                      {c.enrollment.kind === "active" && (
                        <Badge tone="green" className="bg-paper/90 shadow-sm backdrop-blur">
                          Enrolled{c.enrollment.expiresAt ? ` · ${left} day${left === 1 ? "" : "s"} left` : " · lifetime"}
                        </Badge>
                      )}
                      {c.enrollment.kind === "expired" && (
                        <Badge tone="amber" className="bg-paper/90 shadow-sm backdrop-blur">
                          Expired
                        </Badge>
                      )}
                      {c.level && (
                        <Badge tone="gold" className="bg-paper/90 shadow-sm backdrop-blur">
                          {c.level}
                        </Badge>
                      )}
                    </div>
                    <span className="absolute bottom-3 right-3 flex size-11 translate-y-2 items-center justify-center rounded-full bg-ink/[0.105] text-ink opacity-0 backdrop-blur-md transition duration-300 group-hover:translate-y-0 group-hover:opacity-100">
                      <PlayCircle className="size-6" />
                    </span>
                  </div>
                  <div className="p-5 pt-3">
                    <h3 className="font-[family-name:var(--font-playfair)] text-[22px] font-bold leading-snug text-ink transition group-hover:text-[#8a6238]">{c.title}</h3>
                    {c.subtitle && <p className="mt-1.5 line-clamp-2 text-sm text-ink/65">{c.subtitle}</p>}
                    <div className="mt-5 flex items-center justify-between border-t border-line pt-3.5 text-xs text-ink/62">
                      <span className="inline-flex items-center gap-1.5">
                        <Clock className="size-3.5" />
                        {c.lessonCount} lesson{c.lessonCount === 1 ? "" : "s"} · {formatDuration(c.totalSec)}
                      </span>
                      {c.fromPaise !== null && (
                        <span className="text-[15px] font-semibold text-ink">
                          <span className="mr-1 text-[11px] font-normal text-ink/60">from</span>
                          {formatPrice(c.fromPaise, c.currency)}
                        </span>
                      )}
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
