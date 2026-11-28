"use client";

import { ArrowRight, BookOpen, Copy, ImagePlus, Link2, Lock, Pencil, Save, Undo2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import { formatDuration, formatPrice } from "@/lib/courses/format";
import { Field, Input, Textarea, toast, useAction } from "@/app/courses/_components/ui";
import { courseApi } from "../../_components/api";
import { CourseCover } from "../../_components/CourseCover";
import { Btn, Hint, ImageDrop, Panel, Pill, uploadRaw } from "../_studio/ui";
import type { CourseDetail } from "./types";

const LEVELS = ["Beginner", "Intermediate", "Advanced", "All levels"];

export function DetailsTab({
  data,
  reload,
  welcome,
  onNext,
}: {
  data: CourseDetail;
  reload: () => Promise<void>;
  welcome?: boolean;
  onNext: () => void;
}) {
  const c = data.course;
  const { busy, run } = useAction();
  const initial = useMemo(
    () => ({ title: c.title, slug: c.slug, subtitle: c.subtitle ?? "", level: c.level ?? "", description: c.description }),
    [c.title, c.slug, c.subtitle, c.level, c.description]
  );
  const [form, setForm] = useState(initial);
  const [coverBusy, setCoverBusy] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset the form when the saved course changes
    setForm(initial);
  }, [initial]);

  const dirty = (Object.keys(initial) as (keyof typeof initial)[]).some((k) => initial[k] !== form[k]);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function save() {
    await run(
      "save",
      async () => {
        await courseApi(
          `/api/courses/admin/courses/${c.id}`,
          {
            title: form.title,
            subtitle: form.subtitle || null,
            level: form.level || null,
            description: form.description,
            ...(c.slugLocked || form.slug === c.slug ? {} : { slug: form.slug }),
          },
          "PATCH"
        );
        await reload();
      },
      "Saved."
    );
  }

  async function uploadCover(f: File) {
    if (!["image/jpeg", "image/png", "image/webp"].includes(f.type)) return toast.error("Choose a JPG, PNG or WebP image.");
    if (f.size > 3 * 1024 * 1024) return toast.error("That image is larger than 3 MB. Export a smaller JPG (1600×900 is ideal).");
    setCoverBusy(true);
    try {
      await uploadRaw(`/api/courses/admin/courses/${c.id}/cover`, f);
      await reload();
      toast.ok("Cover updated.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Upload failed.");
    } finally {
      setCoverBusy(false);
    }
  }

  async function removeCover() {
    setCoverBusy(true);
    try {
      await courseApi(`/api/courses/admin/courses/${c.id}/cover`, undefined, "DELETE");
      await reload();
      toast.ok("Cover removed. The first lesson's thumbnail is used instead.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not remove the cover.");
    } finally {
      setCoverBusy(false);
    }
  }

  const fallbackThumb = data.lessons.find((l) => l.video?.thumbnailUrl)?.video?.thumbnailUrl ?? null;
  const published = data.lessons.filter((l) => l.status === "PUBLISHED");
  const fromPaise = data.plans.filter((p) => p.isActive).map((p) => p.pricePaise).sort((a, b) => a - b)[0] ?? null;
  const descLen = form.description.trim().length;

  return (
    <div className="grid gap-6 pb-24 lg:grid-cols-[1fr_360px]">
      <div className="min-w-0 space-y-6">
        {welcome && !c.description.trim() && (
          <div className="rounded-[18px] border border-[#BB8B57]/30 bg-[#BB8B57]/[0.07] p-4 text-[13.5px] leading-relaxed text-ink/84">
            <b className="text-ink">Your course is created.</b> Start with the basics: a short description and a cover image. Then head to
            <b className="text-ink"> Lessons</b> to upload your videos.
          </div>
        )}

        <Panel icon={Pencil} title="Title & promise" description="What students see first on the course card.">
          <div className="space-y-4">
            <Field label="Course title">
              <Input required minLength={3} maxLength={160} value={form.title} onChange={set("title")} />
            </Field>
            <Field label="One-line promise">
              <Input maxLength={240} value={form.subtitle} onChange={set("subtitle")} placeholder="e.g. Write a position paper that chairs remember" />
            </Field>
            <div>
              <span className="mb-1.5 block text-xs font-medium text-ink/76">Level</span>
              <div className="flex flex-wrap gap-2">
                {LEVELS.map((l) => (
                  <button
                    key={l}
                    type="button"
                    onClick={() => setForm((f) => ({ ...f, level: f.level === l ? "" : l }))}
                    className={cn(
                      "rounded-full border px-3.5 py-1.5 text-[12.5px] transition",
                      form.level === l ? "border-[#BB8B57] bg-[#BB8B57]/15 text-ink" : "border-line-2 text-ink/70 hover:text-ink"
                    )}
                  >
                    {l}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </Panel>

        <Panel
          icon={BookOpen}
          title="About this course"
          description="Shown on the course page. Needed before publishing."
          actions={<span className={cn("text-[11.5px]", descLen ? "text-ink/55" : "text-[#a57541]")}>{descLen ? `${descLen} characters` : "Required"}</span>}
        >
          <Textarea
            id="course-description"
            value={form.description}
            onChange={set("description")}
            className="min-h-[220px] leading-relaxed"
            placeholder={
              "Who is this for?\ne.g. First-time delegates preparing for their first MUN.\n\nWhat will they be able to do?\ne.g. Research a country's position, write a strong opening speech and survive moderated caucus.\n\nWhat's inside?\ne.g. 8 short video lessons, about 1 hour in total."
            }
          />
          <Hint>Tip: short paragraphs read best. Line breaks are kept exactly as you type them.</Hint>
        </Panel>

        <Panel icon={ImagePlus} title="Cover image" description="The picture on the course card and at the top of the course page.">
          <div className="grid gap-5 sm:grid-cols-[1fr_200px]">
            <ImageDrop
              value={c.coverImageUrl}
              onFile={uploadCover}
              onRemove={c.coverImageUrl ? removeCover : undefined}
              busy={coverBusy}
              title="Upload cover image"
              hint="Drag & drop or click · 1600×900 recommended · max 3 MB"
            />
            <div className="text-[12.5px] leading-relaxed text-ink/62">
              <p className="mb-2 font-medium text-ink/80">Good covers</p>
              <ul className="space-y-1.5">
                <li>• 16:9 landscape (1600×900)</li>
                <li>• Big, readable title text</li>
                <li>• SMJMUN colours look best</li>
              </ul>
              {!c.coverImageUrl && <p className="mt-3 text-ink/55">No cover? We use your first lesson&apos;s thumbnail{fallbackThumb ? " (as now)" : ""}.</p>}
            </div>
          </div>
        </Panel>

        <Panel icon={Link2} title="Course link" description="The address students open and share.">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex h-10 min-w-0 flex-1 items-center rounded-[12px] border border-line bg-cream pl-3 text-sm">
              <span className="shrink-0 text-ink/50">smjmun.com/courses/</span>
              <input
                value={form.slug}
                onChange={set("slug")}
                disabled={c.slugLocked}
                pattern="[a-z0-9]+(-[a-z0-9]+)*"
                className="h-full min-w-0 flex-1 bg-transparent pr-3 text-ink outline-none disabled:text-ink/70"
              />
              {c.slugLocked && <Lock className="mr-3 size-4 shrink-0 text-ink/50" />}
            </div>
            <Btn
              icon={Copy}
              onClick={() => navigator.clipboard?.writeText(`${window.location.origin}/courses/${c.slug}`).then(() => toast.ok("Course link copied."))}
            >
              Copy
            </Btn>
          </div>
          <Hint>
            {c.slugLocked
              ? "Locked because the course has been published, so links people already shared keep working."
              : "Lowercase letters, numbers and dashes. It locks after you publish."}
          </Hint>
        </Panel>
      </div>

      {/* Live preview */}
      <aside className="space-y-3 lg:sticky lg:top-24 lg:self-start">
        <div className="text-[11px] font-semibold uppercase tracking-[0.24em] text-ink/55">Student preview</div>
        <div className="overflow-hidden rounded-[22px] border border-line bg-paper">
          <div className="relative">
            <CourseCover title={form.title || "Untitled"} src={c.coverImageUrl ?? fallbackThumb} />
            {form.level && (
              <Pill tone="gold" className="absolute left-3 top-3 bg-paper/90 shadow-sm backdrop-blur">
                {form.level}
              </Pill>
            )}
          </div>
          <div className="p-5">
            <div className="font-[family-name:var(--font-playfair)] text-xl font-bold text-ink">{form.title || "Untitled course"}</div>
            <p className="mt-1.5 line-clamp-2 text-sm text-ink/65">{form.subtitle || <span className="italic text-ink/45">Your one-line promise</span>}</p>
            <div className="mt-4 flex items-center justify-between border-t border-line pt-3 text-xs text-ink/62">
              <span>
                {published.length} lesson{published.length === 1 ? "" : "s"} ·{" "}
                {formatDuration(published.reduce((s, l) => s + (l.video?.durationSec ?? 0), 0))}
              </span>
              {fromPaise !== null ? (
                <span className="text-sm font-semibold text-ink">
                  <span className="mr-1 text-[11px] font-normal text-ink/60">from</span>
                  {formatPrice(fromPaise)}
                </span>
              ) : (
                <span className="text-[11px] text-[#a57541]">No price yet</span>
              )}
            </div>
          </div>
        </div>
        <p className="text-[11.5px] leading-relaxed text-ink/55">This is exactly how the card appears in the catalog.</p>
        {welcome && (
          <Btn icon={ArrowRight} variant="gold" className="w-full" onClick={onNext}>
            Next: add lessons
          </Btn>
        )}
      </aside>

      {/* Sticky save bar */}
      <div
        className={cn(
          "fixed inset-x-0 bottom-0 z-40 border-t border-line bg-paper/95 backdrop-blur transition-transform duration-300",
          dirty ? "translate-y-0" : "translate-y-full"
        )}
        aria-hidden={!dirty}
      >
        <div className="mx-auto flex max-w-[1400px] items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
          <span className="flex items-center gap-2 text-sm text-ink/76">
            <span className="size-2 rounded-full bg-[#BB8B57]" /> You have unsaved changes
          </span>
          <div className="flex gap-2">
            <Btn icon={Undo2} variant="ghost" onClick={() => setForm(initial)}>
              Discard
            </Btn>
            <Btn icon={Save} variant="gold" busy={busy === "save"} disabled={form.title.trim().length < 3} onClick={save}>
              Save changes
            </Btn>
          </div>
        </div>
      </div>
    </div>
  );
}
