/**
 * Single-statement fast paths for the most frequent live actions.
 *
 * Each function performs validation, the write, the live-version bump and
 * (where relevant) the audit log in ONE SQL statement — one network round
 * trip — instead of an interactive transaction with 5–10 round trips.
 * The committee row is locked (UPDATE … / FOR UPDATE) inside the statement,
 * so concurrent clicks are still serialised safely.
 *
 * Validation results are returned as flags and turned into the same
 * user-facing errors the transactional code path produces.
 */
import { randomUUID } from "crypto";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { badRequest, conflict, forbidden, notFound } from "./http";

const NOW = Prisma.sql`(now() AT TIME ZONE 'UTC')`;
const ADJOURNED = () =>
  conflict("This committee is adjourned. An Organizer can reopen it from committee settings.");

type List = "GSL" | "CAUCUS";

/** Accept (→ end of queue) or decline a speaking request. */
export async function fastReviewRequest(committeeId: string, entryId: string, accept: boolean) {
  const [r] = await db.$queryRaw<{ b: number; u: number }[]>`
    WITH b AS (
      UPDATE "LcCommittee" SET "liveVersion" = "liveVersion" + 1
       WHERE id = ${committeeId} AND status <> 'ADJOURNED'
      RETURNING id, "activeCaucusId"
    ), u AS (
      UPDATE "LcSpeakerEntry" e
         SET status = ${accept ? "QUEUED" : "DECLINED"}::"LcSpeakerStatus",
             position = CASE WHEN ${accept}::boolean THEN (
               SELECT COALESCE(max(x.position), 0) + 1 FROM "LcSpeakerEntry" x
                WHERE x."committeeId" = e."committeeId" AND x."caucusId" IS NOT DISTINCT FROM e."caucusId"
             ) ELSE e.position END
        FROM b
       WHERE e.id = ${entryId} AND e."committeeId" = b.id AND e.status = 'REQUESTED'
         AND (NOT ${accept}::boolean OR e."caucusId" IS NULL OR e."caucusId" = b."activeCaucusId")
      RETURNING e.id
    )
    SELECT (SELECT count(*) FROM b)::int AS b, (SELECT count(*) FROM u)::int AS u`;
  if (!r.b) throw ADJOURNED();
  if (!r.u) throw notFound("Speaking request");
}

/** Remove a queued / requested entry (chair). */
export async function fastRemoveSpeaker(committeeId: string, entryId: string) {
  const [r] = await db.$queryRaw<{ b: number; u: number }[]>`
    WITH b AS (
      UPDATE "LcCommittee" SET "liveVersion" = "liveVersion" + 1
       WHERE id = ${committeeId} AND status <> 'ADJOURNED' RETURNING id
    ), u AS (
      UPDATE "LcSpeakerEntry" e SET status = 'REMOVED' FROM b
       WHERE e.id = ${entryId} AND e."committeeId" = b.id AND e.status IN ('QUEUED', 'REQUESTED')
      RETURNING e.id
    )
    SELECT (SELECT count(*) FROM b)::int AS b, (SELECT count(*) FROM u)::int AS u`;
  if (!r.b) throw ADJOURNED();
  if (!r.u) throw conflict("Only queued speakers can be removed.");
}

/**
 * Add a delegate to the GSL or the active moderated caucus list.
 * `status` QUEUED (chair adds) or REQUESTED (delegate asks).
 */
export async function fastAddSpeaker(opts: {
  committeeId: string;
  participantId: string;
  list: List;
  status: "QUEUED" | "REQUESTED";
  note?: string | null;
  byDelegate: boolean;
}) {
  const { committeeId, participantId, list, status, byDelegate } = opts;
  const note = opts.note?.trim() || null;
  const [r] = await db.$queryRaw<
    {
      b: number; session: boolean; suspended: boolean; member: boolean; category: string | null;
      label: string | null; dup: string | null; caucus: boolean; moderated: boolean; inserted: number;
    }[]
  >`
    WITH b AS (
      UPDATE "LcCommittee" SET "liveVersion" = "liveVersion" + 1
       WHERE id = ${committeeId} AND status <> 'ADJOURNED'
      RETURNING id, "currentSessionId", "activeCaucusId", "liveMode"
    ), cz AS (
      SELECT z.id, z.moderated FROM "LcCaucus" z JOIN b ON z.id = b."activeCaucusId"
    ), lst AS (
      SELECT CASE WHEN ${list} = 'CAUCUS' THEN (SELECT id FROM cz WHERE moderated) ELSE NULL END AS cid
    ), p AS (
      SELECT id, category::text AS category, COALESCE(portfolio, "firstName" || ' ' || "lastName") AS label
        FROM "LcParticipant"
       WHERE id = ${participantId} AND "committeeId" = ${committeeId} AND eligibility <> 'EXCLUDED'
    ), dup AS (
      SELECT e.status::text AS status FROM "LcSpeakerEntry" e, lst
       WHERE e."committeeId" = ${committeeId} AND e."caucusId" IS NOT DISTINCT FROM lst.cid
         AND e."participantId" = ${participantId} AND e.status IN ('REQUESTED', 'QUEUED', 'SPEAKING')
       LIMIT 1
    ), ok AS (
      SELECT (
        EXISTS (SELECT 1 FROM b WHERE "currentSessionId" IS NOT NULL)
        AND NOT (${byDelegate}::boolean AND EXISTS (SELECT 1 FROM b WHERE "liveMode" = 'SUSPENDED'))
        AND EXISTS (SELECT 1 FROM p WHERE category <> 'PRESS')
        AND NOT EXISTS (SELECT 1 FROM dup)
        AND (${list} <> 'CAUCUS' OR EXISTS (SELECT 1 FROM cz WHERE moderated))
      ) AS go
    ), ins AS (
      INSERT INTO "LcSpeakerEntry" (id, "committeeId", "caucusId", "participantId", status, position, "requestNote", "createdAt")
      SELECT ${randomUUID()}, ${committeeId}, lst.cid, ${participantId}, ${status}::"LcSpeakerStatus",
             COALESCE((SELECT max(x.position) FROM "LcSpeakerEntry" x
                        WHERE x."committeeId" = ${committeeId} AND x."caucusId" IS NOT DISTINCT FROM lst.cid), 0) + 1,
             ${note}, ${NOW}
        FROM lst, ok WHERE ok.go
      RETURNING 1
    )
    SELECT (SELECT count(*) FROM b)::int AS b,
           EXISTS (SELECT 1 FROM b WHERE "currentSessionId" IS NOT NULL) AS session,
           EXISTS (SELECT 1 FROM b WHERE "liveMode" = 'SUSPENDED') AS suspended,
           EXISTS (SELECT 1 FROM p) AS member,
           (SELECT category FROM p) AS category,
           (SELECT label FROM p) AS label,
           (SELECT status FROM dup) AS dup,
           EXISTS (SELECT 1 FROM cz) AS caucus,
           EXISTS (SELECT 1 FROM cz WHERE moderated) AS moderated,
           (SELECT count(*) FROM ins)::int AS inserted`;

  if (!r.b) throw ADJOURNED();
  if (!r.session) throw conflict("Start a committee session first.");
  if (byDelegate && r.suspended) throw conflict("The committee is suspended.");
  if (!r.member) throw byDelegate ? forbidden("You are no longer allocated to this committee.") : notFound("Delegate in this committee");
  if (r.category === "PRESS") {
    throw byDelegate
      ? forbidden("Press participants observe proceedings and cannot take part in debate or voting.")
      : badRequest("Press participants cannot be added to speakers' lists.");
  }
  if (list === "CAUCUS" && !r.caucus) throw conflict("There is no active caucus.");
  if (list === "CAUCUS" && !r.moderated) throw conflict("Unmoderated caucuses do not have a speakers' list.");
  if (r.dup) {
    throw conflict(
      `${r.label} is already ${r.dup === "REQUESTED" ? "requesting to speak" : r.dup === "SPEAKING" ? "speaking" : "on the list"}.`
    );
  }
  if (!r.inserted) throw conflict("Could not add to the speakers' list. Please try again.");
}

/** Close the current speech and give the floor to the next queued speaker. */
export async function fastNextSpeaker(committeeId: string, list: List, actor: string) {
  const [r] = await db.$queryRaw<
    { b: number; session: boolean; voting: boolean; has_caucus: boolean; moderated: boolean; go: boolean; next_label: string | null }[]
  >`
    WITH b AS (
      UPDATE "LcCommittee" c SET "liveVersion" = c."liveVersion" + 1,
             "liveMode" = CASE
               WHEN ${list} = 'GSL' AND c."currentSessionId" IS NOT NULL AND c."activeVoteId" IS NULL
                    AND c."activeCaucusId" IS NULL
                    AND EXISTS (SELECT 1 FROM "LcSpeakerEntry" q WHERE q."committeeId" = c.id AND q."caucusId" IS NULL AND q.status = 'QUEUED')
               THEN 'GSL'::"LcLiveMode" ELSE c."liveMode" END
       WHERE c.id = ${committeeId} AND c.status <> 'ADJOURNED'
      RETURNING c.id, c."conferenceId", c."currentSessionId", c."activeCaucusId", c."activeVoteId", c."defaultSpeakingTimeSec"
    ), cz AS (
      SELECT z.id, z.moderated, z."speakingTimeSec" FROM "LcCaucus" z JOIN b ON z.id = b."activeCaucusId"
    ), v AS (
      SELECT EXISTS (SELECT 1 FROM b WHERE "currentSessionId" IS NOT NULL) AS session,
             EXISTS (SELECT 1 FROM b WHERE "activeVoteId" IS NOT NULL) AS voting,
             EXISTS (SELECT 1 FROM cz) AS has_caucus,
             EXISTS (SELECT 1 FROM cz WHERE moderated) AS moderated
    ), ok AS (
      SELECT (v.session AND NOT v.voting AND CASE WHEN ${list} = 'CAUCUS' THEN v.moderated ELSE NOT v.has_caucus END) AS go FROM v
    ), lst AS (
      SELECT CASE WHEN ${list} = 'CAUCUS' THEN (SELECT id FROM cz) ELSE NULL END AS cid,
             CASE WHEN ${list} = 'CAUCUS' THEN COALESCE((SELECT "speakingTimeSec" FROM cz), (SELECT "defaultSpeakingTimeSec" FROM b))
                  ELSE (SELECT "defaultSpeakingTimeSec" FROM b) END AS secs
    ), fin AS (
      UPDATE "LcSpeakerEntry" e
         SET status = 'SPOKEN', "endedAt" = ${NOW},
             "durationSec" = CASE WHEN e."startedAt" IS NULL THEN NULL ELSE round(extract(epoch FROM (${NOW} - e."startedAt")))::int END
        FROM lst, ok
       WHERE ok.go AND e."committeeId" = ${committeeId} AND e."caucusId" IS NOT DISTINCT FROM lst.cid AND e.status = 'SPEAKING'
      RETURNING e."participantId"
    ), nx AS (
      UPDATE "LcSpeakerEntry" e SET status = 'SPEAKING', "startedAt" = ${NOW}
        FROM ok
       WHERE ok.go AND e.id = (
         SELECT x.id FROM "LcSpeakerEntry" x, lst
          WHERE x."committeeId" = ${committeeId} AND x."caucusId" IS NOT DISTINCT FROM lst.cid AND x.status = 'QUEUED'
          ORDER BY x.position, x."createdAt" LIMIT 1)
      RETURNING e."participantId"
    ), who AS (
      SELECT p.id, COALESCE(p.portfolio, p."firstName" || ' ' || p."lastName") AS label
        FROM "LcParticipant" p
       WHERE p.id IN (SELECT "participantId" FROM fin UNION SELECT "participantId" FROM nx)
    ), tm AS (
      INSERT INTO "LcTimer" (id, "committeeId", kind, label, "durationMs", "accumulatedMs", "startedAt")
      SELECT ${randomUUID()}, ${committeeId}, 'SPEAKER',
             (SELECT label FROM who WHERE id = (SELECT "participantId" FROM nx)),
             lst.secs * 1000, 0,
             CASE WHEN EXISTS (SELECT 1 FROM nx) THEN ${NOW} ELSE NULL END
        FROM lst, ok WHERE ok.go
      ON CONFLICT ("committeeId", kind) DO UPDATE
         SET label = EXCLUDED.label, "durationMs" = EXCLUDED."durationMs", "accumulatedMs" = 0, "startedAt" = EXCLUDED."startedAt"
      RETURNING 1
    ), lg AS (
      INSERT INTO "LcActivity" (id, "conferenceId", "committeeId", actor, type, message, "createdAt")
      SELECT gen_random_uuid()::text, b."conferenceId", ${committeeId}, ${actor}, 'SPEAKER_DONE',
             who.label || ' finished speaking (' || CASE WHEN ${list} = 'GSL' THEN 'GSL' ELSE 'moderated caucus' END || ')', ${NOW}
        FROM b JOIN fin ON true JOIN who ON who.id = fin."participantId"
      RETURNING 1
    )
    SELECT (SELECT count(*) FROM b)::int AS b, v.session, v.voting, v.has_caucus, v.moderated, ok.go,
           (SELECT label FROM who WHERE id = (SELECT "participantId" FROM nx)) AS next_label,
           (SELECT count(*) FROM tm)::int AS tm, (SELECT count(*) FROM lg)::int AS lg
      FROM v, ok`;

  if (!r.b) throw ADJOURNED();
  if (!r.session) throw conflict("Start a committee session first.");
  if (r.voting) throw conflict("A vote is in progress.");
  if (list === "CAUCUS" && !r.has_caucus) throw conflict("There is no active caucus.");
  if (list === "CAUCUS" && !r.moderated) throw conflict("Unmoderated caucuses have no speakers.");
  if (list === "GSL" && r.has_caucus) throw conflict("End the caucus before returning to the General Speakers' List.");
  return { ok: true as const, message: r.next_label ? `${r.next_label} has the floor.` : "The speakers' list is empty." };
}

/** End the current speech without calling the next speaker; pauses the speaker clock. */
export async function fastEndSpeaker(committeeId: string, list: List, actor: string) {
  const [r] = await db.$queryRaw<{ b: number }[]>`
    WITH b AS (
      UPDATE "LcCommittee" SET "liveVersion" = "liveVersion" + 1
       WHERE id = ${committeeId} AND status <> 'ADJOURNED'
      RETURNING id, "conferenceId", "activeCaucusId"
    ), lst AS (
      SELECT CASE WHEN ${list} = 'CAUCUS' THEN (SELECT "activeCaucusId" FROM b) ELSE NULL END AS cid
    ), fin AS (
      UPDATE "LcSpeakerEntry" e
         SET status = 'SPOKEN', "endedAt" = ${NOW},
             "durationSec" = CASE WHEN e."startedAt" IS NULL THEN NULL ELSE round(extract(epoch FROM (${NOW} - e."startedAt")))::int END
        FROM lst
       WHERE EXISTS (SELECT 1 FROM b) AND e."committeeId" = ${committeeId}
         AND e."caucusId" IS NOT DISTINCT FROM lst.cid AND e.status = 'SPEAKING'
      RETURNING e."participantId"
    ), tp AS (
      UPDATE "LcTimer"
         SET "accumulatedMs" = "accumulatedMs" + round(extract(epoch FROM (${NOW} - "startedAt")) * 1000)::int, "startedAt" = NULL
       WHERE "committeeId" = ${committeeId} AND kind = 'SPEAKER' AND "startedAt" IS NOT NULL AND EXISTS (SELECT 1 FROM b)
      RETURNING 1
    ), lg AS (
      INSERT INTO "LcActivity" (id, "conferenceId", "committeeId", actor, type, message, "createdAt")
      SELECT gen_random_uuid()::text, b."conferenceId", ${committeeId}, ${actor}, 'SPEAKER_DONE',
             COALESCE(p.portfolio, p."firstName" || ' ' || p."lastName") || ' finished speaking', ${NOW}
        FROM b JOIN fin ON true JOIN "LcParticipant" p ON p.id = fin."participantId"
      RETURNING 1
    )
    SELECT (SELECT count(*) FROM b)::int AS b, (SELECT count(*) FROM tp)::int AS tp, (SELECT count(*) FROM lg)::int AS lg`;
  if (!r.b) throw ADJOURNED();
  return { ok: true as const };
}

/** Delegate withdraws their own request / queue entry. */
export async function fastWithdrawSpeak(committeeId: string, participantId: string, entryId: string) {
  const [r] = await db.$queryRaw<{ u: number }[]>`
    WITH u AS (
      UPDATE "LcSpeakerEntry" SET status = 'REMOVED'
       WHERE id = ${entryId} AND "committeeId" = ${committeeId} AND "participantId" = ${participantId}
         AND status IN ('REQUESTED', 'QUEUED')
      RETURNING 1
    ), b AS (
      UPDATE "LcCommittee" SET "liveVersion" = "liveVersion" + 1
       WHERE id = ${committeeId} AND EXISTS (SELECT 1 FROM u) RETURNING 1
    )
    SELECT (SELECT count(*) FROM u)::int AS u, (SELECT count(*) FROM b)::int AS b`;
  if (!r.u) throw notFound("Your speaking request");
}

/**
 * Cast (or change, or clear with choice=null) a ballot. Used by delegates
 * for themselves and by the Chair recording placard votes.
 * The committee row is locked FOR UPDATE and re-checked, so a ballot can
 * never land after the Chair has closed the vote.
 */
export async function fastBallot(opts: {
  committeeId: string;
  participantId: string;
  choice: "YES" | "NO" | "ABSTAIN" | null;
  actor: string;
  byDelegate: boolean;
}) {
  const { committeeId, participantId, choice, actor, byDelegate } = opts;
  const [r] = await db.$queryRaw<
    { vote: boolean; eligible: boolean; member: boolean; press: boolean; abstain_ok: boolean; pv: boolean; wrote: number }[]
  >`
    WITH c AS (
      SELECT id, "activeVoteId", "currentSessionId" FROM "LcCommittee" WHERE id = ${committeeId} FOR UPDATE
    ), v AS (
      SELECT x.id, x."eligibleIds", x."allowAbstain" FROM "LcVote" x JOIN c ON x.id = c."activeVoteId" WHERE x.status = 'OPEN'
    ), me AS (
      SELECT id, category::text AS category FROM "LcParticipant"
       WHERE id = ${participantId} AND "committeeId" = ${committeeId} AND eligibility <> 'EXCLUDED'
    ), att AS (
      SELECT a.status::text AS status FROM "LcAttendance" a JOIN c ON a."sessionId" = c."currentSessionId"
       WHERE a."participantId" = ${participantId}
    ), f AS (
      SELECT EXISTS (SELECT 1 FROM v) AS vote,
             EXISTS (SELECT 1 FROM v WHERE ${participantId} = ANY ("eligibleIds")) AS eligible,
             EXISTS (SELECT 1 FROM me) AS member,
             EXISTS (SELECT 1 FROM me WHERE category = 'PRESS') AS press,
             EXISTS (SELECT 1 FROM v WHERE "allowAbstain") AS abstain_ok,
             EXISTS (SELECT 1 FROM att WHERE status = 'PRESENT_AND_VOTING') AS pv
    ), go AS (
      SELECT (f.vote AND f.eligible AND (NOT ${byDelegate}::boolean OR (f.member AND NOT f.press))
              AND (${choice}::text IS DISTINCT FROM 'ABSTAIN' OR (f.abstain_ok AND NOT f.pv))) AS ok
        FROM f
    ), up AS (
      INSERT INTO "LcBallot" (id, "voteId", "participantId", choice, "recordedBy", "castAt")
      SELECT ${randomUUID()}, v.id, ${participantId}, ${choice}::"LcBallotChoice", ${actor}, ${NOW}
        FROM v, go WHERE go.ok AND ${choice}::text IS NOT NULL
      ON CONFLICT ("voteId", "participantId") DO UPDATE
         SET choice = EXCLUDED.choice, "recordedBy" = EXCLUDED."recordedBy", "castAt" = EXCLUDED."castAt"
      RETURNING 1
    ), del AS (
      DELETE FROM "LcBallot" bl USING v, go
       WHERE go.ok AND ${choice}::text IS NULL AND bl."voteId" = v.id AND bl."participantId" = ${participantId}
      RETURNING 1
    ), b AS (
      UPDATE "LcCommittee" SET "liveVersion" = "liveVersion" + 1
       WHERE id = ${committeeId} AND (EXISTS (SELECT 1 FROM up) OR EXISTS (SELECT 1 FROM del))
      RETURNING 1
    )
    SELECT f.vote, f.eligible, f.member, f.press, f.abstain_ok, f.pv,
           ((SELECT count(*) FROM up) + (SELECT count(*) FROM del) + (SELECT count(*) FROM b) * 0)::int AS wrote
      FROM f`;

  if (byDelegate && !r.member) throw forbidden("You are no longer allocated to this committee.");
  if (byDelegate && r.press) throw forbidden("Press participants observe proceedings and cannot take part in debate or voting.");
  if (!r.vote) throw conflict("No vote is open.");
  if (!r.eligible) throw forbidden("This delegate is not eligible to vote in this vote.");
  if (choice === "ABSTAIN" && !r.abstain_ok) throw badRequest("Abstentions are not permitted in this vote.");
  if (choice === "ABSTAIN" && r.pv) throw badRequest("Delegates marked Present and Voting cannot abstain on substantive votes.");
  return { ok: true as const, message: byDelegate ? "Your vote has been recorded." : undefined };
}
