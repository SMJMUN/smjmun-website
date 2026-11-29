/**
 * Allotment sheet → committees. Organizers usually keep one sheet for the
 * whole conference: one row per delegate with the committee, the country
 * (portfolio) and the student's name and school. Header names vary, so
 * columns are found by keyword. Pure, so it runs in tests as well.
 */

export interface AllotSeat {
  name: string; // country / portfolio
  person?: string;
  school?: string;
}
export interface AllotCommittee {
  short: string;
  topic: string;
  chairs: string[];
  seats: AllotSeat[];
}
export interface AllotResult {
  committees: AllotCommittee[];
  rows: number;
  skipped: { row: number; why: string }[];
  columns: { committee: number; country: number; person: number; school: number; topic: number; chair: number };
}

const RX = {
  committee: /^(committee|council|forum|organ|body)\b|committee/i,
  country: /country|portfolio|allot|allocation|delegation|represent|position|seat|member state/i,
  person: /^(name|full name|student|delegate|participant)|delegate name|student name|participant name|^name/i,
  school: /school|institution|college|university|organisation|organization/i,
  topic: /agenda|topic/i,
  chair: /chair|executive board|\beb\b/i,
};

function findHeader(grid: string[][]) {
  for (let r = 0; r < Math.min(grid.length, 15); r++) {
    const row = grid[r].map((c) => (c ?? "").trim());
    const col = (rx: RegExp, not: number[] = []) => row.findIndex((c, i) => c && rx.test(c) && !not.includes(i));
    const committee = col(RX.committee);
    const country = col(RX.country, [committee]);
    if (committee >= 0 && country >= 0) {
      const used = [committee, country];
      const person = col(RX.person, used);
      const school = col(RX.school, [...used, person]);
      const topic = col(RX.topic, [...used, person, school]);
      const chair = col(RX.chair, [...used, person, school, topic]);
      return { at: r, committee, country, person, school, topic, chair };
    }
  }
  return null;
}

export function mapAllotment(grid: string[][]): AllotResult {
  const h = findHeader(grid);
  if (!h) throw new Error("Couldn't find the header row. The sheet needs a “Committee” column and a “Country” (or Portfolio / Allotment) column.");
  const byName = new Map<string, AllotCommittee>();
  const skipped: AllotResult["skipped"] = [];
  let rows = 0;
  for (let r = h.at + 1; r < grid.length; r++) {
    const row = grid[r];
    const get = (i: number) => (i >= 0 ? (row[i] ?? "").trim() : "");
    const committee = get(h.committee);
    const country = get(h.country);
    if (!committee && !country && !row.some((c) => (c ?? "").trim())) continue; // blank line
    if (!committee) {
      skipped.push({ row: r + 1, why: "no committee" });
      continue;
    }
    const key = committee.toLowerCase();
    let c = byName.get(key);
    if (!c) {
      c = { short: committee.slice(0, 60), topic: "", chairs: [], seats: [] };
      byName.set(key, c);
    }
    const topic = get(h.topic);
    if (topic && !c.topic) c.topic = topic.slice(0, 200);
    const chair = get(h.chair);
    if (chair) for (const n of chair.split(/[,;/&]+/).map((x) => x.trim()).filter(Boolean)) if (!c.chairs.includes(n) && c.chairs.length < 12) c.chairs.push(n.slice(0, 60));
    if (!country) {
      // a row that only names the committee's agenda or chairs is fine
      if (!topic && !chair) skipped.push({ row: r + 1, why: "no country" });
      continue;
    }
    if (c.seats.some((s) => s.name.toLowerCase() === country.toLowerCase())) {
      skipped.push({ row: r + 1, why: `${country} is listed twice in ${committee}` });
      continue;
    }
    const seat: AllotSeat = { name: country.slice(0, 80) };
    const person = get(h.person);
    const school = get(h.school);
    if (person) seat.person = person.slice(0, 80);
    if (school) seat.school = school.slice(0, 120);
    c.seats.push(seat);
    rows++;
  }
  return {
    committees: [...byName.values()],
    rows,
    skipped,
    columns: { committee: h.committee, country: h.country, person: h.person, school: h.school, topic: h.topic, chair: h.chair },
  };
}

export const ALLOT_TEMPLATE = [
  "Committee,Agenda,Country,Delegate name,School,Chairs",
  "UNHRC,The right to privacy in the digital age,India,Aarav Sharma,Delhi Public School,Arjun Menon; Sara Khan",
  "UNHRC,,France,Diya Patel,Modern School,",
  "WHO,Strengthening health systems after pandemics,Brazil,Kabir Singh,St. Columba's School,Meera Iyer",
  "WHO,,Japan,Ananya Gupta,Springdales School,",
].join("\n");
