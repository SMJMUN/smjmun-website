"use client";

import {
  Archive,
  ArrowLeft,
  Check,
  Copy,
  Eye,
  Film,
  MessageSquareQuote,
  Pencil,
  Receipt,
  Rocket,
  Tag,
  Trash2,
  Undo2,
  Users,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { toast, useAction, useConfirm } from "@/app/courses/_components/ui";
import { courseApi } from "../../_components/api";
import { CourseCover } from "../../_components/CourseCover";
import {
  Btn,
  BtnLink,
  COURSE_STATUS_PILL,
  MoreMenu,
  Pill,
} from "../_studio/ui";
import { CurriculumTab } from "./CurriculumTab";
import { DetailsTab } from "./DetailsTab";
import { FeedbackTab } from "./FeedbackTab";
import { LearnersTab } from "./LearnersTab";
import { OrdersTab } from "./OrdersTab";
import { PlansTab } from "./PlansTab";
import type { CourseDetail } from "./types";
import { useUploads } from "./useUploads";

type Tab =
  "curriculum" | "details" | "plans" | "learners" | "orders" | "feedback";
const TABS: { id: Tab; label: string; icon: LucideIcon }[] = [
  { id: "curriculum", label: "Lessons", icon: Film },
  { id: "details", label: "Basics", icon: Pencil },
  { id: "plans", label: "Pricing", icon: Tag },
  { id: "learners", label: "Learners", icon: Users },
  { id: "orders", label: "Orders", icon: Receipt },
  { id: "feedback", label: "Feedback", icon: MessageSquareQuote },
];

/** Each publishing rule: where it lives and which element to bring into view. */
const RULES = {
  basics: {
    tab: "details",
    target: "course-description",
    toast:
      "Add a course description (Basics → About this course), then publish.",
  },
  lessons: {
    tab: "curriculum",
    target: "new-lesson",
    toast:
      "Publish at least one lesson with a ready video, then publish the course.",
  },
  pricing: {
    tab: "plans",
    target: "add-plan",
    toast: "Add a price plan, then publish.",
  },
} as const satisfies Record<
  string,
  { tab: Tab; target: string; toast: string }
>;
type RuleKey = keyof typeof RULES;

export type SetupState = ReturnType<typeof setupOf>;
export function setupOf(d: CourseDetail) {
  const basics = !!d.course.description.trim();
  const lessons = d.lessons.some((l) => l.status === "PUBLISHED");
  const pricing = d.plans.some((p) => p.isActive);
  const missing = [
    !basics && "a description (Basics)",
    !lessons && "one published lesson (Lessons)",
    !pricing && "a price (Pricing)",
  ].filter(Boolean) as string[];
  const missingKeys = (["basics", "lessons", "pricing"] as const).filter(
    (k) => !{ basics, lessons, pricing }[k],
  );
  return {
    basics,
    lessons,
    pricing,
    published: d.course.status === "PUBLISHED",
    ready: missing.length === 0,
    missing,
    missingKeys,
  };
}

export function CourseEditor({
  initial,
  isNew = false,
}: {
  initial: CourseDetail;
  isNew?: boolean;
}) {
  const router = useRouter();
  const [data, setData] = useState(initial);
  // A brand-new course starts on Basics (step 1); otherwise on Lessons.
  const [tab, setTab] = useState<Tab>(isNew ? "details" : "curriculum");
  const { busy, run } = useAction();
  const { confirm, confirmNode } = useConfirm();

  useEffect(() => {
    if (isNew) return;
    const h = window.location.hash.slice(1) as Tab;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time sync from the URL after hydration
    if (TABS.some((t) => t.id === h)) setTab(h);
  }, [isNew]);
  useEffect(() => {
    // Keep the tab in the address (and drop ?new=1 so a reload isn't "new" again).
    history.replaceState(
      history.state,
      "",
      `${window.location.pathname}#${tab}`,
    );
  }, [tab]);

  const reload = useCallback(async () => {
    try {
      setData(
        await courseApi<CourseDetail>(
          `/api/courses/admin/courses/${initial.course.id}`,
        ),
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not refresh.");
    }
  }, [initial.course.id]);

  const uploads = useUploads(reload);

  const encoding = data.lessons.some((l) =>
    [l.video, l.pendingVideo].some(
      (v) =>
        v &&
        ["AWAITING_UPLOAD", "UPLOADING", "PROCESSING", "PLAYABLE"].includes(
          v.status,
        ),
    ),
  );
  useEffect(() => {
    if (!encoding) return;
    const id = setInterval(reload, 10_000);
    return () => clearInterval(id);
  }, [encoding, reload]);

  const c = data.course;
  const setup = setupOf(data);
  const pill = COURSE_STATUS_PILL[c.status];
  const publicUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/courses/${c.slug}`
      : `/courses/${c.slug}`;

  /** Open the tab that owns a rule and bring its field into view, highlighted. */
  function goToRule(key: RuleKey, withToast = true) {
    const rule = RULES[key];
    setTab(rule.tab);
    if (withToast) toast.error(rule.toast);
    // Wait for the tab to render before scrolling.
    setTimeout(() => {
      const el = document.getElementById(rule.target);
      if (!el) return;
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.focus({ preventScroll: true });
      el.classList.add(
        "ring-2",
        "ring-[#BB8B57]",
        "ring-offset-2",
        "ring-offset-cream",
      );
      setTimeout(
        () =>
          el.classList.remove(
            "ring-2",
            "ring-[#BB8B57]",
            "ring-offset-2",
            "ring-offset-cream",
          ),
        2600,
      );
    }, 120);
  }

  async function setStatus(status: "DRAFT" | "PUBLISHED" | "ARCHIVED") {
    const text =
      status === "PUBLISHED"
        ? "Publish this course? It appears in the catalog and students can buy it. The course link is locked after the first publish so shared links keep working."
        : status === "ARCHIVED"
          ? "Archive this course? It disappears from the catalog and can't be bought, but students who already have access keep watching until it ends."
          : "Move back to draft? It disappears from the catalog and enrolled students can't watch while it's a draft.";
    if (!(await confirm(text, status !== "PUBLISHED"))) return;
    await run(
      "status",
      async () => {
        await courseApi(
          `/api/courses/admin/courses/${c.id}`,
          { status },
          "PATCH",
        );
        await reload();
      },
      status === "PUBLISHED"
        ? "🎉 Your course is live."
        : status === "ARCHIVED"
          ? "Course archived."
          : "Course moved to draft.",
    );
  }

  async function remove() {
    if (
      !(await confirm(
        "Delete this course permanently? This only works when it has no learners, orders or videos.",
        true,
      ))
    )
      return;
    const r = await run(
      "delete",
      () =>
        courseApi(`/api/courses/admin/courses/${c.id}`, undefined, "DELETE"),
      "Course deleted.",
    );
    if (r) router.push("/courses/admin");
  }

  return (
    <div className="space-y-6">
      <Link
        href="/courses/admin"
        className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-line bg-ink/[0.042] px-3 text-[13px] text-ink/80 transition hover:border-line-2 hover:bg-ink/[0.07] hover:text-ink"
      >
        <ArrowLeft className="size-4" /> Course Studio
      </Link>

      {/* Header */}
      <header className="flex flex-wrap items-center gap-5">
        <div className="w-36 shrink-0 overflow-hidden rounded-[14px] border border-line sm:w-44">
          <CourseCover
            title={c.title}
            src={
              c.coverImageUrl ??
              data.lessons.find((l) => l.video?.thumbnailUrl)?.video
                ?.thumbnailUrl ??
              null
            }
          />
        </div>
        <div className="min-w-0 flex-1">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <Pill tone={pill.tone} dot>
              {pill.label}
            </Pill>
            <button
              onClick={() =>
                navigator.clipboard
                  ?.writeText(publicUrl)
                  .then(() => toast.ok("Course link copied."))
              }
              className="inline-flex items-center gap-1.5 rounded-full border border-line px-2.5 py-0.5 text-[11.5px] text-ink/62 transition hover:text-ink"
              title="Copy the course link"
            >
              /courses/{c.slug} <Copy className="size-3" />
            </button>
          </div>
          <h1 className="truncate text-3xl text-ink sm:text-4xl">
            {c.title}
          </h1>
          {c.subtitle && (
            <p className="mt-1 truncate text-sm text-ink/62">{c.subtitle}</p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {c.status !== "DRAFT" && (
            <BtnLink
              href={`/courses/${c.slug}`}
              target="_blank"
              rel="noreferrer"
              icon={Eye}
            >
              View as student
            </BtnLink>
          )}
          {c.status !== "PUBLISHED" && (
            <Btn
              icon={Rocket}
              variant="primary"
              busy={busy === "status"}
              onClick={() =>
                setup.ready
                  ? setStatus("PUBLISHED")
                  : goToRule(setup.missingKeys[0])
              }
            >
              {c.status === "ARCHIVED" ? "Republish" : "Publish course"}
            </Btn>
          )}
          <MoreMenu
            size="md"
            label="More"
            items={[
              ...(c.status === "PUBLISHED"
                ? [
                    {
                      label: "Archive course",
                      icon: Archive,
                      hint: "Stop selling. Current students keep access.",
                      onClick: () => setStatus("ARCHIVED"),
                    },
                  ]
                : []),
              ...(c.status !== "DRAFT"
                ? [
                    {
                      label: "Move back to draft",
                      icon: Undo2,
                      hint: "Hide it from everyone while you edit.",
                      onClick: () => setStatus("DRAFT"),
                    },
                  ]
                : []),
              {
                label: "Copy course link",
                icon: Copy,
                onClick: () =>
                  navigator.clipboard
                    ?.writeText(publicUrl)
                    .then(() => toast.ok("Course link copied.")),
              },
              { divider: true as const },
              {
                label: "Delete course",
                icon: Trash2,
                danger: true,
                hint: "Only possible with no learners, orders or videos.",
                onClick: remove,
              },
            ]}
          />
        </div>
      </header>

      {/* Journey */}
      {c.status !== "PUBLISHED" && (
        <Journey
          setup={setup}
          isNew={isNew}
          goto={setTab}
          jump={(k) => goToRule(k, false)}
        />
      )}

      {/* Tabs */}
      <nav
        className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0"
        role="tablist"
      >
        <div className="flex min-w-max gap-1 border-b border-line">
          {TABS.map((t) => {
            const warn =
              (t.id === "plans" && !setup.pricing) ||
              (t.id === "details" && !setup.basics) ||
              (t.id === "curriculum" && !setup.lessons);
            return (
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
                {t.id === "curriculum" && (
                  <span className="rounded-full bg-ink/[0.07] px-1.5 text-[10.5px] text-ink/76">
                    {data.lessons.length}
                  </span>
                )}
                {warn && c.status !== "PUBLISHED" && (
                  <span
                    className="size-1.5 rounded-full bg-[#BB8B57]"
                    title="Needed before publishing"
                  />
                )}
              </button>
            );
          })}
        </div>
      </nav>

      {tab === "details" && (
        <DetailsTab
          data={data}
          reload={reload}
          welcome={isNew}
          onNext={() => setTab("curriculum")}
        />
      )}
      {tab === "curriculum" && (
        <CurriculumTab
          data={data}
          reload={reload}
          uploads={uploads}
          onNext={() => setTab("plans")}
        />
      )}
      {tab === "plans" && <PlansTab data={data} reload={reload} />}
      {tab === "learners" && <LearnersTab courseId={c.id} />}
      {tab === "orders" && <OrdersTab courseId={c.id} />}
      {tab === "feedback" && <FeedbackTab courseId={c.id} />}
      {confirmNode}
    </div>
  );
}

function Journey({
  setup,
  isNew,
  goto,
  jump,
}: {
  setup: SetupState;
  isNew: boolean;
  goto: (t: Tab) => void;
  jump: (k: RuleKey) => void;
}) {
  const steps: {
    key: keyof SetupState;
    tab: Tab;
    title: string;
    todo: string;
    icon: LucideIcon;
  }[] = [
    {
      key: "basics",
      tab: "details",
      title: "Basics",
      todo: "Description & cover",
      icon: Pencil,
    },
    {
      key: "lessons",
      tab: "curriculum",
      title: "Lessons",
      todo: "Upload & publish a lesson",
      icon: Film,
    },
    {
      key: "pricing",
      tab: "plans",
      title: "Pricing",
      todo: "Add a price",
      icon: Tag,
    },
    {
      key: "published",
      tab: "details",
      title: "Publish",
      todo: setup.ready ? "Ready: press Publish" : "Finish the steps above",
      icon: Rocket,
    },
  ];
  const current = steps.findIndex((s) => !setup[s.key]);
  return (
    <div className="rounded-[22px] border border-line bg-[linear-gradient(110deg,#f6e9dc_0%,#fffdf9_45%,#fffdf9_100%)] p-4 sm:p-5">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-[0.26em] text-[#a57541]">
            {isNew ? "Great start" : "Course setup"}
          </div>
          <div className="mt-1 text-sm text-ink/70">
            {setup.ready
              ? "Everything's in place. Publish when you're ready."
              : "Complete these steps to publish. You can do them in any order."}
          </div>
        </div>
        <div className="text-[12px] text-ink/60">
          {steps.filter((s) => setup[s.key]).length} of 4 done
        </div>
      </div>
      <ol className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {steps.map((s, i) => {
          const done = !!setup[s.key];
          const isCurrent = i === current;
          return (
            <li key={s.key}>
              <button
                onClick={() =>
                  !setup[s.key] && s.key in RULES
                    ? jump(s.key as RuleKey)
                    : s.key === "published" && !setup.ready
                      ? jump(setup.missingKeys[0])
                      : goto(s.tab)
                }
                className={cn(
                  "flex w-full items-center gap-3 rounded-[16px] border p-3 text-left transition",
                  done
                    ? "border-emerald-400/20 bg-emerald-400/[0.05]"
                    : isCurrent
                      ? "border-[#BB8B57]/60 bg-[#BB8B57]/[0.08] shadow-[0_0_0_4px_rgba(187,139,87,0.07)]"
                      : "border-line bg-ink/[0.015] hover:border-line-2",
                )}
              >
                <span
                  className={cn(
                    "flex size-9 shrink-0 items-center justify-center rounded-full",
                    done
                      ? "bg-emerald-400/15 text-emerald-700"
                      : isCurrent
                        ? "bg-[#BB8B57] text-[#0A0A0A]"
                        : "bg-ink/[0.042] text-ink/60",
                  )}
                >
                  {done ? (
                    <Check className="size-4" strokeWidth={3} />
                  ) : (
                    <s.icon className="size-4" />
                  )}
                </span>
                <span className="min-w-0">
                  <span className="block text-[11px] text-ink/55">
                    Step {i + 1}
                  </span>
                  <span
                    className={cn(
                      "block text-sm font-semibold",
                      done ? "text-emerald-700" : "text-ink",
                    )}
                  >
                    {s.title}
                  </span>
                  <span className="block truncate text-[11.5px] text-ink/60">
                    {done ? "Done" : s.todo}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
