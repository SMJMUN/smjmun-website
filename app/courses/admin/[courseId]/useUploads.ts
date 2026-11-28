"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { courseApi } from "../../_components/api";

/**
 * Admin video uploads (plan §6.2). Browser → Bunny directly over TUS; Vercel
 * only signs. Resumes after a closed tab (U1) when the same file is chosen
 * again while the 24 h signature is valid.
 */

export type UploadState = {
  lessonId: string;
  fileName: string;
  pct: number;
  phase: "starting" | "uploading" | "finishing" | "error" | "done";
  error?: string;
};

type Ticket = {
  videoId: string;
  provider: "bunny" | "mock";
  providerVideoId: string;
  libraryId: string;
  tus: { endpoint: string; signature: string; expire: number; enabledResolutions: string } | null;
};

const storeKey = (lessonId: string, f: File) => `smj-upload:${lessonId}:${f.name}:${f.size}:${f.lastModified}`;

function readStored(lessonId: string, f: File): Ticket | null {
  try {
    const raw = localStorage.getItem(storeKey(lessonId, f));
    if (!raw) return null;
    const t = JSON.parse(raw) as Ticket;
    if (!t.tus || t.tus.expire * 1000 < Date.now() + 10 * 60_000) return null;
    return t;
  } catch {
    return null;
  }
}

export function useUploads(onChange: () => void) {
  const [uploads, setUploads] = useState<Record<string, UploadState>>({});
  const abortRefs = useRef<Record<string, () => void>>({});
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  });

  const active = Object.values(uploads).some((u) => u.phase === "starting" || u.phase === "uploading" || u.phase === "finishing");
  useEffect(() => {
    if (!active) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [active]);

  const set = useCallback((lessonId: string, patch: Partial<UploadState>) => {
    setUploads((u) => ({ ...u, [lessonId]: { ...(u[lessonId] ?? { lessonId, fileName: "", pct: 0, phase: "starting" }), ...patch } }));
  }, []);

  const start = useCallback(
    async (lessonId: string, file: File, replace: boolean) => {
      set(lessonId, { fileName: file.name, pct: 0, phase: "starting", error: undefined });
      try {
        let ticket = readStored(lessonId, file);
        if (ticket) {
          // Only resume if the server still expects this upload.
          const ok = await courseApi<{ status: string }>(`/api/courses/admin/videos/${ticket.videoId}`, { status: "UPLOADING" }, "PATCH").catch(() => null);
          if (!ok || !["AWAITING_UPLOAD", "UPLOADING"].includes(ok.status)) ticket = null;
        }
        if (!ticket) {
          ticket = await courseApi<Ticket>(`/api/courses/admin/lessons/${lessonId}/video`, { replace });
          if (ticket.tus) {
            try {
              localStorage.setItem(storeKey(lessonId, file), JSON.stringify(ticket));
            } catch {
              /* storage full/blocked: resume just won't be available */
            }
          }
        }
        onChangeRef.current();

        if (ticket.provider === "mock" || !ticket.tus) {
          for (const pct of [25, 60, 100]) {
            await new Promise((r) => setTimeout(r, 250));
            set(lessonId, { pct, phase: "uploading" });
          }
          set(lessonId, { phase: "finishing" });
          await courseApi(`/api/courses/admin/videos/${ticket.videoId}`, { status: "PROCESSING" }, "PATCH");
          set(lessonId, { phase: "done", pct: 100 });
          onChangeRef.current();
          return;
        }

        const tus = await import("tus-js-client");
        const t = ticket;
        const tusInfo = t.tus!;
        let reportedUploading = false;
        await new Promise<void>((resolve, reject) => {
          const upload = new tus.Upload(file, {
            endpoint: tusInfo.endpoint,
            retryDelays: [0, 3000, 10000, 30000],
            chunkSize: 50 * 1024 * 1024,
            headers: {
              AuthorizationSignature: tusInfo.signature,
              AuthorizationExpire: String(tusInfo.expire),
              VideoId: t.providerVideoId,
              LibraryId: String(t.libraryId),
              EnabledResolutions: tusInfo.enabledResolutions,
            },
            metadata: { filetype: file.type || "video/mp4", title: file.name },
            onProgress: (sent, total) => {
              set(lessonId, { pct: Math.floor((sent / total) * 100), phase: "uploading" });
              if (!reportedUploading) {
                reportedUploading = true;
                courseApi(`/api/courses/admin/videos/${t.videoId}`, { status: "UPLOADING" }, "PATCH").catch(() => undefined);
              }
            },
            onError: (err) => reject(err),
            onSuccess: () => resolve(),
          });
          abortRefs.current[lessonId] = () => upload.abort(true).catch(() => undefined);
          upload.findPreviousUploads().then((prev) => {
            if (prev.length) upload.resumeFromPreviousUpload(prev[0]);
            upload.start();
          });
        });
        set(lessonId, { phase: "finishing", pct: 100 });
        await courseApi(`/api/courses/admin/videos/${t.videoId}`, { status: "PROCESSING" }, "PATCH");
        try {
          localStorage.removeItem(storeKey(lessonId, file));
        } catch {
          /* ignore */
        }
        set(lessonId, { phase: "done" });
        onChangeRef.current();
      } catch (e) {
        set(lessonId, { phase: "error", error: e instanceof Error ? e.message.slice(0, 200) : "Upload failed." });
        onChangeRef.current();
      } finally {
        delete abortRefs.current[lessonId];
      }
    },
    [set]
  );

  const cancel = useCallback((lessonId: string) => {
    abortRefs.current[lessonId]?.();
    setUploads((u) => {
      const next = { ...u };
      delete next[lessonId];
      return next;
    });
  }, []);

  const clear = useCallback((lessonId: string) => {
    setUploads((u) => {
      const next = { ...u };
      delete next[lessonId];
      return next;
    });
  }, []);

  return { uploads, start, cancel, clear, active };
}
