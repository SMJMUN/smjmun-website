import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { db } from "@/lib/db";
import { committeeRolesFor, currentAccess } from "@/lib/live-command/access";
import { CommitteeWorkspace } from "./CommitteeWorkspace";

export const metadata: Metadata = { title: "Committee" };

export default async function CommitteePage({ params }: { params: Promise<{ committeeId: string }> }) {
  const { committeeId } = await params;
  const [access, committee] = await Promise.all([
    currentAccess(),
    db.lcCommittee.findUnique({ where: { id: committeeId } }),
  ]);
  if (!access) redirect("/session");
  if (!committee) notFound();
  const { roles } = committeeRolesFor(access, committee);
  if (roles.size === 0) notFound();
  return <CommitteeWorkspace committeeId={committeeId} />;
}
