/** Course admins come from COURSE_ADMIN_EMAILS (comma/space separated). */
export function courseAdminEmails(): Set<string> {
  return new Set(
    (process.env.COURSE_ADMIN_EMAILS ?? "")
      .split(/[,;\s]+/)
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean)
  );
}

export const isCourseAdminEmail = (email: string) => courseAdminEmails().has(email.trim().toLowerCase());
