import { db } from "@/lib/db";
import { forbidden, notFound, unauthorized } from "@/lib/live-command/http";
import { loadRoom, tokenFrom, verifyToken, type RoomRow } from "./server";

/** The room, once the request carries a chair's (or the Secretariat General's) token. */
export async function chairRoom(request: Request, code: string): Promise<RoomRow> {
  const room = await loadRoom(code).catch(() => { throw notFound("Session"); });
  const p = verifyToken(tokenFrom(request), room.id);
  if (p.k !== "chair") throw forbidden("Only a chair's console can do this.");
  if (p.o !== 1) {
    const m = await db.$queryRaw<{ status: string | null }[]>`
      SELECT state->'members'->${p.m}->>'status' AS status FROM "DaisRoom" WHERE id = ${room.id}`;
    if (m[0]?.status === "out") throw unauthorized();
  }
  return room;
}
