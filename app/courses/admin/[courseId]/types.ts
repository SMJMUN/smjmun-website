import type { adminCourseDetail } from "@/lib/courses/admin-data";

export type CourseDetail = NonNullable<Awaited<ReturnType<typeof adminCourseDetail>>>;
export type AdminLesson = CourseDetail["lessons"][number];
export type AdminVideo = NonNullable<AdminLesson["video"]>;
export type AdminPlan = CourseDetail["plans"][number];
