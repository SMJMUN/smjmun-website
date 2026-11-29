import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getLearner } from "@/lib/courses/auth";
import { isCourseAdminEmail } from "@/lib/courses/admin";
import { adminCourseDetail } from "@/lib/courses/admin-data";
import { NotAdmin } from "../NotAdmin";
import { CourseEditor } from "./CourseEditor";

export const metadata: Metadata = { title: "Edit course", robots: { index: false } };

type Props = { params: Promise<{ courseId: string }>; searchParams: Promise<{ new?: string }> };

export default async function CourseEditorPage({ params, searchParams }: Props) {
  const { courseId } = await params;
  const isNew = (await searchParams).new === "1";
  const learner = await getLearner();
  if (!learner) redirect(`/courses/login?next=${encodeURIComponent(`/courses/admin/${courseId}`)}`);
  if (!isCourseAdminEmail(learner.email)) return <NotAdmin email={learner.email} />;
  const detail = await adminCourseDetail(courseId);
  if (!detail) notFound();
  return <CourseEditor initial={detail} isNew={isNew} />;
}
