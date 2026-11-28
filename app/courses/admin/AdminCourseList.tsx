"use client";

import {
  ArrowRight,
  BookOpen,
  Check,
  Clock,
  Copy,
  Crown,
  IndianRupee,
  LayoutDashboard,
  LayoutGrid,
  MessageSquareQuote,
  Plus,
  Search,
  ShoppingBag,
  Star,
  TrendingUp,
  Users,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import {
  formatDateIST,
  formatDateTimeIST,
  formatDuration,
  formatPrice,
} from "@/lib/courses/format";
import type { adminCourseList } from "@/lib/courses/admin-data";
import { Field, Input, Modal, Spinner, toast } from "@/app/courses/_components/ui";
import { courseApi } from "../_components/api";
import { CourseCover } from "../_components/CourseCover";
import { FeedbackTab } from "./[courseId]/FeedbackTab";
import { Btn, COURSE_STATUS_PILL, NUM, Pill, StatTile } from "./_studio/ui";

type Row = Awaited<ReturnType<typeof adminCourseList>>[number];
type Filter = "all" | "PUBLISHED" | "DRAFT" | "ARCHIVED";

/** @deprecated kept for imports elsewhere; use COURSE_STATUS_PILL. */
export const STATUS_TONE = {
  DRAFT: "muted",
  PUBLISHED: "green",
  ARCHIVED: "amber",
} as const;

const LEVELS = ["Beginner", "Intermediate", "Advanced", "All levels"];
const STEPS = [
  { key: "basics", label: "Basics" },
  { key: "lessons", label: "Lessons" },
  { key: "pricing", label: "Pricing" },
  { key: "published", label: "Publish" },
] as const;

type Tab = "overview" | "courses" | "sales" | "feedback";
const TABS: { id: Tab; label: string; icon: LucideIcon }[] = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "courses", label: "Courses", icon: LayoutGrid },
  { id: "sales", label: "Sales", icon: TrendingUp },
  { id: "feedback", label: "Feedback", icon: MessageSquareQuote },
];

export function AdminCourseList({ initial }: { initial: Row[] }) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("overview");
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const h = window.location.hash.slice(1) as Tab;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time sync from the URL after hydration
    if (TABS.some((t) => t.id === h)) setTab(h);
  }, []);
  useEffect(() => {
    // Keep the open tab in the address so reload / back returns to it.
    history.replaceState(
      history.state,
      "",
      `${window.location.pathname}${tab === "overview" ? "" : `#${tab}`}`,
    );
  }, [tab]);

  const counts = {
    all: initial.length,
    PUBLISHED: initial.filter((c) => c.status === "PUBLISHED").length,
    DRAFT: initial.filter((c) => c.status === "DRAFT").length,
    ARCHIVED: initial.filter((c) => c.status === "ARCHIVED").length,
  };
  const shown = useMemo(
    () =>
      initial.filter(
        (c) =>
          (filter === "all" || c.status === filter) &&
          (!q.trim() ||
            `${c.title} ${c.slug}`
              .toLowerCase()
              .includes(q.trim().toLowerCase())),
      ),
    [initial, filter, q],
  );

  const revenue = initial.reduce((s, c) => s + c.revenueThisMonthPaise, 0);
  const learners = initial.reduce((s, c) => s + c.activeLearners, 0);
  const lessons = initial.reduce((s, c) => s + c.publishedLessons, 0);
  const soldAll = initial.reduce((s, c) => s + c.sold, 0);
  const revenueAll = initial.reduce((s, c) => s + c.revenueAllTimePaise, 0);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-3xl text-ink">Course Studio</h1>
        <Btn icon={Plus} variant="primary" onClick={() => setOpen(true)}>
          New course
        </Btn>
      </div>

      {/* Tabs */}
      <nav
        className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0"
        role="tablist"
      >
        <div className="flex min-w-max gap-1 border-b border-line">
          {TABS.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={cn(
                "relative -mb-px inline-flex items-center gap-2 border-b-2 px-4 py-3 text-sm transition",
                tab === t.id
                  ? "border-[#BB8B57] text-ink"
                  : "border-transparent text-ink/65 hover:text-ink",
              )}
            >
              <t.icon
                className={cn("size-4", tab === t.id ? "text-[#a57541]" : "")}
              />
              {t.label}
              {t.id === "courses" && (
                <span className="rounded-full bg-ink/[0.07] px-1.5 text-[10.5px] text-ink/76">
                  {initial.length}
                </span>
              )}
            </button>
          ))}
        </div>
      </nav>

      {tab === "overview" && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi
              icon={LayoutGrid}
              label="Live courses"
              value={String(counts.PUBLISHED)}
              sub={`${counts.DRAFT} in draft`}
            />
            <Kpi
              icon={Users}
              label="Active learners"
              value={String(learners)}
              sub="with access today"
            />
            <Kpi
              icon={IndianRupee}
              label="This month"
              value={formatPrice(revenue)}
              sub="paid orders (IST)"
              gold
            />
            <Kpi
              icon={ShoppingBag}
              label="Sold, all time"
              value={String(soldAll)}
              sub={`${formatPrice(revenueAll)} revenue`}
            />
          </div>
          {initial.length === 0 ? (
            <EmptyStudio onCreate={() => setOpen(true)} />
          ) : (
            <CourseRows rows={initial} onSeeAll={() => setTab("courses")} />
          )}
        </div>
      )}

      {tab === "sales" &&
        (initial.length > 0 ? (
          <SalesTable rows={initial} lessons={lessons} />
        ) : (
          <p className="rounded-[20px] border border-dashed border-line py-10 text-center text-sm text-ink/60">
            No sales yet.
          </p>
        ))}

      {tab === "feedback" && <FeedbackTab />}

      {tab === "courses" && (
        <div className="space-y-5">
          {/* Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              className="flex flex-wrap gap-1 rounded-[14px] border border-line bg-ink/[0.015] p-1"
              role="tablist"
            >
              {(
                [
                  ["all", "All"],
                  ["PUBLISHED", "Live"],
                  ["DRAFT", "Drafts"],
                  ["ARCHIVED", "Archived"],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  role="tab"
                  aria-selected={filter === k}
                  onClick={() => setFilter(k)}
                  className={cn(
                    "inline-flex items-center gap-2 rounded-[10px] px-3.5 py-1.5 text-[13px] font-medium transition",
                    filter === k
                      ? "bg-[#BB8B57] text-[#0A0A0A]"
                      : "text-ink/70 hover:text-ink",
                  )}
                >
                  {label}
                  <span
                    className={cn(
                      "rounded-full px-1.5 text-[10.5px]",
                      filter === k ? "bg-black/15" : "bg-ink/[0.07]",
                    )}
                  >
                    {counts[k]}
                  </span>
                </button>
              ))}
            </div>
            <label className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink/50" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search courses"
                className="h-10 w-full rounded-[12px] border border-line bg-paper pl-9 pr-3 text-sm text-ink placeholder:text-ink/45 outline-none transition focus:border-[#BB8B57]/70"
              />
            </label>
          </div>

          {/* Cards */}
          {initial.length === 0 ? (
            <EmptyStudio onCreate={() => setOpen(true)} />
          ) : shown.length === 0 ? (
            <p className="rounded-[20px] border border-dashed border-line py-10 text-center text-sm text-ink/60">
              No courses match.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
              {shown.map((c) => (
                <CourseCard key={c.id} c={c} />
              ))}
            </div>
          )}
        </div>
      )}

      <NewCourseModal
        open={open}
        onClose={() => setOpen(false)}
        onCreated={(id) => router.push(`/courses/admin/${id}?new=1`)}
      />
    </div>
  );
}

/** Overview list: up to 5 courses, live first, then by learners. */
function CourseRows({ rows, onSeeAll }: { rows: Row[]; onSeeAll: () => void }) {
  const order = { PUBLISHED: 0, DRAFT: 1, ARCHIVED: 2 } as const;
  const sorted = [...rows]
    .sort(
      (a, b) =>
        order[a.status] - order[b.status] ||
        b.activeLearners - a.activeLearners,
    )
    .slice(0, 5);
  return (
    <section className="overflow-hidden rounded-[20px] border border-line bg-paper">
      <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
        <h2 className="text-lg text-ink">Your courses</h2>
        <button
          onClick={onSeeAll}
          className="inline-flex items-center gap-1.5 text-[13px] text-ink/65 transition hover:text-ink"
        >
          See all {rows.length} <ArrowRight className="size-3.5" />
        </button>
      </div>
      <ul>
        {sorted.map((c) => {
          const pill = COURSE_STATUS_PILL[c.status];
          return (
            <li
              key={c.id}
              className="border-t border-line first:border-t-0"
            >
              <Link
                href={`/courses/admin/${c.id}`}
                className="group flex items-center gap-4 px-5 py-3 transition hover:bg-ink/[0.017]"
              >
                <span className="w-16 shrink-0 overflow-hidden rounded-[8px] border border-line">
                  <CourseCover title={c.title} src={c.cover} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-ink group-hover:text-[#8a6238]">
                    {c.title}
                  </span>
                  <Pill tone={pill.tone} dot className="mt-1">
                    {pill.label}
                  </Pill>
                </span>
                <span className="hidden gap-8 text-right text-[12px] sm:flex">
                  <span>
                    <span className={cn("block text-ink", NUM)}>
                      {c.activeLearners}
                    </span>
                    <span className="text-ink/55">learners</span>
                  </span>
                  <span>
                    <span className={cn("block text-ink", NUM)}>
                      {formatPrice(c.revenueThisMonthPaise)}
                    </span>
                    <span className="text-ink/55">this month</span>
                  </span>
                  <span className="w-12">
                    <span className={cn("block text-ink", NUM)}>
                      {c.rating !== null ? c.rating.toFixed(1) : "—"}
                    </span>
                    <span className="text-ink/55">rating</span>
                  </span>
                </span>
                <ArrowRight className="size-4 shrink-0 text-ink/45 transition group-hover:translate-x-0.5 group-hover:text-ink" />
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** One row per course, best sellers first. */
function SalesTable({ rows, lessons }: { rows: Row[]; lessons: number }) {
  const sorted = [...rows].sort(
    (a, b) =>
      b.sold - a.sold ||
      b.revenueAllTimePaise - a.revenueAllTimePaise ||
      a.title.localeCompare(b.title),
  );
  const top = sorted[0]?.sold ?? 0;
  const totalSold = rows.reduce((s, c) => s + c.sold, 0);
  const [buyersOf, setBuyersOf] = useState<Row | null>(null);
  return (
    <>
    <section className="overflow-hidden rounded-[24px] border border-line bg-paper">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line px-5 py-4">
        <div>
          <span className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.26em] text-[#a57541]">
            <TrendingUp className="size-3.5" /> All courses
          </span>
          <h2 className="mt-1 text-2xl text-ink">Sales by course</h2>
        </div>
        <span className="text-[12px] text-ink/60">
          {rows.length} course{rows.length === 1 ? "" : "s"} · {lessons} live
          lessons · ranked by units sold
        </span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[860px] text-left text-[13px]">
          <thead>
            <tr className="text-[10.5px] uppercase tracking-[0.14em] text-ink/55">
              <th className="px-5 py-3 font-semibold">#</th>
              <th className="py-3 font-semibold">Course</th>
              <th className="py-3 text-right font-semibold">Price from</th>
              <th className="py-3 pl-6 font-semibold">Sold</th>
              <th className="py-3 text-right font-semibold">Revenue</th>
              <th className="py-3 text-right font-semibold">This month</th>
              <th className="py-3 text-right font-semibold">Learners</th>
              <th className="py-3 text-right font-semibold">Rating</th>
              <th className="px-5 py-3 text-right font-semibold">Last sale</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((c, i) => {
              const pill = COURSE_STATUS_PILL[c.status];
              const share = totalSold
                ? Math.round((c.sold / totalSold) * 100)
                : 0;
              return (
                <tr
                  key={c.id}
                  onClick={() => setBuyersOf(c)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setBuyersOf(c);
                    }
                  }}
                  tabIndex={0}
                  title="See who bought this course"
                  className="cursor-pointer border-t border-line transition hover:bg-ink/[0.017] focus-visible:bg-ink/[0.028] focus-visible:outline-none"
                >
                  <td className={cn("px-5 py-3.5 text-ink/55", NUM)}>
                    {i + 1}
                  </td>
                  <td className="py-3.5 pr-4">
                    <div className="group flex items-center gap-3">
                      <span className="w-16 shrink-0 overflow-hidden rounded-[8px] border border-line">
                        <CourseCover title={c.title} src={c.cover} />
                      </span>
                      <span className="min-w-0">
                        <span className="flex items-center gap-2">
                          <span className="truncate font-medium text-ink group-hover:text-[#8a6238]">
                            {c.title}
                          </span>
                          {i === 0 && c.sold > 0 && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-[#BB8B57] to-[#d9b48a] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#0A0A0A]">
                              <Crown className="size-3" /> Best seller
                            </span>
                          )}
                        </span>
                        <Pill tone={pill.tone} dot className="mt-1">
                          {pill.label}
                        </Pill>
                      </span>
                    </div>
                  </td>
                  <td className={cn("py-3.5 text-right text-ink/80", NUM)}>
                    {c.fromPaise !== null ? formatPrice(c.fromPaise) : "—"}
                  </td>
                  <td className="py-3.5 pl-6">
                    <div className="flex items-center gap-2.5">
                      <span className={cn("w-8 text-ink", NUM)}>
                        {c.sold}
                      </span>
                      <span className="h-1.5 w-24 overflow-hidden rounded-full bg-ink/[0.049]">
                        <span
                          className="block h-full rounded-full bg-gradient-to-r from-[#BB8B57] to-[#d9b48a]"
                          style={{
                            width: `${top ? (c.sold / top) * 100 : 0}%`,
                          }}
                        />
                      </span>
                      <span className="text-[11px] text-ink/50">
                        {share}%
                      </span>
                    </div>
                  </td>
                  <td className={cn("py-3.5 text-right text-ink", NUM)}>
                    {formatPrice(c.revenueAllTimePaise)}
                  </td>
                  <td className={cn("py-3.5 text-right text-ink/76", NUM)}>
                    {formatPrice(c.revenueThisMonthPaise)}
                  </td>
                  <td className="py-3.5 text-right">
                    <span className={cn("text-ink", NUM)}>
                      {c.activeLearners}
                    </span>
                    <span className="text-ink/50"> / {c.enrollments}</span>
                  </td>
                  <td className="py-3.5 text-right">
                    {c.rating !== null ? (
                      <span className="inline-flex items-center gap-1 text-ink">
                        <Star className="size-3.5 fill-[#BB8B57] text-[#a57541]" />
                        <span className={NUM}>{c.rating.toFixed(1)}</span>
                        <span className="text-ink/50">({c.ratingCount})</span>
                      </span>
                    ) : (
                      <span className="text-ink/45">—</span>
                    )}
                  </td>
                  <td className="px-5 py-3.5 text-right text-ink/62">
                    {c.lastSaleAt ? formatDateIST(c.lastSaleAt) : "—"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="border-t border-line px-5 py-2.5 text-[11px] text-ink/50">
        Learners = with access today / ever enrolled. Revenue counts paid
        orders; refunds are not subtracted. Tap a course to see its buyers.
      </p>
    </section>
    <BuyersModal course={buyersOf} onClose={() => setBuyersOf(null)} />
    </>
  );
}

type BuyerOrder = {
  id: string;
  email: string;
  name: string | null;
  planName: string;
  amountPaise: number;
  status: "CREATED" | "PENDING" | "PAID" | "FAILED" | "REFUNDED" | "ABANDONED";
  paidAt: string | null;
  createdAt: string;
};

/** Paid buyers of one course, newest first, with a copy-all-emails shortcut. */
function BuyersModal({
  course,
  onClose,
}: {
  course: Row | null;
  onClose: () => void;
}) {
  // Keyed by course so switching rows never flashes the previous buyers.
  const [loaded, setLoaded] = useState<{
    courseId: string;
    orders: BuyerOrder[];
  } | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const courseId = course?.id;
  const orders = loaded && loaded.courseId === courseId ? loaded.orders : null;

  useEffect(() => {
    if (!courseId) return;
    let live = true;
    courseApi<{ orders: BuyerOrder[] }>(
      `/api/courses/admin/orders?courseId=${encodeURIComponent(courseId)}`,
    )
      .then((r) => {
        if (live) setLoaded({ courseId, orders: r.orders });
      })
      .catch((e) => {
        if (!live) return;
        toast.error(e instanceof Error ? e.message : "Could not load buyers.");
        setLoaded({ courseId, orders: [] });
      });
    return () => {
      live = false;
    };
  }, [courseId]);

  const paid = (orders ?? []).filter((o) => o.status === "PAID");
  const refunded = (orders ?? []).filter((o) => o.status === "REFUNDED");

  const copy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied((k) => (k === key ? null : k)), 1500);
    } catch {
      toast.error("Could not copy to clipboard.");
    }
  };

  return (
    <Modal
      open={!!course}
      onClose={onClose}
      title={course ? `Buyers · ${course.title}` : "Buyers"}
      wide
    >
      {orders === null ? (
        <div className="flex items-center gap-2 py-6 text-sm text-ink/62">
          <Spinner /> Loading buyers…
        </div>
      ) : paid.length === 0 ? (
        <p className="py-6 text-sm text-ink/62">
          No one has bought this course yet.
        </p>
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <span className="text-[12px] text-ink/62">
              {paid.length} paid order{paid.length === 1 ? "" : "s"}
              {refunded.length > 0 &&
                ` · ${refunded.length} refunded (not shown)`}
            </span>
            <Btn
              size="sm"
              icon={copied === "all" ? Check : Copy}
              onClick={() =>
                copy(
                  Array.from(new Set(paid.map((o) => o.email))).join(", "),
                  "all",
                )
              }
            >
              {copied === "all" ? "Copied" : "Copy all emails"}
            </Btn>
          </div>
          <div className="overflow-x-auto rounded-[14px] border border-line">
            <table className="w-full min-w-[560px] text-left text-[13px]">
              <thead>
                <tr className="bg-ink/[0.015] text-[10.5px] uppercase tracking-[0.14em] text-ink/55">
                  <th className="px-4 py-2.5 font-semibold">#</th>
                  <th className="py-2.5 font-semibold">Email</th>
                  <th className="py-2.5 font-semibold">Plan</th>
                  <th className="py-2.5 text-right font-semibold">Paid</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Date</th>
                </tr>
              </thead>
              <tbody>
                {paid.map((o, i) => (
                  <tr key={o.id} className="border-t border-line">
                    <td className={cn("px-4 py-2.5 text-ink/55", NUM)}>
                      {i + 1}
                    </td>
                    <td className="py-2.5 pr-3">
                      <button
                        type="button"
                        onClick={() => copy(o.email, o.id)}
                        title="Copy email"
                        className="group inline-flex items-center gap-1.5 text-left text-ink hover:text-[#8a6238]"
                      >
                        <span className="break-all">{o.email}</span>
                        {copied === o.id ? (
                          <Check className="size-3 shrink-0 text-emerald-700" />
                        ) : (
                          <Copy className="size-3 shrink-0 opacity-0 transition group-hover:opacity-60" />
                        )}
                      </button>
                      {o.name && (
                        <span className="block text-[11px] text-ink/55">
                          {o.name}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 text-ink/76">{o.planName}</td>
                    <td className={cn("py-2.5 text-right text-ink", NUM)}>
                      {formatPrice(o.amountPaise)}
                    </td>
                    <td className="px-4 py-2.5 text-right text-ink/62">
                      {formatDateTimeIST(o.paidAt ?? o.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {course && (
        <div className="mt-4 flex justify-end">
          <Link
            href={`/courses/admin/${course.id}`}
            className="inline-flex items-center gap-1.5 text-[13px] text-[#a57541] hover:text-[#8a6238]"
          >
            Manage course &amp; all orders <ArrowRight className="size-3.5" />
          </Link>
        </div>
      )}
    </Modal>
  );
}

function Kpi({
  icon,
  label,
  value,
  sub,
  gold,
}: {
  icon: typeof Users;
  label: string;
  value: string;
  sub: string;
  gold?: boolean;
}) {
  return (
    <StatTile
      icon={icon}
      label={label}
      value={value}
      sub={sub}
      tone={gold ? "gold" : undefined}
    />
  );
}

function CourseCard({ c }: { c: Row }) {
  const pill = COURSE_STATUS_PILL[c.status];
  const done = STEPS.filter((s) => c.setup[s.key]).length;
  const next = STEPS.find((s) => !c.setup[s.key]);
  const isDraft = c.status === "DRAFT";
  return (
    <Link
      href={`/courses/admin/${c.id}`}
      className="group flex flex-col overflow-hidden rounded-[22px] border border-line bg-paper transition duration-300 hover:-translate-y-1 hover:border-[#BB8B57]/50 hover:shadow-[0_24px_50px_-28px_rgba(187,139,87,0.45)]"
    >
      <div className="relative">
        <CourseCover title={c.title} src={c.cover} />
        <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-paper to-transparent" />
        <Pill
          tone={pill.tone}
          dot
          className="absolute left-3 top-3 bg-paper/90 shadow-sm backdrop-blur"
        >
          {pill.label}
        </Pill>
      </div>
      <div className="flex flex-1 flex-col p-5 pt-3">
        <h3 className="font-[family-name:var(--font-playfair)] text-xl font-bold text-ink transition group-hover:text-[#8a6238]">
          {c.title}
        </h3>
        <p className="mt-1 line-clamp-1 text-[13px] text-ink/60">
          {c.subtitle || `/courses/${c.slug}`}
        </p>

        {isDraft ? (
          <div className="mt-auto pt-5">
            <div className="flex items-center justify-between text-[11.5px]">
              <span className="text-ink/65">Setup {done}/4</span>
              {next && (
                <span className="text-[#a57541]">Next: {next.label}</span>
              )}
            </div>
            <div className="mt-2 grid grid-cols-4 gap-1">
              {STEPS.map((s) => (
                <span
                  key={s.key}
                  className={cn(
                    "h-1.5 rounded-full",
                    c.setup[s.key] ? "bg-[#BB8B57]" : "bg-ink/[0.07]",
                  )}
                />
              ))}
            </div>
            <span className="mt-4 inline-flex items-center gap-1.5 text-[13px] font-medium text-ink/88">
              Continue setup{" "}
              <ArrowRight className="size-4 transition group-hover:translate-x-0.5" />
            </span>
          </div>
        ) : (
          <div className="mt-auto grid grid-cols-3 gap-2 border-t border-line pt-4 text-[12px]">
            <Metric
              icon={BookOpen}
              value={`${c.publishedLessons}`}
              label={formatDuration(c.totalSec)}
            />
            <Metric
              icon={Users}
              value={`${c.activeLearners}`}
              label="learners"
            />
            <Metric
              icon={IndianRupee}
              value={formatPrice(c.revenueThisMonthPaise)}
              label="this month"
            />
          </div>
        )}
      </div>
    </Link>
  );
}

function Metric({
  icon: Icon,
  value,
  label,
}: {
  icon: typeof Users;
  value: string;
  label: string;
}) {
  return (
    <div>
      <div className={cn("flex items-center gap-1.5 text-ink", NUM)}>
        <Icon className="size-3.5 text-[#a57541]" />
        {value}
      </div>
      <div className="mt-0.5 text-ink/55">{label}</div>
    </div>
  );
}

function EmptyStudio({ onCreate }: { onCreate: () => void }) {
  return (
    <div className="rounded-[24px] border border-dashed border-line-2 px-6 py-14 text-center">
      <span className="mx-auto mb-4 flex size-14 items-center justify-center rounded-full border border-[#BB8B57]/30 bg-[#BB8B57]/10 text-[#a57541]">
        <Clock className="size-6" />
      </span>
      <h2 className="text-2xl text-ink">
        Your first course is four steps away
      </h2>
      <p className="mx-auto mt-2 max-w-md text-sm text-ink/62">
        Name it, upload a few lessons, choose a price and publish. Takes about
        10 minutes plus upload time.
      </p>
      <Btn
        icon={Plus}
        variant="primary"
        size="lg"
        className="mt-6"
        onClick={onCreate}
      >
        Create a course
      </Btn>
    </div>
  );
}

function NewCourseModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const [title, setTitle] = useState("");
  const [subtitle, setSubtitle] = useState("");
  const [level, setLevel] = useState<string | null>("Beginner");
  const [busy, setBusy] = useState(false);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await courseApi<{ course: { id: string } }>(
        "/api/courses/admin/courses",
        { title, subtitle: subtitle || null, level },
      );
      onCreated(r.course.id);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Could not create the course.",
      );
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Start a new course">
      <form onSubmit={create} className="space-y-5">
        <p className="-mt-2 text-[13px] text-ink/62">
          You can change all of this later. Nothing is visible to students until
          you publish.
        </p>
        <Field label="Course title">
          <Input
            required
            minLength={3}
            maxLength={160}
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Research & Position Papers"
          />
        </Field>
        <Field
          label="One-line promise (optional)"
          hint="Shown under the title on the course card."
        >
          <Input
            maxLength={240}
            value={subtitle}
            onChange={(e) => setSubtitle(e.target.value)}
            placeholder="e.g. Write a position paper that chairs remember"
          />
        </Field>
        <div>
          <span className="mb-1.5 block text-xs font-medium text-ink/76">
            Level
          </span>
          <div className="flex flex-wrap gap-2">
            {LEVELS.map((l) => (
              <button
                key={l}
                type="button"
                onClick={() => setLevel(level === l ? null : l)}
                className={cn(
                  "rounded-full border px-3.5 py-1.5 text-[12.5px] transition",
                  level === l
                    ? "border-[#BB8B57] bg-[#BB8B57]/15 text-ink"
                    : "border-line-2 text-ink/70 hover:text-ink",
                )}
              >
                {l}
              </button>
            ))}
          </div>
        </div>
        <div className="flex justify-end gap-2 border-t border-line pt-4">
          <Btn variant="ghost" onClick={onClose}>
            Cancel
          </Btn>
          <Btn
            type="submit"
            variant="primary"
            icon={ArrowRight}
            busy={busy}
            disabled={title.trim().length < 3}
          >
            Create &amp; continue
          </Btn>
        </div>
      </form>
    </Modal>
  );
}
