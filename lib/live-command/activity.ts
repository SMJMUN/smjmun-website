import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";

type Tx = Prisma.TransactionClient;

export async function logActivity(
  input: {
    conferenceId: string;
    committeeId?: string | null;
    actor: string;
    type: string;
    message: string;
  },
  client: Tx | typeof db = db
) {
  await client.lcActivity.create({
    data: {
      conferenceId: input.conferenceId,
      committeeId: input.committeeId ?? null,
      actor: input.actor,
      type: input.type,
      message: input.message.slice(0, 1000),
    },
  });
}

/** Increment a committee's live version so polling clients refresh. */
export async function bumpLive(committeeId: string, client: Tx | typeof db = db) {
  await client.lcCommittee.update({
    where: { id: committeeId },
    data: { liveVersion: { increment: 1 } },
  });
}
