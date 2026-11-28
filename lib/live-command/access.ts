import type { LcCommittee, LcParticipant, LcUser } from "@prisma/client";
import { db } from "@/lib/db";
import { currentTokenHash, isAdminEmail, userForTokenHash } from "./auth";
import { forbidden, notFound, unauthorized } from "./http";

export type CommitteeRole = "ORGANIZER" | "COMMITTEE_HEAD" | "CHAIRPERSON" | "DELEGATE";

export interface UserAccess {
  user: LcUser;
  isAdmin: boolean;
  organizerOf: Set<string>; // LcConference ids
  headOf: Set<string>; // LcCommittee ids
  chairOf: Set<string>; // LcCommittee ids
  participants: LcParticipant[]; // non-excluded participant records for this email
}

export async function loadAccess(user: LcUser): Promise<UserAccess> {
  const [assignments, participants] = await Promise.all([
    db.lcStaffAssignment.findMany({ where: { email: user.email } }),
    db.lcParticipant.findMany({
      where: { email: user.email, eligibility: { not: "EXCLUDED" } },
    }),
  ]);
  const access: UserAccess = {
    user,
    isAdmin: isAdminEmail(user.email),
    organizerOf: new Set(),
    headOf: new Set(),
    chairOf: new Set(),
    participants,
  };
  for (const a of assignments) {
    if (a.role === "ORGANIZER") access.organizerOf.add(a.conferenceId);
    else if (a.role === "COMMITTEE_HEAD" && a.committeeId) access.headOf.add(a.committeeId);
    else if (a.role === "CHAIRPERSON" && a.committeeId) access.chairOf.add(a.committeeId);
  }
  return access;
}

// ─── Short-lived access cache ─────────────────────────────────────
// Every live poll needs the viewer's roles. Re-reading the session, user,
// staff assignments and participant records on each poll costs 2+ round
// trips; cache them per session token for a few seconds. Writes that
// change roles call invalidateAccessCache(). All mutations re-check the
// database inside their own transaction, so a stale cache can never
// authorise a write that the database state would reject.
const ACCESS_TTL_MS = 8000;
const accessCache = new Map<string, { at: number; access: UserAccess }>();

export function invalidateAccessCache(tokenHash?: string) {
  if (tokenHash) accessCache.delete(tokenHash);
  else accessCache.clear();
}

/** Signed-in user's access for this request (cached briefly), or null. */
export async function currentAccess(): Promise<UserAccess | null> {
  const hash = await currentTokenHash();
  if (!hash) return null;
  const hit = accessCache.get(hash);
  if (hit && Date.now() - hit.at < ACCESS_TTL_MS) return hit.access;
  const user = await userForTokenHash(hash);
  if (!user) {
    accessCache.delete(hash);
    return null;
  }
  const access = await loadAccess(user);
  if (accessCache.size > 1000) accessCache.clear();
  accessCache.set(hash, { at: Date.now(), access });
  return access;
}

export async function requireAccess(): Promise<UserAccess> {
  const a = await currentAccess();
  if (!a) throw unauthorized();
  return a;
}

export const isOrganizer = (a: UserAccess, conferenceId: string) =>
  a.isAdmin || a.organizerOf.has(conferenceId);

export async function requireAdmin(): Promise<UserAccess> {
  const a = await requireAccess();
  if (!a.isAdmin) throw forbidden("Only the SMJMUN platform administrator can do this.");
  return a;
}

export async function requireOrganizer(conferenceId: string): Promise<UserAccess> {
  const a = await requireAccess();
  if (!isOrganizer(a, conferenceId)) {
    throw forbidden("Organizer access is required for this conference.");
  }
  return a;
}

export interface CommitteeContext {
  access: UserAccess;
  committee: LcCommittee;
  roles: Set<CommitteeRole>;
  /** Delegate record when the viewer is a delegate of this committee. */
  delegate: LcParticipant | null;
  /** Organizer or Chairperson: may operate live proceedings. */
  canControl: boolean;
  /** Any staff role on the committee (organizer / head / chair). */
  isStaff: boolean;
  /** May allocate / reassign (organizer only). */
  canAllocate: boolean;
}

export function committeeRolesFor(a: UserAccess, committee: LcCommittee) {
  const roles = new Set<CommitteeRole>();
  if (isOrganizer(a, committee.conferenceId)) roles.add("ORGANIZER");
  if (a.headOf.has(committee.id)) roles.add("COMMITTEE_HEAD");
  if (a.chairOf.has(committee.id)) roles.add("CHAIRPERSON");
  const delegate =
    a.participants.find(
      (p) => p.committeeId === committee.id && p.eligibility !== "EXCLUDED"
    ) ?? null;
  if (delegate) roles.add("DELEGATE");
  return { roles, delegate };
}

/**
 * Resolve the viewer's relationship to a committee. Throws 404 when the
 * viewer has no relationship at all (does not reveal existence).
 */
export async function requireCommittee(
  committeeId: string,
  need: "view" | "staff" | "control" | "delegate" = "view"
): Promise<CommitteeContext> {
  const access = await requireAccess();
  const committee = await db.lcCommittee.findUnique({ where: { id: committeeId } });
  if (!committee) throw notFound("Committee");
  const { roles, delegate } = committeeRolesFor(access, committee);
  if (roles.size === 0) throw notFound("Committee");

  const isStaff =
    roles.has("ORGANIZER") || roles.has("COMMITTEE_HEAD") || roles.has("CHAIRPERSON");
  const canControl = roles.has("ORGANIZER") || roles.has("CHAIRPERSON");
  const ctx: CommitteeContext = {
    access,
    committee,
    roles,
    delegate,
    canControl,
    isStaff,
    canAllocate: roles.has("ORGANIZER"),
  };

  if (need === "staff" && !isStaff) throw forbidden("Committee staff access required.");
  if (need === "control" && !canControl) {
    throw forbidden("Only the committee Chairperson (or an Organizer) can do this.");
  }
  if (need === "delegate" && !delegate) {
    throw forbidden("Only delegates of this committee can do this.");
  }
  return ctx;
}
