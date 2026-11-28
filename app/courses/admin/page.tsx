import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getLearner } from "@/lib/courses/auth";
import { isCourseAdminEmail } from "@/lib/courses/admin";
import { adminCourseList } from "@/lib/courses/admin-data";
import { AdminCourseList } from "./AdminCourseList";
import { NotAdmin } from "./NotAdmin";

export const metadata: Metadata = { title: "Course admin", robots: { index: false } };

export default async function CourseAdminHome() {
  const learner = await getLearner();
  if (!learner) redirect("/courses/login?next=/courses/admin");
  if (!isCourseAdminEmail(learner.email)) return <NotAdmin email={learner.email} />;
  const courses = await adminCourseList();
  return <AdminCourseList initial={courses} />;
}
