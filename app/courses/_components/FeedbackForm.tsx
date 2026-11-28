"use client";

import { CheckCircle2, Star } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { courseApi, loginHref } from "./api";
import { Spinner } from "./ui";

const LABELS = ["", "Poor", "Fair", "Good", "Great", "Excellent"];

/** Star rating + note. Saved, emailed to the founder/owner, and shown in the Studio. */
export function FeedbackForm({
  courseId,
  lessonId,
  lessonTitle,
  signedIn,
}: {
  courseId: string;
  lessonId: string | null;
  lessonTitle?: string;
  signedIn: boolean;
}) {
  const [rating, setRating] = useState(0);
  const [hover, setHover] = useState(0);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await courseApi("/api/courses/feedback", { courseId, lessonId, rating, message });
      setSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send your feedback.");
    } finally {
      setBusy(false);
    }
  }

  if (!signedIn) {
    return (
      <a href={loginHref()} className="block rounded-[18px] border border-dashed border-line-2 p-5 text-sm text-ink/70 transition hover:border-[#BB8B57]/60 hover:text-ink">
        Sign in to rate this course and send feedback.
      </a>
    );
  }

  if (sent) {
    return (
      <div className="rounded-[20px] border border-emerald-400/20 bg-emerald-400/[0.05] p-6 text-center">
        <CheckCircle2 className="mx-auto size-8 text-emerald-700" />
        <h3 className="mt-3 text-xl text-ink">Thank you!</h3>
        <p className="mt-1 text-sm text-ink/70">Your feedback went straight to the SMJMUN team. We read every note.</p>
        <button
          onClick={() => {
            setSent(false);
            setRating(0);
            setMessage("");
          }}
          className="mt-4 text-[13px] font-medium text-[#8a6238] hover:text-ink"
        >
          Send more feedback
        </button>
      </div>
    );
  }

  const shown = hover || rating;
  return (
    <form onSubmit={submit} className="rounded-[20px] border border-line bg-[linear-gradient(150deg,rgba(187,139,87,0.08),rgba(255,253,249,0.9)_55%)] p-5 sm:p-6">
      <h3 className="text-xl text-ink">How was {lessonTitle ? "this lesson" : "the course"}?</h3>
      <p className="mt-1 text-sm text-ink/65">Your rating and note go to the SMJMUN team, who use them to improve the course.</p>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <div className="flex gap-1" onMouseLeave={() => setHover(0)} role="radiogroup" aria-label="Rating">
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={rating === n}
              aria-label={`${n} star${n === 1 ? "" : "s"}: ${LABELS[n]}`}
              onMouseEnter={() => setHover(n)}
              onClick={() => setRating(n)}
              className="rounded-md p-0.5 transition hover:scale-110"
            >
              <Star className={cn("size-8 transition", n <= shown ? "fill-[#BB8B57] text-[#a57541] drop-shadow-[0_0_10px_rgba(187,139,87,0.55)]" : "text-ink/40")} />
            </button>
          ))}
        </div>
        <span className={cn("text-sm font-medium transition", shown ? "text-[#8a6238]" : "text-ink/50")}>{shown ? LABELS[shown] : "Tap a star"}</span>
      </div>

      <label className="mt-5 block">
        <span className="mb-1.5 block text-xs font-medium text-ink/76">What worked well, and what could be better?</span>
        <textarea
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          maxLength={3000}
          rows={4}
          placeholder="e.g. The caucusing examples were really clear. More practice speeches would help."
          className="w-full resize-y rounded-[14px] border border-line bg-paper px-3.5 py-2.5 text-sm text-ink outline-none transition placeholder:text-ink/45 focus:border-[#BB8B57]/70 focus:ring-2 focus:ring-[#BB8B57]/20"
        />
      </label>
      {error && (
        <p className="mt-2 text-sm text-red-700" role="alert">
          {error}
        </p>
      )}
      <div className="mt-4 flex items-center justify-end">
        <button
          type="submit"
          disabled={busy || rating === 0 || message.trim().length < 3}
          className="inline-flex h-10 items-center gap-2 rounded-[14px] bg-[#83090E] px-5 text-sm font-medium text-white transition hover:bg-[#9a0b11] disabled:opacity-40"
        >
          {busy && <Spinner />} Send feedback
        </button>
      </div>
    </form>
  );
}
