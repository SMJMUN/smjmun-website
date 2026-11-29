import assert from "node:assert/strict";
import { mapRoster, sheetClashes } from "../app/chamber/_lib/roster";
let n = 0; const ok = (c: unknown, m: string) => { assert.ok(c, m); n++; };
// Google Form style: title rows, full name, duplicate, bad email
const a = mapRoster([
  ["Delegate list"],
  ["Timestamp", "Full Name", "Email Address", "WhatsApp number", "School / Institution", "City", "Committee preference (1st choice)"],
  ["1", "Aarav Kumar Sharma", "AARAV@x.com ", "98", "DPS", "Indore", "UNSC"],
  ["2", "Riya", "riya@x", "", "", "", ""],
  ["3", "Kabir Das", "aarav@x.com", "", "", "", ""],
  ["", "", "", "", "", "", ""],
  ["4", "Meera Iyer", "meera@x.com", "", "St. Mary", "", "WHO"],
]);
ok(a.rows.length === 2, "two good rows");
ok(a.rows[0].firstName === "Aarav" && a.rows[0].lastName === "Kumar Sharma", "full name split");
ok(a.rows[0].email === "aarav@x.com", "email lower/trim");
ok(a.rows[0].phone === "98" && a.rows[0].institution === "DPS" && a.rows[0].city === "Indore" && a.rows[0].committeePreference === "UNSC", "extra columns");
ok(a.skipped.length === 2 && a.skipped.some((s) => /valid email/.test(s.why)) && a.skipped.some((s) => /twice/.test(s.why)), "skips bad + dup");
// first/last columns
const b = mapRoster([["First name", "Last name", "Email"], ["A", "B", "a@b.co"]]);
ok(b.rows[0].firstName === "A" && b.rows[0].lastName === "B", "first/last");
assert.throws(() => mapRoster([["Country", "Committee"], ["India", "UNSC"]])); n++;
// allotment columns
const c = mapRoster([["Name", "Email", "Committee preference", "Allotted committee", "Country"], ["A B", "a@b.co", "WHO", "UNSC", "USA"], ["C D", "c@d.co", "", "UNSC", "usa"]]);
ok(c.rows[0].committeePreference === "WHO" && c.rows[0].committee === "UNSC" && c.rows[0].portfolio === "USA", "preference vs allotted committee vs country");
ok(c.rows[0].row === 2 && c.rows[1].row === 3, "row numbers kept");
const k = sheetClashes(c.rows);
ok(k.size === 1 && k.has(3) && /row 2/.test(k.get(3)!), "same committee+country twice flagged");
console.log(`roster: ${n} checks passed`);
