import { db } from "@/lib/db";
import { route } from "@/lib/live-command/http";
import { requireOrganizer } from "@/lib/dais/server";

export const dynamic = "force-dynamic";

/** SMJMUN Live Command committees this organizer can import delegations from. */
export const GET = route(async () => {
  const a = await requireOrganizer();
  const where = a.isAdmin
    ? {}
    : {
        OR: [
          { conferenceId: { in: [...a.organizerOf] } },
          { id: { in: [...a.headOf, ...a.chairOf] } },
        ],
      };
  const committees = await db.lcCommittee.findMany({
    where,
    orderBy: [{ conferenceId: "asc" }, { sortOrder: "asc" }],
    take: 300,
    select: {
      id: true, name: true, abbreviation: true, agenda: true,
      conference: { select: { title: true } },
      _count: { select: { participants: true } },
    },
  });
  return {
    committees: committees.map((c) => ({
      id: c.id, name: c.name, abbreviation: c.abbreviation, agenda: c.agenda, conference: c.conference.title, delegates: c._count.participants,
    })),
  };
});
