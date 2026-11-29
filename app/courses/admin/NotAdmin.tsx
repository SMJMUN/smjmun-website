export function NotAdmin({ email }: { email: string }) {
  return (
    <div className="mx-auto max-w-lg rounded-[20px] border border-line bg-paper p-6 text-sm text-ink/76">
      <h1 className="mb-2 text-2xl text-ink">Admin access required</h1>
      You&apos;re signed in as <b className="text-ink">{email}</b>, which isn&apos;t a course admin. Course admins are set in the
      <code className="mx-1 rounded bg-ink/[0.07] px-1.5 py-0.5 text-xs">COURSE_ADMIN_EMAILS</code> environment variable.
    </div>
  );
}
