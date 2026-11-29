/**
 * Delegate list sheet → participant rows. Organizers keep these in Google
 * Sheets / Excel (form responses, school lists, offline payments). Header
 * names vary, so columns are found by keyword. Pure, so it runs in tests.
 */

export interface RosterRow {
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  institution?: string;
  city?: string;
  committeePreference?: string;
  /** Allotted committee / country, when the sheet already has them */
  committee?: string;
  portfolio?: string;
  /** 1-based sheet row, for the review report */
  row: number;
}
export interface RosterResult {
  rows: RosterRow[];
  skipped: { row: number; why: string }[];
  columns: Record<"first" | "last" | "full" | "email" | "phone" | "school" | "city" | "pref" | "committee" | "country", number>;
}

const RX = {
  email: /e-?mail/i,
  first: /first\s*name|given\s*name|^first$/i,
  last: /last\s*name|surname|family\s*name|^last$/i,
  full: /^(full\s*)?name$|student\s*name|delegate\s*name|participant\s*name|name of (the )?(student|delegate|participant)/i,
  phone: /phone|mobile|contact|whatsapp/i,
  school: /school|institution|college|university|organi[sz]ation/i,
  city: /^city$|city|town/i,
  pref: /prefer|choice/i,
  committee: /committee|council/i,
  country: /country|portfolio|allot|delegation|represent|member state/i,
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function findHeader(grid: string[][]) {
  for (let r = 0; r < Math.min(grid.length, 15); r++) {
    const row = grid[r].map((c) => (c ?? "").trim());
    const used: number[] = [];
    const col = (rx: RegExp) => {
      const i = row.findIndex((c, k) => c && rx.test(c) && !used.includes(k));
      if (i >= 0) used.push(i);
      return i;
    };
    const email = col(RX.email);
    if (email < 0) continue;
    const first = col(RX.first);
    const last = col(RX.last);
    const full = first < 0 ? col(RX.full) : -1;
    if (first < 0 && full < 0) continue;
    const phone = col(RX.phone);
    const school = col(RX.school);
    const city = col(RX.city);
    const pref = col(RX.pref);
    const committee = col(RX.committee); // before country: "Allotted committee" is a committee
    const country = col(RX.country);
    return { at: r, columns: { first, last, full, email, phone, school, city, pref, committee, country } };
  }
  return null;
}

export function mapRoster(grid: string[][]): RosterResult {
  const h = findHeader(grid);
  if (!h) throw new Error("Couldn't find the header row. The sheet needs an “Email” column and a “Name” (or First name / Last name) column.");
  const c = h.columns;
  const cell = (row: string[], i: number) => (i >= 0 ? (row[i] ?? "").trim() : "");
  const rows: RosterRow[] = [];
  const skipped: RosterResult["skipped"] = [];
  const seen = new Set<string>();
  for (let r = h.at + 1; r < grid.length; r++) {
    const row = grid[r];
    const email = cell(row, c.email).toLowerCase();
    let firstName = cell(row, c.first);
    let lastName = cell(row, c.last);
    if (c.full >= 0) {
      const parts = cell(row, c.full).split(/\s+/).filter(Boolean);
      firstName = parts.shift() ?? "";
      lastName = parts.join(" ");
    }
    if (!email && !firstName) continue; // blank line
    const line = r + 1;
    if (!EMAIL.test(email)) {
      skipped.push({ row: line, why: email ? `“${email}” isn't a valid email` : "no email" });
      continue;
    }
    if (!firstName) {
      skipped.push({ row: line, why: "no name" });
      continue;
    }
    if (seen.has(email)) {
      skipped.push({ row: line, why: `${email} appears twice in the sheet` });
      continue;
    }
    seen.add(email);
    rows.push({
      firstName: firstName.slice(0, 80),
      lastName: lastName.slice(0, 80),
      email,
      phone: cell(row, c.phone).slice(0, 30) || undefined,
      institution: cell(row, c.school).slice(0, 200) || undefined,
      city: cell(row, c.city).slice(0, 120) || undefined,
      committeePreference: cell(row, c.pref).slice(0, 120) || undefined,
      committee: cell(row, c.committee).slice(0, 120) || undefined,
      portfolio: cell(row, c.country).slice(0, 120) || undefined,
      row: line,
    });
  }
  return { rows, skipped, columns: c };
}

export const ROSTER_TEMPLATE = [
  ["First name", "Last name", "Email", "Phone", "School", "City", "Committee preference", "Committee", "Country"],
  ["Aarav", "Sharma", "aarav@example.com", "9800000000", "DPS Indore", "Indore", "UNSC", "UNSC", "France"],
  ["Riya", "Sen", "riya@example.com", "", "St. Mary's", "Bhopal", "WHO", "", ""],
];

/** Same committee + same country twice in one sheet → row numbers of the repeats. */
export function sheetClashes(rows: RosterRow[]): Map<number, string> {
  const seen = new Map<string, RosterRow>();
  const out = new Map<number, string>();
  for (const r of rows) {
    if (!r.committee || !r.portfolio) continue;
    const k = `${r.committee.trim().toLowerCase()}::${r.portfolio.trim().toLowerCase()}`;
    const first = seen.get(k);
    if (first) out.set(r.row, `${r.portfolio} in ${r.committee} is also on row ${first.row} (${`${first.firstName} ${first.lastName}`.trim()})`);
    else seen.set(k, r);
  }
  return out;
}
