import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { db } from "@/lib/db";
import { currentAccess, isOrganizer } from "@/lib/live-command/access";
import { OrganizerDashboard } from "./OrganizerDashboard";

export const metadata: Metadata = { title: "Organizer dashboard" };

export default async function OrganizerPage({ params }: { params: Promise<{ conferenceId: string }> }) {
  const { conferenceId } = await params;
  const access = await currentAccess();
  if (!access) redirect("/session");
  const user = access.user;
  if (!isOrganizer(access, conferenceId)) notFound();
  const conference = await db.lcConference.findUnique({ where: { id: conferenceId }, select: { id: true } });
  if (!conference) notFound();
  return <OrganizerDashboard conferenceId={conferenceId} isAdmin={access.isAdmin} me={user.email} />;
}
