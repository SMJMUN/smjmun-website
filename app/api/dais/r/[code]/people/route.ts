import { db } from "@/lib/db";
import { forbidden, route } from "@/lib/live-command/http";
import { presence, roomVersion, tokenFrom, verifyToken } from "@/lib/dais/server";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ code: string }> };

/** Who is connected right now, plus the chair code (chairs only). */
export const GET = route<Ctx>(async (request, ctx) => {
  const { code } = await ctx.params;
  const head = await roomVersion(code);
  const p = verifyToken(tokenFrom(request), head.id);
  if (p.k !== "chair") throw forbidden();
  const [people, room] = await Promise.all([
    presence(head.id),
    db.daisRoom.findUnique({ where: { id: head.id }, select: { chairPassword: true } }),
  ]);
  return { people, chairPassword: room?.chairPassword ?? null };
});
