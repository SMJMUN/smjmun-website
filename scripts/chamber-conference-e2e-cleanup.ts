/**
 * Removes what the Chamber conference e2e tests made:
 *  - every delegate whose email ends in .smjmun.test
 *  - on the TEST conference: committees other than UNSC / WHO / DISEC, and
 *    WHO's country list (the allotment test gives it one)
 *   npx tsx --env-file=.env scripts/chamber-conference-e2e-cleanup.ts
 */
import { db } from "../lib/db";

const TITLE = process.env.TEST_CONFERENCE || "Delhi confrence Mun 2027";

async function main() {
  const r = await db.lcParticipant.deleteMany({ where: { email: { endsWith: ".smjmun.test" } } });
  console.log(`removed ${r.count} test delegate(s)`);
  const conf = await db.lcConference.findFirst({ where: { title: TITLE } });
  if (conf) {
    const rooms = await db.daisRoom.deleteMany({ where: { conferenceId: conf.id } });
    console.log(`removed ${rooms.count} test room(s)`);
    const extra = await db.lcCommittee.findMany({ where: { conferenceId: conf.id, NOT: { abbreviation: { in: ["UNSC", "WHO", "DISEC"] } }, participants: { none: {} } } });
    if (extra.length) await db.lcCommittee.deleteMany({ where: { id: { in: extra.map((c) => c.id) } } });
    await db.lcCommittee.updateMany({ where: { conferenceId: conf.id, abbreviation: "WHO" }, data: { portfolios: [] } });
    console.log(`removed ${extra.length} extra test committee(s), reset WHO's list`);
  }
  process.exit(0);
}
void main();
