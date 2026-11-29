"use client";

import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  CloudUpload,
  Eye,
  EyeOff,
  FileVideo,
  FolderInput,
  FolderOpen,
  FolderPlus,
  GripVertical,
  ImagePlus,
  Loader2,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Send,
  Trash2,
  Undo2,
  Upload,
  X,
} from "lucide-react";
import { useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { formatDuration } from "@/lib/courses/format";
import { Field, Input, Modal, Textarea, toast, useAction, useConfirm } from "@/app/courses/_components/ui";
import { courseApi } from "../../_components/api";
import { SecurePlayer } from "../../_components/SecurePlayer";
import { Btn, MoreMenu, Pill, uploadRaw, type MenuItem } from "../_studio/ui";
import type { AdminLesson, AdminVideo, CourseDetail } from "./types";
import type { UploadState, useUploads } from "./useUploads";

type Uploads = ReturnType<typeof useUploads>;
type Group = { moduleId: string | null; title: string; lessons: AdminLesson[] };

const IN_PROGRESS = ["AWAITING_UPLOAD", "UPLOADING", "PROCESSING"];
const MAX_BYTES = 10 * 1024 ** 3;
const isVideoFile = (f: File) => f.type.startsWith("video/") || /\.(mp4|mov|mkv|webm|m4v|avi)$/i.test(f.name);
const titleFromFile = (name: string) =>
  name
    .replace(/\.[^.]+$/, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\w/, (c) => c.toUpperCase())
    .slice(0, 160) || "Untitled lesson";

export function CurriculumTab({
  data,
  reload,
  uploads,
  onNext,
}: {
  data: CourseDetail;
  reload: () => Promise<void>;
  uploads: Uploads;
  onNext: () => void;
}) {
  const { busy, run } = useAction();
  const { confirm, confirmNode } = useConfirm();
  const [editing, setEditing] = useState<AdminLesson | null>(null);
  const [adding, setAdding] = useState<{ moduleId: string | null } | null>(null);
  const [addingModule, setAddingModule] = useState(false);
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [fileOver, setFileOver] = useState(false);
  const [watching, setWatching] = useState<AdminLesson | null>(null);

  const lessons = [...data.lessons].sort((a, b) => a.sortOrder - b.sortOrder);
  const groups: Group[] = [
    { moduleId: null, title: data.modules.length ? "Not in a section" : "Lessons", lessons: lessons.filter((l) => !l.moduleId) },
    ...data.modules.map((m) => ({ moduleId: m.id, title: m.title, lessons: lessons.filter((l) => l.moduleId === m.id) })),
  ];
  const position = new Map(groups.flatMap((g) => g.lessons).map((l, i) => [l.id, i + 1]));
  const publishedCount = lessons.filter((l) => l.status === "PUBLISHED").length;
  const totalSec = lessons.reduce((s, l) => s + (l.video?.durationSec ?? 0), 0);
  const hasPrice = data.plans.some((p) => p.isActive);

  // ─── Ordering ────────────────────────────────────────────────────
  async function saveOrder(next: Group[]) {
    await run("reorder", async () => {
      await courseApi("/api/courses/admin/reorder", {
        courseId: data.course.id,
        modules: next.filter((g) => g.moduleId).map((g) => ({ id: g.moduleId!, lessonIds: g.lessons.map((l) => l.id) })),
        unassigned: next.find((g) => !g.moduleId)?.lessons.map((l) => l.id) ?? [],
      });
      await reload();
    });
  }
  function moveLesson(lessonId: string, toModuleId: string | null, beforeLessonId: string | null) {
    const next = groups.map((g) => ({ ...g, lessons: g.lessons.filter((l) => l.id !== lessonId) }));
    const lesson = lessons.find((l) => l.id === lessonId)!;
    const target = next.find((g) => g.moduleId === toModuleId)!;
    const idx = beforeLessonId ? target.lessons.findIndex((l) => l.id === beforeLessonId) : -1;
    target.lessons.splice(idx < 0 ? target.lessons.length : idx, 0, lesson);
    saveOrder(next);
  }
  function nudgeLesson(g: Group, i: number, dir: -1 | 1) {
    const j = i + dir;
    if (j < 0 || j >= g.lessons.length) return;
    const next = groups.map((x) => ({ ...x, lessons: [...x.lessons] }));
    const t = next.find((x) => x.moduleId === g.moduleId)!;
    [t.lessons[i], t.lessons[j]] = [t.lessons[j], t.lessons[i]];
    saveOrder(next);
  }
  function nudgeModule(idx: number, dir: -1 | 1) {
    const mods = groups.slice(1);
    const j = idx + dir;
    if (j < 0 || j >= mods.length) return;
    [mods[idx], mods[j]] = [mods[j], mods[idx]];
    saveOrder([groups[0], ...mods]);
  }

  // ─── Lesson actions ──────────────────────────────────────────────
  const patchLesson = (l: AdminLesson, body: Record<string, unknown>, msg: string) =>
    run(
      `lesson:${l.id}`,
      async () => {
        await courseApi(`/api/courses/admin/lessons/${l.id}`, body, "PATCH");
        await reload();
      },
      msg
    );

  async function chooseFile(l: Pick<AdminLesson, "id" | "video" | "pendingVideo">, file: File) {
    if (!isVideoFile(file)) return toast.error("That isn't a video file. Use MP4, MOV, MKV or WebM.");
    if (file.size > MAX_BYTES) return toast.error("That file is larger than 10 GB. Export a smaller version first.");
    const inProgress = [l.video, l.pendingVideo].some((v) => v && IN_PROGRESS.includes(v.status));
    if (inProgress) {
      const ok = await confirm(
        "This lesson already has an upload in progress. If you chose the same file, it resumes where it stopped. Otherwise the old upload is discarded. Continue?"
      );
      if (!ok) return;
    } else if (l.video && ["PLAYABLE", "READY"].includes(l.video.status)) {
      const ok = await confirm(
        "Replace this lesson's video? Students keep seeing the current video until the new one is ready, then it switches over automatically."
      );
      if (!ok) return;
    }
    uploads.start(l.id, file, inProgress);
  }

  /** Drop video files anywhere: one new lesson per file, uploads start immediately. */
  async function createLessonsFromFiles(files: File[], moduleId: string | null) {
    const vids = files.filter(isVideoFile);
    if (!vids.length) return toast.error("Drop video files (MP4, MOV, MKV or WebM).");
    await run("bulk", async () => {
      for (const f of vids) {
        if (f.size > MAX_BYTES) {
          toast.error(`${f.name} is larger than 10 GB and was skipped.`);
          continue;
        }
        const r = await courseApi<{ lesson: { id: string } }>("/api/courses/admin/lessons", {
          courseId: data.course.id,
          moduleId,
          title: titleFromFile(f.name),
        });
        uploads.start(r.lesson.id, f, false);
      }
      await reload();
    }, `${vids.length} lesson${vids.length === 1 ? "" : "s"} created. Uploading now: keep this tab open.`);
  }

  async function uploadThumbnail(v: AdminVideo, file: File) {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) return toast.error("Choose a JPG, PNG or WebP image.");
    if (file.size > 4 * 1024 * 1024) return toast.error("That image is larger than 4 MB. Export a smaller JPG (1280×720 is ideal).");
    await run(
      `thumb:${v.id}`,
      async () => {
        await uploadRaw(`/api/courses/admin/videos/${v.id}/thumbnail`, file);
        await reload();
      },
      "Thumbnail updated. It also shows in the player before play."
    );
  }

  async function syncVideo(v: AdminVideo) {
    await run(
      `sync:${v.id}`,
      async () => {
        const r = await courseApi<{ status: string }>(`/api/courses/admin/videos/${v.id}/sync`, {});
        await reload();
        return r;
      },
      (r) => (r.status === "READY" ? "Video is ready." : r.status === "PLAYABLE" ? "Playable now; higher qualities still finishing." : "Still processing. Check again in a minute.")
    );
  }

  async function deleteVideo(l: AdminLesson, v: AdminVideo) {
    if (!(await confirm("Delete this lesson's video? This can't be undone.", true))) return;
    await run(
      `delvid:${v.id}`,
      async () => {
        await courseApi(`/api/courses/admin/videos/${v.id}`, undefined, "DELETE");
        uploads.clear(l.id);
        await reload();
      },
      "Video deleted."
    );
  }

  async function deleteLesson(l: AdminLesson) {
    if (!(await confirm(`Delete “${l.title}”? Student progress for this lesson is removed.`, true))) return;
    uploads.cancel(l.id);
    await run(
      `lesson:${l.id}`,
      async () => {
        await courseApi(`/api/courses/admin/lessons/${l.id}`, undefined, "DELETE");
        await reload();
      },
      "Lesson deleted."
    );
  }

  async function deleteModule(id: string, title: string) {
    if (!(await confirm(`Delete the section “${title}”? Its lessons are kept and moved out of the section.`, true))) return;
    await run(
      `mod:${id}`,
      async () => {
        await courseApi(`/api/courses/admin/modules/${id}`, undefined, "DELETE");
        await reload();
      },
      "Section deleted."
    );
  }

  const isFileDrag = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes("Files");

  return (
    <div
      className="relative space-y-5"
      onDragOver={(e) => {
        if (isFileDrag(e)) {
          e.preventDefault();
          setFileOver(true);
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setFileOver(false);
      }}
      onDrop={(e) => {
        if (!isFileDrag(e)) return;
        e.preventDefault();
        setFileOver(false);
        const lastModule = data.modules.length ? data.modules[data.modules.length - 1].id : null;
        createLessonsFromFiles(Array.from(e.dataTransfer.files), lastModule);
      }}
    >
      {/* Toolbar */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl text-ink">Lessons</h2>
          <p className="mt-1 text-[13px] text-ink/62">
            {lessons.length} lesson{lessons.length === 1 ? "" : "s"} · {publishedCount} live · {formatDuration(totalSec)} of video
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Btn icon={FolderPlus} onClick={() => setAddingModule(true)}>
            New section
          </Btn>
          <Btn id="new-lesson" icon={Plus} variant="gold" onClick={() => setAdding({ moduleId: data.modules.length ? data.modules[data.modules.length - 1].id : null })}>
            New lesson
          </Btn>
        </div>
      </div>

      {lessons.length > 0 && (
        <div className="flex items-center gap-2.5 rounded-[14px] border border-line bg-ink/[0.015] px-4 py-2.5 text-[12.5px] text-ink/65">
          <CloudUpload className="size-4 shrink-0 text-[#a57541]" />
          <span>
            <b className="font-medium text-ink/84">Tip:</b> drag video files from your computer onto this page to create lessons and upload them in one go. Drop a
            file on a lesson to give it that video.
          </span>
        </div>
      )}

      {lessons.length === 0 && data.modules.length === 0 ? (
        <FirstLesson onAdd={() => setAdding({ moduleId: null })} onFiles={(fs) => createLessonsFromFiles(fs, null)} busy={busy === "bulk"} />
      ) : (
        groups.map((g, gi) => {
          if (!g.moduleId && g.lessons.length === 0 && data.modules.length > 0) {
            return dragId ? (
              <div
                key="loose"
                onDragOver={(e) => {
                  e.preventDefault();
                  setDropTarget("group:loose");
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (dragId) moveLesson(dragId, null, null);
                  setDragId(null);
                  setDropTarget(null);
                }}
                className={cn(
                  "rounded-[18px] border border-dashed px-4 py-5 text-center text-xs text-ink/60",
                  dropTarget === "group:loose" ? "border-[#BB8B57]" : "border-line"
                )}
              >
                Drop here to take the lesson out of its section
              </div>
            ) : null;
          }
          const modIdx = gi - 1;
          const groupSec = g.lessons.reduce((s, l) => s + (l.video?.durationSec ?? 0), 0);
          return (
            <section
              key={g.moduleId ?? "loose"}
              className={cn(
                // no overflow-hidden: the rows' "More" menus must be able to extend past the card
                "rounded-[22px] border bg-gradient-to-b from-paper to-paper transition",
                dropTarget === `group:${g.moduleId}` ? "border-[#BB8B57]/70" : "border-line"
              )}
              onDragOver={(e) => {
                if (dragId) {
                  e.preventDefault();
                  setDropTarget(`group:${g.moduleId}`);
                }
              }}
              onDrop={(e) => {
                if (!dragId) return;
                e.preventDefault();
                e.stopPropagation();
                moveLesson(dragId, g.moduleId, null);
                setDragId(null);
                setDropTarget(null);
              }}
            >
              <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3.5">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex size-8 items-center justify-center rounded-[10px] bg-[#BB8B57]/10 text-[#a57541]">
                    <FolderOpen className="size-4" />
                  </span>
                  <div className="min-w-0">
                    {g.moduleId && <div className="text-[10px] font-semibold uppercase tracking-[0.22em] text-[#a57541]">Section {modIdx + 1}</div>}
                    <div className="truncate text-[15px] font-semibold text-ink">{g.title}</div>
                  </div>
                  <span className="text-xs text-ink/55">
                    {g.lessons.length} lesson{g.lessons.length === 1 ? "" : "s"}
                    {groupSec ? ` · ${formatDuration(groupSec)}` : ""}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <Btn icon={Plus} size="sm" onClick={() => setAdding({ moduleId: g.moduleId })}>
                    Add lesson
                  </Btn>
                  {g.moduleId && (
                    <MoreMenu
                      items={[
                        { label: "Rename section", icon: Pencil, onClick: () => setRenaming({ id: g.moduleId!, title: g.title }) },
                        { label: "Move section up", icon: ArrowUp, disabled: modIdx === 0, disabledReason: "Already first", onClick: () => nudgeModule(modIdx, -1) },
                        {
                          label: "Move section down",
                          icon: ArrowDown,
                          disabled: modIdx === data.modules.length - 1,
                          disabledReason: "Already last",
                          onClick: () => nudgeModule(modIdx, 1),
                        },
                        { divider: true },
                        { label: "Delete section", icon: Trash2, danger: true, hint: "Lessons are kept.", onClick: () => deleteModule(g.moduleId!, g.title) },
                      ]}
                    />
                  )}
                </div>
              </header>
              {g.lessons.length === 0 ? (
                <button
                  onClick={() => setAdding({ moduleId: g.moduleId })}
                  className="flex w-full items-center justify-center gap-2 px-5 py-7 text-[13px] text-ink/60 transition hover:text-ink"
                >
                  <Plus className="size-4" /> Add the first lesson to this section, or drag one here
                </button>
              ) : (
                <ul>
                  {g.lessons.map((l, i) => (
                    <LessonRow
                      key={l.id}
                      lesson={l}
                      number={position.get(l.id) ?? i + 1}
                      first={i === 0}
                      last={i === g.lessons.length - 1}
                      upload={uploads.uploads[l.id]}
                      busy={busy}
                      dragging={dragId === l.id}
                      dropBefore={dropTarget === `lesson:${l.id}`}
                      modules={data.modules}
                      onDragStart={() => setDragId(l.id)}
                      onDragEnd={() => {
                        setDragId(null);
                        setDropTarget(null);
                      }}
                      onDragOverRow={() => dragId && dragId !== l.id && setDropTarget(`lesson:${l.id}`)}
                      onDropRow={() => {
                        if (dragId && dragId !== l.id) moveLesson(dragId, g.moduleId, l.id);
                        setDragId(null);
                        setDropTarget(null);
                      }}
                      onFileDrop={(f) => chooseFile(l, f)}
                      onNudge={(dir) => nudgeLesson(g, i, dir)}
                      onMoveTo={(moduleId) => moveLesson(l.id, moduleId, null)}
                      onEdit={() => setEditing(l)}
                      onWatch={() => setWatching(l)}
                      onThumbnail={(f) => l.video && uploadThumbnail(l.video, f)}
                      onPatch={(body, msg) => patchLesson(l, body, msg)}
                      onFile={(f) => chooseFile(l, f)}
                      onCancelUpload={() => uploads.cancel(l.id)}
                      onSync={syncVideo}
                      onDeleteVideo={(v) => deleteVideo(l, v)}
                      onDelete={() => deleteLesson(l)}
                    />
                  ))}
                </ul>
              )}
            </section>
          );
        })
      )}

      {publishedCount > 0 && !hasPrice && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[18px] border border-[#BB8B57]/30 bg-[#BB8B57]/[0.07] px-5 py-4">
          <span className="text-sm text-ink/84">
            <b className="text-ink">Lessons are ready.</b> Next, set a price so students can buy the course.
          </span>
          <Btn icon={ArrowRight} variant="gold" onClick={onNext}>
            Next: pricing
          </Btn>
        </div>
      )}

      {/* Full-tab file drop overlay */}
      {fileOver && !dragId && (
        <div className="pointer-events-none fixed inset-0 z-[80] flex items-center justify-center bg-black/70 backdrop-blur-sm">
          <div className="rounded-[28px] border-2 border-dashed border-[#BB8B57] bg-paper/90 px-12 py-10 text-center">
            <CloudUpload className="mx-auto mb-3 size-10 text-[#a57541]" />
            <div className="text-xl font-semibold text-ink">Drop videos to create lessons</div>
            <div className="mt-1 text-sm text-ink/65">One lesson per file · uploads start right away</div>
          </div>
        </div>
      )}

      <Modal open={!!watching} onClose={() => setWatching(null)} title={watching ? watching.title : "Watch"} wide>
        {watching && (
          <>
            <SecurePlayer key={watching.id} lessonId={watching.id} courseSlug={data.course.slug} nextHref={null} />
            <p className="mt-3 text-[11.5px] text-ink/60">Admin preview: works for draft lessons too, with the same secure player and watermark students get.</p>
          </>
        )}
      </Modal>

      <LessonModal
        key={editing?.id ?? "none"}
        lesson={editing}
        onClose={() => setEditing(null)}
        busy={busy === "edit"}
        onSave={(title, description) =>
          run(
            "edit",
            async () => {
              await courseApi(`/api/courses/admin/lessons/${editing!.id}`, { title, description }, "PATCH");
              await reload();
              setEditing(null);
            },
            "Lesson saved."
          )
        }
      />

      <NewLessonModal
        key={adding ? `add:${adding.moduleId}` : "add"}
        open={!!adding}
        modules={data.modules}
        defaultModuleId={adding?.moduleId ?? null}
        busy={busy === "add"}
        onClose={() => setAdding(null)}
        onSave={(title, moduleId, file) =>
          run(
            "add",
            async () => {
              const r = await courseApi<{ lesson: { id: string } }>("/api/courses/admin/lessons", { courseId: data.course.id, moduleId, title });
              if (file) uploads.start(r.lesson.id, file, false);
              await reload();
              setAdding(null);
            },
            file ? "Lesson created. Uploading the video now." : "Lesson created. Upload its video next."
          )
        }
      />
      <NameModal
        open={addingModule}
        title="New section"
        label="Section name"
        placeholder="e.g. Module 1 · Research"
        hint="Sections group lessons, like chapters. Optional for short courses."
        busy={busy === "addmod"}
        onClose={() => setAddingModule(false)}
        onSave={(title) =>
          run(
            "addmod",
            async () => {
              await courseApi("/api/courses/admin/modules", { courseId: data.course.id, title });
              await reload();
              setAddingModule(false);
            },
            "Section added."
          )
        }
      />
      <NameModal
        key={renaming?.id ?? "rename"}
        open={!!renaming}
        title="Rename section"
        label="Section name"
        initial={renaming?.title}
        busy={busy === "rename"}
        onClose={() => setRenaming(null)}
        onSave={(title) =>
          run(
            "rename",
            async () => {
              await courseApi(`/api/courses/admin/modules/${renaming!.id}`, { title }, "PATCH");
              await reload();
              setRenaming(null);
            },
            "Section renamed."
          )
        }
      />
      {confirmNode}
    </div>
  );
}

// ─── First-lesson empty state ──────────────────────────────────────

function FirstLesson({ onAdd, onFiles, busy }: { onAdd: () => void; onFiles: (f: File[]) => void; busy: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="rounded-[24px] border border-dashed border-line-2 bg-ink/[0.015] px-6 py-12 text-center">
      <input
        ref={input}
        type="file"
        accept="video/*,.mkv,.mov"
        multiple
        className="hidden"
        onChange={(e) => {
          const fs = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (fs.length) onFiles(fs);
        }}
      />
      <span className="mx-auto mb-4 flex size-14 items-center justify-center rounded-full border border-[#BB8B57]/30 bg-[#BB8B57]/10 text-[#a57541]">
        <CloudUpload className="size-6" />
      </span>
      <h3 className="text-2xl text-ink">Add your first lessons</h3>
      <p className="mx-auto mt-2 max-w-md text-sm text-ink/62">
        Drag your video files here, or choose them. We&apos;ll create one lesson per video and upload it securely. You can rename and reorder later.
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        <Btn icon={Upload} variant="gold" size="lg" busy={busy} onClick={() => input.current?.click()}>
          Choose videos
        </Btn>
        <Btn icon={Plus} size="lg" onClick={onAdd}>
          Create an empty lesson
        </Btn>
      </div>
      <ol className="mx-auto mt-8 grid max-w-2xl gap-3 text-left sm:grid-cols-3">
        {[
          ["1", "Upload", "Videos go straight to secure storage."],
          ["2", "We process", "Ready in a few minutes, in 3 qualities."],
          ["3", "Publish", "Make it live, or a free preview."],
        ].map(([n, t, d]) => (
          <li key={n} className="rounded-[14px] border border-line bg-paper p-3">
            <div className="text-[11px] font-semibold text-[#a57541]">STEP {n}</div>
            <div className="text-sm font-medium text-ink">{t}</div>
            <div className="text-[12px] text-ink/60">{d}</div>
          </li>
        ))}
      </ol>
    </div>
  );
}

// ─── Lesson row ────────────────────────────────────────────────────

function LessonRow(props: {
  lesson: AdminLesson;
  number: number;
  first: boolean;
  last: boolean;
  upload: UploadState | undefined;
  busy: string | null;
  dragging: boolean;
  dropBefore: boolean;
  modules: CourseDetail["modules"];
  onDragStart: () => void;
  onDragEnd: () => void;
  onDragOverRow: () => void;
  onDropRow: () => void;
  onFileDrop: (f: File) => void;
  onNudge: (dir: -1 | 1) => void;
  onMoveTo: (moduleId: string | null) => void;
  onEdit: () => void;
  onWatch: () => void;
  onThumbnail: (f: File) => void;
  onPatch: (body: Record<string, unknown>, msg: string) => void;
  onFile: (f: File) => void;
  onCancelUpload: () => void;
  onSync: (v: AdminVideo) => void;
  onDeleteVideo: (v: AdminVideo) => void;
  onDelete: () => void;
}) {
  const { lesson: l, upload, busy } = props;
  const videoInput = useRef<HTMLInputElement>(null);
  const thumbInput = useRef<HTMLInputElement>(null);
  const [fileOverRow, setFileOverRow] = useState(false);
  const v = l.video;
  const playable = !!v && (v.status === "PLAYABLE" || v.status === "READY");
  const uploading = !!upload && ["starting", "uploading", "finishing"].includes(upload.phase);
  const rowBusy = busy === `lesson:${l.id}`;
  const live = l.status === "PUBLISHED";
  const isFileDrag = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes("Files");

  // One clear main action for the lesson's current situation.
  let main: React.ReactNode;
  if (uploading) {
    main = (
      <Btn icon={X} size="sm" variant="ghost" onClick={props.onCancelUpload} disabled={upload?.phase !== "uploading"}>
        Cancel upload
      </Btn>
    );
  } else if (!v || v.status === "FAILED" || ((v.status === "AWAITING_UPLOAD" || v.status === "UPLOADING") && !uploading)) {
    main = (
      <Btn icon={Upload} size="sm" variant="gold" onClick={() => videoInput.current?.click()}>
        {!v ? "Upload video" : v.status === "FAILED" ? "Upload again" : "Resume upload"}
      </Btn>
    );
  } else if (v.status === "PROCESSING") {
    main = (
      <Btn icon={RefreshCw} size="sm" busy={busy === `sync:${v.id}`} onClick={() => props.onSync(v)}>
        Check status
      </Btn>
    );
  } else if (!live) {
    main = (
      <Btn icon={Send} size="sm" variant="primary" busy={rowBusy} onClick={() => props.onPatch({ status: "PUBLISHED" }, "Lesson is live.")}>
        Publish
      </Btn>
    );
  } else {
    main = (
      <Btn icon={Undo2} size="sm" busy={rowBusy} onClick={() => props.onPatch({ status: "DRAFT" }, "Lesson unpublished.")}>
        Unpublish
      </Btn>
    );
  }

  const menu: MenuItem[] = [
    { label: "Edit title & description", icon: Pencil, onClick: props.onEdit },
    {
      label: "Change thumbnail",
      icon: ImagePlus,
      hint: "JPG/PNG, 1280×720",
      disabled: !playable,
      disabledReason: "Available once the video is ready",
      onClick: () => thumbInput.current?.click(),
    },
    {
      label: v ? "Replace video" : "Upload video",
      icon: Upload,
      hint: v && playable ? "Students keep the old one until the new one is ready" : undefined,
      disabled: uploading,
      onClick: () => videoInput.current?.click(),
    },
    {
      label: l.isPreview ? "Remove free preview" : "Make free preview",
      icon: l.isPreview ? EyeOff : Eye,
      hint: l.isPreview ? "Only paying students can watch" : "Anyone can watch this lesson for free",
      onClick: () => props.onPatch({ isPreview: !l.isPreview }, l.isPreview ? "No longer a free preview." : "Now a free preview."),
    },
    { divider: true },
    { label: "Move up", icon: ArrowUp, disabled: props.first, disabledReason: "Already first in its section", onClick: () => props.onNudge(-1) },
    { label: "Move down", icon: ArrowDown, disabled: props.last, disabledReason: "Already last in its section", onClick: () => props.onNudge(1) },
    ...props.modules
      .filter((m) => m.id !== l.moduleId)
      .map((m) => ({ label: `Move to “${m.title}”`, icon: FolderInput, onClick: () => props.onMoveTo(m.id) })),
    ...(l.moduleId && props.modules.length ? [{ label: "Take out of section", icon: FolderInput, onClick: () => props.onMoveTo(null) }] : []),
    { divider: true },
    ...(v
      ? [
          {
            label: "Delete video",
            icon: Trash2,
            danger: true,
            disabled: live,
            disabledReason: "Unpublish the lesson first",
            onClick: () => props.onDeleteVideo(v),
          },
        ]
      : []),
    { label: "Delete lesson", icon: Trash2, danger: true, disabled: live, disabledReason: "Unpublish the lesson first", onClick: props.onDelete },
  ];

  return (
    <li
      draggable={!uploading}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        props.onDragStart();
      }}
      onDragEnd={props.onDragEnd}
      onDragOver={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (isFileDrag(e)) setFileOverRow(true);
        else props.onDragOverRow();
      }}
      onDragLeave={() => setFileOverRow(false)}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setFileOverRow(false);
        if (isFileDrag(e)) {
          const f = e.dataTransfer.files?.[0];
          if (f) props.onFileDrop(f);
        } else props.onDropRow();
      }}
      className={cn(
        "group/row relative border-b border-line px-4 py-4 transition last:rounded-b-[22px] last:border-0 sm:px-5",
        props.dragging && "opacity-40",
        props.dropBefore && "border-t-2 border-t-[#BB8B57]",
        fileOverRow ? "bg-[#BB8B57]/10 ring-2 ring-inset ring-[#BB8B57]" : "hover:bg-ink/[0.015]"
      )}
    >
      <input
        ref={videoInput}
        type="file"
        accept="video/*,.mkv,.mov"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) props.onFile(f);
        }}
      />
      <input
        ref={thumbInput}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) props.onThumbnail(f);
        }}
      />
      <div className="flex flex-wrap items-center gap-4">
        <span className="hidden cursor-grab text-ink/40 transition group-hover/row:text-ink/62 sm:block" title="Drag to reorder" aria-hidden>
          <GripVertical className="size-5" />
        </span>

        {/* Thumbnail */}
        <button
          type="button"
          onClick={playable ? props.onWatch : () => videoInput.current?.click()}
          className="group/thumb relative aspect-video w-36 shrink-0 overflow-hidden rounded-[12px] border border-line bg-[radial-gradient(circle_at_30%_30%,#2a0608,#111111_70%)] sm:w-44"
          aria-label={playable ? `Watch ${l.title}` : `Upload a video for ${l.title}`}
        >
          {v?.thumbnailUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={v.thumbnailUrl} alt="" className="absolute inset-0 h-full w-full object-cover" onError={(e) => (e.currentTarget.style.display = "none")} />
          )}
          {uploading ? (
            <span className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-black/70 text-white">
              <span className="text-lg font-semibold tabular-nums">{upload!.pct}%</span>
              <span className="h-1 w-3/4 overflow-hidden rounded-full bg-ink/[0.105]">
                <span className="block h-full rounded-full bg-[#BB8B57] transition-all" style={{ width: `${upload!.pct}%` }} />
              </span>
            </span>
          ) : v?.status === "PROCESSING" ? (
            <span className="absolute inset-0 flex items-center justify-center bg-black/60">
              <Loader2 className="size-6 animate-spin text-[#a57541]" />
            </span>
          ) : playable ? (
            <span className="absolute inset-0 flex items-center justify-center bg-black/0 transition group-hover/thumb:bg-black/40">
              <span className="flex size-10 items-center justify-center rounded-full bg-black/60 text-white opacity-80 backdrop-blur transition group-hover/thumb:scale-110 group-hover/thumb:bg-[#83090E] group-hover/thumb:opacity-100">
                <Play className="ml-0.5 size-4 fill-current" />
              </span>
            </span>
          ) : (
            <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-ink/55 transition group-hover/thumb:text-[#a57541]">
              <FileVideo className="size-6" />
              <span className="text-[10.5px]">Add video</span>
            </span>
          )}
          {v?.durationSec && playable ? (
            <span className="absolute bottom-1.5 right-1.5 rounded-[6px] bg-black/75 px-1.5 py-0.5 text-[10.5px] font-medium tabular-nums text-white">
              {formatDuration(v.durationSec)}
            </span>
          ) : null}
        </button>

        {/* Text */}
        <div className="min-w-0 flex-1">
          <div className="text-[11px] font-medium text-ink/50">Lesson {props.number}</div>
          <button onClick={props.onEdit} className="mt-0.5 block max-w-full truncate text-left text-[15px] font-semibold text-ink transition hover:text-[#8a6238]">
            {l.title}
          </button>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <Pill tone={live ? "green" : "muted"} dot>
              {live ? "Live" : "Draft"}
            </Pill>
            {l.isPreview && (
              <Pill tone="gold" icon={Eye}>
                Free preview
              </Pill>
            )}
            <VideoState video={v} upload={upload} />
          </div>
          {l.pendingVideo && !uploading && (
            <div className="mt-1.5 text-[11.5px] text-ink/60">
              New video {l.pendingVideo.status === "PROCESSING" ? "processing" : l.pendingVideo.status.toLowerCase().replace("_", " ")}: it replaces the current one when ready.
            </div>
          )}
        </div>

        {/* Actions */}
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          {playable && !uploading && (
            <Btn icon={Play} size="sm" onClick={props.onWatch}>
              Watch
            </Btn>
          )}
          {main}
          <MoreMenu items={menu} />
        </div>
      </div>
    </li>
  );
}

function VideoState({ video: v, upload }: { video: AdminVideo | null; upload?: UploadState }) {
  if (upload && ["starting", "uploading", "finishing"].includes(upload.phase)) {
    return (
      <Pill tone="blue" icon={CloudUpload}>
        {upload.phase === "starting" ? "Preparing upload" : upload.phase === "finishing" ? "Finishing upload" : `Uploading ${upload.pct}%`}
      </Pill>
    );
  }
  if (upload?.phase === "error") {
    return (
      <Pill tone="red" icon={AlertTriangle}>
        Upload failed: try again
      </Pill>
    );
  }
  if (!v) return <Pill tone="muted">No video yet</Pill>;
  switch (v.status) {
    case "AWAITING_UPLOAD":
    case "UPLOADING":
      return (
        <Pill tone="amber" icon={AlertTriangle}>
          Upload interrupted: choose the same file to resume
        </Pill>
      );
    case "PROCESSING":
      return (
        <Pill tone="blue" icon={Loader2}>
          Processing{v.encodeProgress ? ` ${v.encodeProgress}%` : ""}
        </Pill>
      );
    case "PLAYABLE":
      return <Pill tone="green">Playable · finishing HD</Pill>;
    case "READY":
      return <Pill tone="green">Video ready</Pill>;
    case "FAILED":
      return (
        <Pill tone="red" icon={AlertTriangle}>
          Processing failed{v.errorMessage ? `: ${v.errorMessage.slice(0, 60)}` : ""}
        </Pill>
      );
    default:
      return <Pill tone="muted">{v.status.toLowerCase()}</Pill>;
  }
}

// ─── Modals ────────────────────────────────────────────────────────

function NewLessonModal({
  open,
  modules,
  defaultModuleId,
  busy,
  onClose,
  onSave,
}: {
  open: boolean;
  modules: CourseDetail["modules"];
  defaultModuleId: string | null;
  busy: boolean;
  onClose: () => void;
  onSave: (title: string, moduleId: string | null, file: File | null) => void;
}) {
  const [title, setTitle] = useState("");
  const [moduleId, setModuleId] = useState<string | null>(defaultModuleId);
  const [file, setFile] = useState<File | null>(null);
  const input = useRef<HTMLInputElement>(null);
  return (
    <Modal open={open} onClose={onClose} title="New lesson">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSave(title.trim(), moduleId, file);
        }}
        className="space-y-5"
      >
        <Field label="Lesson title">
          <Input required autoFocus maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Writing a strong opening speech" />
        </Field>
        {modules.length > 0 && (
          <div>
            <span className="mb-1.5 block text-xs font-medium text-ink/76">Section</span>
            <div className="flex flex-wrap gap-2">
              {[{ id: null as string | null, title: "No section" }, ...modules].map((m) => (
                <button
                  key={m.id ?? "none"}
                  type="button"
                  onClick={() => setModuleId(m.id)}
                  className={cn(
                    "rounded-full border px-3 py-1.5 text-[12.5px] transition",
                    moduleId === m.id ? "border-[#BB8B57] bg-[#BB8B57]/15 text-ink" : "border-line-2 text-ink/70 hover:text-ink"
                  )}
                >
                  {m.title}
                </button>
              ))}
            </div>
          </div>
        )}
        <div>
          <span className="mb-1.5 block text-xs font-medium text-ink/76">Video (optional, you can add it later)</span>
          <input
            ref={input}
            type="file"
            accept="video/*,.mkv,.mov"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0] ?? null;
              e.target.value = "";
              setFile(f);
              if (f && !title.trim()) setTitle(titleFromFile(f.name));
            }}
          />
          {file ? (
            <div className="flex items-center justify-between gap-3 rounded-[12px] border border-[#BB8B57]/30 bg-[#BB8B57]/[0.06] px-3 py-2.5">
              <span className="flex min-w-0 items-center gap-2 text-sm text-ink/88">
                <FileVideo className="size-4 shrink-0 text-[#a57541]" />
                <span className="truncate">{file.name}</span>
                <span className="shrink-0 text-[11.5px] text-ink/55">{(file.size / 1024 / 1024).toFixed(0)} MB</span>
              </span>
              <button type="button" onClick={() => setFile(null)} className="flex size-7 shrink-0 items-center justify-center rounded-[7px] text-ink/60 transition hover:bg-ink/[0.07] hover:text-ink" aria-label="Remove file">
                <X className="size-4" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => input.current?.click()}
              className="flex w-full items-center justify-center gap-2 rounded-[12px] border border-dashed border-line-2 px-3 py-4 text-sm text-ink/65 transition hover:border-[#BB8B57]/60 hover:text-ink"
            >
              <Upload className="size-4" /> Choose a video file
            </button>
          )}
        </div>
        <div className="flex justify-end gap-2 border-t border-line pt-4">
          <Btn variant="ghost" onClick={onClose}>
            Cancel
          </Btn>
          <Btn type="submit" variant="gold" icon={file ? Upload : Plus} busy={busy} disabled={!title.trim()}>
            {file ? "Create & upload" : "Create lesson"}
          </Btn>
        </div>
      </form>
    </Modal>
  );
}

function LessonModal({
  lesson,
  onClose,
  onSave,
  busy,
}: {
  lesson: AdminLesson | null;
  onClose: () => void;
  onSave: (title: string, description: string) => void;
  busy: boolean;
}) {
  const [title, setTitle] = useState(lesson?.title ?? "");
  const [description, setDescription] = useState(lesson?.description ?? "");
  return (
    <Modal open={!!lesson} onClose={onClose} title="Edit lesson">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSave(title, description);
        }}
        className="space-y-4"
      >
        <Field label="Title">
          <Input required value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} />
        </Field>
        <Field label="Description" hint="Optional. Shown under the video: key points, links to readings, homework.">
          <Textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={5000} className="min-h-[140px]" />
        </Field>
        <div className="flex justify-end gap-2 border-t border-line pt-4">
          <Btn variant="ghost" onClick={onClose}>
            Cancel
          </Btn>
          <Btn type="submit" variant="gold" busy={busy}>
            Save lesson
          </Btn>
        </div>
      </form>
    </Modal>
  );
}

function NameModal({
  open,
  title,
  label,
  placeholder,
  hint,
  initial,
  busy,
  onClose,
  onSave,
}: {
  open: boolean;
  title: string;
  label: string;
  placeholder?: string;
  hint?: string;
  initial?: string;
  busy: boolean;
  onClose: () => void;
  onSave: (value: string) => void;
}) {
  const [value, setValue] = useState(initial ?? "");
  return (
    <Modal open={open} onClose={onClose} title={title}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSave(value.trim());
          if (!initial) setValue("");
        }}
        className="space-y-4"
      >
        <Field label={label} hint={hint}>
          <Input required value={value} onChange={(e) => setValue(e.target.value)} placeholder={placeholder} maxLength={160} />
        </Field>
        <div className="flex justify-end gap-2 border-t border-line pt-4">
          <Btn variant="ghost" onClick={onClose}>
            Cancel
          </Btn>
          <Btn type="submit" variant="gold" busy={busy}>
            Save
          </Btn>
        </div>
      </form>
    </Modal>
  );
}
