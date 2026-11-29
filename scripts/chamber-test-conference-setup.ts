/**
 * Prepares a TEST conference for trying the delegate sheet upload:
 * opens the workspace for the conference titled TEST_CONFERENCE (default
 * "Delhi confrence Mun 2027") and adds three empty committees:
 *   UNSC  — 15 seats, fixed 15-country list
 *   WHO   — 20 seats, any country
 *   DISEC — 4 seats, any country (to see "committee full")
 * Safe to run again: existing committees are left alone.
 *
 *   npx tsx --env-file=.env scripts/chamber-test-conference-setup.ts
 */
import { db } from "../lib/db";
import { listConferenceSources, openWorkspace } from "../lib/live-command/conferences";
import { saveCommittee } from "../lib/live-command/organizer";

const TITLE = process.env.TEST_CONFERENCE || "Delhi confrence Mun 2027";
const ACTOR = "test-setup";
const base = { agenda: null, uniquePortfolios: true, vetoPortfolios: [] as string[], defaultSpeakingTimeSec: 90, substantiveAbstain: true };

async function main() {
  const { sources } = await listConferenceSources();
  const src = sources.find((s) => s.title.trim().toLowerCase() === TITLE.toLowerCase());
  if (!src) throw new Error(`No conference titled “${TITLE}”.`);
  const conf = await openWorkspace(src.sanityConferenceId, ACTOR);
  const have = new Set((await db.lcCommittee.findMany({ where: { conferenceId: conf.id }, select: { abbreviation: true, name: true } })).map((c) => (c.abbreviation || c.name).toUpperCase()));
  const want = [
    { ...base, name: "United Nations Security Council", abbreviation: "UNSC", capacity: 15, vetoPortfolios: ["China", "France", "Russian Federation", "United Kingdom", "United States"],
      portfolios: ["China", "France", "Russian Federation", "United Kingdom", "United States", "Algeria", "Denmark", "Greece", "Guyana", "Japan", "Pakistan", "Panama", "Republic of Korea", "Sierra Leone", "Slovenia"] },
    { ...base, name: "World Health Organization", abbreviation: "WHO", capacity: 20, portfolios: [] },
    { ...base, name: "Disarmament and International Security Committee", abbreviation: "DISEC", capacity: 4, portfolios: [] },
  ];
  for (const c of want) {
    if (have.has(c.abbreviation)) {
      console.log(`  ${c.abbreviation} already there`);
      continue;
    }
    await saveCommittee(conf.id, null, c, ACTOR);
    console.log(`  + ${c.abbreviation}`);
  }
  console.log(`ready: “${conf.title}”`);
  process.exit(0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
