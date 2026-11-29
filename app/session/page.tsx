import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { currentAccess } from "@/lib/live-command/access";
import { LoginForm } from "./_components/LoginForm";
import { AdminConferences } from "./_components/AdminConferences";

export default async function SessionHome() {
  const access = await currentAccess();
  if (!access) return <LoginForm />;
  const user = access.user;
  const committeeIds = [...new Set([...access.headOf, ...access.chairOf])];
  const [orgConfs, staffCommittees, delegateRows] = await Promise.all([
    db.lcConference.findMany({ where: { id: { in: [...access.organizerOf] } }, orderBy: { date: "desc" } }),
    db.lcCommittee.findMany({
      where: { id: { in: committeeIds } },
      include: { conference: { select: { title: true } } },
      orderBy: { name: "asc" },
    }),
    db.lcParticipant.findMany({
      where: { id: { in: access.participants.map((p) => p.id) } },
      include: { committee: true, conference: { select: { title: true, date: true } } },
    }),
  ]);

  // Single obvious destination → go straight there (typical for delegates).
  const destinations = orgConfs.length + staffCommittees.length + delegateRows.filter((d) => d.committee).length;
  if (!access.isAdmin && destinations === 1) {
    if (orgConfs.length) redirect(`/session/org/${orgConfs[0].id}`);
    if (staffCommittees.length) redirect(`/session/committee/${staffCommittees[0].id}`);
    const d = delegateRows.find((x) => x.committee);
    if (d && delegateRows.length === 1) redirect(`/session/committee/${d.committee!.id}`);
  }

  const nothing = !access.isAdmin && !orgConfs.length && !staffCommittees.length && !delegateRows.length;

  return (
    <div className="space-y-10">
      <div>
        <span className="section-label mb-3 block">Welcome</span>
        <h1 className="text-3xl text-white sm:text-4xl">Your workspaces</h1>
        <p className="mt-2 text-sm text-white/55">Signed in as {user.email}</p>
      </div>

      {nothing && (
        <div className="rounded-[20px] border border-white/[0.08] bg-[#111] p-6 text-sm text-white/70">
          Your account does not currently have any conference roles. If you expected access, contact the SMJMUN Organizer.
        </div>
      )}

      {access.isAdmin && <AdminConferences />}

      {orgConfs.length > 0 && (
        <section>
          <span className="section-label mb-3 block">Organizer</span>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {orgConfs.map((c) => (
              <Link key={c.id} href={`/session/org/${c.id}`} className="card-ds block p-5">
                <div className="text-[11px] uppercase tracking-[0.2em] text-[#BB8B57]">Organizer dashboard</div>
                <div className="mt-2 font-[family-name:var(--font-playfair)] text-xl font-bold text-white">{c.title}</div>
                <div className="mt-1 text-xs text-white/50">
                  {c.date ? new Date(c.date).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" }) : "Date TBA"}
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {staffCommittees.length > 0 && (
        <section>
          <span className="section-label mb-3 block">Committee staff</span>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {staffCommittees.map((c) => {
              const roles = [access.chairOf.has(c.id) && "Chairperson", access.headOf.has(c.id) && "Committee Head"].filter(Boolean);
              return (
                <Link key={c.id} href={`/session/committee/${c.id}`} className="card-ds block p-5">
                  <div className="text-[11px] uppercase tracking-[0.2em] text-[#BB8B57]">{roles.join(" · ")}</div>
                  <div className="mt-2 font-[family-name:var(--font-playfair)] text-xl font-bold text-white">{c.name}</div>
                  <div className="mt-1 text-xs text-white/50">{c.conference.title}</div>
                  {c.status === "IN_SESSION" && <div className="mt-3 text-xs font-semibold text-emerald-300">● In session</div>}
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {delegateRows.length > 0 && (
        <section>
          <span className="section-label mb-3 block">Delegate</span>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {delegateRows.map((d) =>
              d.committee ? (
                <Link key={d.id} href={`/session/committee/${d.committee.id}`} className="card-ds block p-5">
                  <div className="text-[11px] uppercase tracking-[0.2em] text-[#BB8B57]">Delegate portal</div>
                  <div className="mt-2 font-[family-name:var(--font-playfair)] text-xl font-bold text-white">
                    {d.portfolio ?? "Country to be assigned"}
                  </div>
                  <div className="mt-1 text-xs text-white/50">
                    {d.committee.name} · {d.conference.title}
                  </div>
                </Link>
              ) : (
                <div key={d.id} className="rounded-[20px] border border-dashed border-white/15 p-5">
                  <div className="text-[11px] uppercase tracking-[0.2em] text-white/45">Awaiting allocation</div>
                  <div className="mt-2 font-[family-name:var(--font-playfair)] text-xl font-bold text-white">{d.conference.title}</div>
                  <p className="mt-2 text-xs leading-relaxed text-white/50">
                    {d.eligibility === "REVIEW"
                      ? "Your registration is being reviewed by the Organizer."
                      : "Your registration is confirmed. The Organizer has not yet assigned your committee and country — check back soon."}
                  </p>
                </div>
              )
            )}
          </div>
        </section>
      )}
    </div>
  );
}
