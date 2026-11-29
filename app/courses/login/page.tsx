import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getLearner } from "@/lib/courses/auth";
import { googleEnabled } from "@/lib/courses/google";
import { CoursesLogin } from "./CoursesLogin";

export const metadata: Metadata = { title: "Sign in", robots: { index: false } };

type Props = { searchParams: Promise<{ next?: string; reason?: string }> };

function safeNext(next: string | undefined) {
  return next && next.startsWith("/courses") && !next.startsWith("//") ? next : "/courses/my";
}

export default async function LoginPage({ searchParams }: Props) {
  const { next, reason } = await searchParams;
  const learner = await getLearner();
  if (learner) redirect(safeNext(next));
  return <CoursesLogin next={safeNext(next)} reason={reason ?? null} google={googleEnabled()} />;
}
