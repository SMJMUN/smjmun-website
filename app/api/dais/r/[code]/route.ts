import { route } from "@/lib/live-command/http";
import { counts, presentSeats } from "@/lib/dais/derive";
import { loadRoom } from "@/lib/dais/server";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ code: string }> };

/** Public summary for the join screen ("Session found"). */
export const GET = route<Ctx>(async (_req, ctx) => {
  const { code } = await ctx.params;
  const room = await loadRoom(code);
  const s = room.state;
  const joinedSeats = new Set(Object.values(s.members).filter((m) => m.kind === "delegate" && m.status !== "out").map((m) => m.seat));
  return {
    code: room.code,
    phase: s.phase,
    committee: s.committee,
    chairs: s.chairs,
    moderator: s.moderator,
    counts: counts(s),
    flags: presentSeats(s).slice(0, 10).map((x) => ({ name: x.name, iso: x.iso })),
    seats: s.seats.map((x) => ({ id: x.id, name: x.name, iso: x.iso, observer: x.observer, joined: joinedSeats.has(x.id), person: x.person ?? null })),
    approval: !s.settings.access.noApproval,
  };
});
