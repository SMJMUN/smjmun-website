/**
 * SMJ Dais — country, flag, bundle and committee data (client-safe).
 *
 * Every delegation is stored with a display name and (when it is a real
 * state or organisation) an ISO code that maps to a flag in /public/dais/flags.
 */

type Country = { name: string; iso: string; aliases?: string[] };

export const COUNTRIES: Country[] = [
  { name: "Afghanistan", iso: "af" }, { name: "Albania", iso: "al" }, { name: "Algeria", iso: "dz" },
  { name: "Andorra", iso: "ad" }, { name: "Angola", iso: "ao" }, { name: "Antigua and Barbuda", iso: "ag" },
  { name: "Argentina", iso: "ar" }, { name: "Armenia", iso: "am" }, { name: "Australia", iso: "au" },
  { name: "Austria", iso: "at" }, { name: "Azerbaijan", iso: "az" }, { name: "Bahamas", iso: "bs", aliases: ["The Bahamas"] },
  { name: "Bahrain", iso: "bh" }, { name: "Bangladesh", iso: "bd" }, { name: "Barbados", iso: "bb" },
  { name: "Belarus", iso: "by" }, { name: "Belgium", iso: "be" }, { name: "Belize", iso: "bz" },
  { name: "Benin", iso: "bj" }, { name: "Bhutan", iso: "bt" }, { name: "Bolivia", iso: "bo" },
  { name: "Bosnia and Herzegovina", iso: "ba", aliases: ["Bosnia"] }, { name: "Botswana", iso: "bw" },
  { name: "Brazil", iso: "br" }, { name: "Brunei", iso: "bn", aliases: ["Brunei Darussalam"] },
  { name: "Bulgaria", iso: "bg" }, { name: "Burkina Faso", iso: "bf" }, { name: "Burundi", iso: "bi" },
  { name: "Cabo Verde", iso: "cv", aliases: ["Cape Verde"] }, { name: "Cambodia", iso: "kh" },
  { name: "Cameroon", iso: "cm" }, { name: "Canada", iso: "ca" },
  { name: "Central African Republic", iso: "cf", aliases: ["CAR"] }, { name: "Chad", iso: "td" },
  { name: "Chile", iso: "cl" }, { name: "China", iso: "cn", aliases: ["People's Republic of China", "PRC"] },
  { name: "Colombia", iso: "co" }, { name: "Comoros", iso: "km" },
  { name: "Congo", iso: "cg", aliases: ["Republic of the Congo", "Congo-Brazzaville"] },
  { name: "Costa Rica", iso: "cr" }, { name: "Côte d'Ivoire", iso: "ci", aliases: ["Cote d'Ivoire", "Ivory Coast"] },
  { name: "Croatia", iso: "hr" }, { name: "Cuba", iso: "cu" }, { name: "Cyprus", iso: "cy" },
  { name: "Czech Republic", iso: "cz", aliases: ["Czechia"] },
  { name: "North Korea", iso: "kp", aliases: ["Democratic People's Republic of Korea", "DPRK"] },
  { name: "DR Congo", iso: "cd", aliases: ["Democratic Republic of the Congo", "DRC", "Congo-Kinshasa"] },
  { name: "Denmark", iso: "dk" }, { name: "Djibouti", iso: "dj" }, { name: "Dominica", iso: "dm" },
  { name: "Dominican Republic", iso: "do" }, { name: "Ecuador", iso: "ec" }, { name: "Egypt", iso: "eg" },
  { name: "El Salvador", iso: "sv" }, { name: "Equatorial Guinea", iso: "gq" }, { name: "Eritrea", iso: "er" },
  { name: "Estonia", iso: "ee" }, { name: "Eswatini", iso: "sz", aliases: ["Swaziland"] },
  { name: "Ethiopia", iso: "et" }, { name: "Fiji", iso: "fj" }, { name: "Finland", iso: "fi" },
  { name: "France", iso: "fr" }, { name: "Gabon", iso: "ga" }, { name: "Gambia", iso: "gm", aliases: ["The Gambia"] },
  { name: "Georgia", iso: "ge" }, { name: "Germany", iso: "de" }, { name: "Ghana", iso: "gh" },
  { name: "Greece", iso: "gr" }, { name: "Grenada", iso: "gd" }, { name: "Guatemala", iso: "gt" },
  { name: "Guinea", iso: "gn" }, { name: "Guinea-Bissau", iso: "gw" }, { name: "Guyana", iso: "gy" },
  { name: "Haiti", iso: "ht" }, { name: "Honduras", iso: "hn" }, { name: "Hungary", iso: "hu" },
  { name: "Iceland", iso: "is" }, { name: "India", iso: "in", aliases: ["Bharat"] }, { name: "Indonesia", iso: "id" },
  { name: "Iran", iso: "ir", aliases: ["Islamic Republic of Iran"] }, { name: "Iraq", iso: "iq" },
  { name: "Ireland", iso: "ie" }, { name: "Israel", iso: "il" }, { name: "Italy", iso: "it" },
  { name: "Jamaica", iso: "jm" }, { name: "Japan", iso: "jp" }, { name: "Jordan", iso: "jo" },
  { name: "Kazakhstan", iso: "kz" }, { name: "Kenya", iso: "ke" }, { name: "Kiribati", iso: "ki" },
  { name: "Kuwait", iso: "kw" }, { name: "Kyrgyzstan", iso: "kg" },
  { name: "Laos", iso: "la", aliases: ["Lao People's Democratic Republic", "Lao PDR"] },
  { name: "Latvia", iso: "lv" }, { name: "Lebanon", iso: "lb" }, { name: "Lesotho", iso: "ls" },
  { name: "Liberia", iso: "lr" }, { name: "Libya", iso: "ly" }, { name: "Liechtenstein", iso: "li" },
  { name: "Lithuania", iso: "lt" }, { name: "Luxembourg", iso: "lu" }, { name: "Madagascar", iso: "mg" },
  { name: "Malawi", iso: "mw" }, { name: "Malaysia", iso: "my" }, { name: "Maldives", iso: "mv" },
  { name: "Mali", iso: "ml" }, { name: "Malta", iso: "mt" }, { name: "Marshall Islands", iso: "mh" },
  { name: "Mauritania", iso: "mr" }, { name: "Mauritius", iso: "mu" }, { name: "Mexico", iso: "mx" },
  { name: "Micronesia", iso: "fm" }, { name: "Monaco", iso: "mc" }, { name: "Mongolia", iso: "mn" },
  { name: "Montenegro", iso: "me" }, { name: "Morocco", iso: "ma" }, { name: "Mozambique", iso: "mz" },
  { name: "Myanmar", iso: "mm", aliases: ["Burma"] }, { name: "Namibia", iso: "na" }, { name: "Nauru", iso: "nr" },
  { name: "Nepal", iso: "np" }, { name: "Netherlands", iso: "nl", aliases: ["Holland", "The Netherlands"] },
  { name: "New Zealand", iso: "nz" }, { name: "Nicaragua", iso: "ni" }, { name: "Niger", iso: "ne" },
  { name: "Nigeria", iso: "ng" }, { name: "North Macedonia", iso: "mk", aliases: ["Macedonia"] },
  { name: "Norway", iso: "no" }, { name: "Oman", iso: "om" }, { name: "Pakistan", iso: "pk" },
  { name: "Palau", iso: "pw" }, { name: "Panama", iso: "pa" }, { name: "Papua New Guinea", iso: "pg" },
  { name: "Paraguay", iso: "py" }, { name: "Peru", iso: "pe" }, { name: "Philippines", iso: "ph" },
  { name: "Poland", iso: "pl" }, { name: "Portugal", iso: "pt" }, { name: "Qatar", iso: "qa" },
  { name: "South Korea", iso: "kr", aliases: ["Republic of Korea", "Korea"] },
  { name: "Moldova", iso: "md", aliases: ["Republic of Moldova"] }, { name: "Romania", iso: "ro" },
  { name: "Russia", iso: "ru", aliases: ["Russian Federation"] }, { name: "Rwanda", iso: "rw" },
  { name: "Saint Kitts and Nevis", iso: "kn" }, { name: "Saint Lucia", iso: "lc" },
  { name: "Saint Vincent and the Grenadines", iso: "vc" }, { name: "Samoa", iso: "ws" },
  { name: "San Marino", iso: "sm" }, { name: "Sao Tome and Principe", iso: "st" },
  { name: "Saudi Arabia", iso: "sa", aliases: ["KSA"] }, { name: "Senegal", iso: "sn" }, { name: "Serbia", iso: "rs" },
  { name: "Seychelles", iso: "sc" }, { name: "Sierra Leone", iso: "sl" }, { name: "Singapore", iso: "sg" },
  { name: "Slovakia", iso: "sk" }, { name: "Slovenia", iso: "si" }, { name: "Solomon Islands", iso: "sb" },
  { name: "Somalia", iso: "so" }, { name: "South Africa", iso: "za", aliases: ["RSA"] },
  { name: "South Sudan", iso: "ss" }, { name: "Spain", iso: "es" }, { name: "Sri Lanka", iso: "lk" },
  { name: "Sudan", iso: "sd" }, { name: "Suriname", iso: "sr" }, { name: "Sweden", iso: "se" },
  { name: "Switzerland", iso: "ch" }, { name: "Syria", iso: "sy", aliases: ["Syrian Arab Republic"] },
  { name: "Tajikistan", iso: "tj" }, { name: "Thailand", iso: "th" }, { name: "Timor-Leste", iso: "tl", aliases: ["East Timor"] },
  { name: "Togo", iso: "tg" }, { name: "Tonga", iso: "to" }, { name: "Trinidad and Tobago", iso: "tt" },
  { name: "Tunisia", iso: "tn" }, { name: "Türkiye", iso: "tr", aliases: ["Turkey", "Turkiye"] },
  { name: "Turkmenistan", iso: "tm" }, { name: "Tuvalu", iso: "tv" }, { name: "Uganda", iso: "ug" },
  { name: "Ukraine", iso: "ua" }, { name: "United Arab Emirates", iso: "ae", aliases: ["UAE"] },
  { name: "United Kingdom", iso: "gb", aliases: ["UK", "Great Britain", "Britain", "United Kingdom of Great Britain and Northern Ireland"] },
  { name: "Tanzania", iso: "tz", aliases: ["United Republic of Tanzania"] },
  { name: "United States", iso: "us", aliases: ["USA", "US", "United States of America", "America"] },
  { name: "Uruguay", iso: "uy" }, { name: "Uzbekistan", iso: "uz" }, { name: "Vanuatu", iso: "vu" },
  { name: "Venezuela", iso: "ve" }, { name: "Vietnam", iso: "vn", aliases: ["Viet Nam"] },
  { name: "Yemen", iso: "ye" }, { name: "Zambia", iso: "zm" }, { name: "Zimbabwe", iso: "zw" },
  // Observer states, partially recognised states and organisations
  { name: "Holy See", iso: "va", aliases: ["Vatican", "Vatican City"] },
  { name: "Palestine", iso: "ps", aliases: ["State of Palestine"] },
  { name: "Taiwan", iso: "tw", aliases: ["Republic of China", "Chinese Taipei"] },
  { name: "Kosovo", iso: "xk" },
  { name: "European Union", iso: "eu", aliases: ["EU"] },
  { name: "United Nations", iso: "un", aliases: ["UN"] },
  { name: "Arab League", iso: "arab", aliases: ["League of Arab States"] },
  { name: "ASEAN", iso: "asean", aliases: ["Association of Southeast Asian Nations"] },
  { name: "Hong Kong", iso: "hk" }, { name: "Greenland", iso: "gl" }, { name: "Puerto Rico", iso: "pr" },
];

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/^the\s+/, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const INDEX = new Map<string, Country>();
for (const c of COUNTRIES) {
  INDEX.set(norm(c.name), c);
  for (const a of c.aliases ?? []) INDEX.set(norm(a), c);
}

/** Exact (normalised) match on name or alias. */
export function findCountry(input: string): Country | null {
  return INDEX.get(norm(input)) ?? null;
}

export function isoFor(name: string): string | null {
  return findCountry(name)?.iso ?? null;
}

/** Autocomplete suggestions, best matches first. */
export function searchCountries(q: string, exclude: Set<string> = new Set(), limit = 8): Country[] {
  const n = norm(q);
  if (!n) return [];
  const scored: { c: Country; s: number }[] = [];
  for (const c of COUNTRIES) {
    if (exclude.has(c.name)) continue;
    const names = [c.name, ...(c.aliases ?? [])].map(norm);
    let s = 0;
    for (const x of names) {
      if (x === n) s = Math.max(s, 100);
      else if (x.startsWith(n)) s = Math.max(s, 80 - x.length / 10);
      else if (x.split(" ").some((w) => w.startsWith(n))) s = Math.max(s, 60);
      else if (x.includes(n)) s = Math.max(s, 40);
    }
    if (s) scored.push({ c, s });
  }
  return scored.sort((a, b) => b.s - a.s || a.c.name.localeCompare(b.c.name)).slice(0, limit).map((x) => x.c);
}

/** Lenient match for the "paste a list" box: exact, alias, then unique prefix. */
export function autoMatch(line: string): Country | null {
  const exact = findCountry(line);
  if (exact) return exact;
  const hits = searchCountries(line, new Set(), 2);
  if (hits.length === 1) return hits[0];
  if (hits.length > 1 && norm(hits[0].name).startsWith(norm(line)) && !norm(hits[1].name).startsWith(norm(line))) return hits[0];
  return null;
}

/** Committee icons that are an organisation's own logo (public/chamber/committees/<key>.png), not a flag. */
export const COMMITTEE_LOGOS = new Set(["who", "unep", "unicef", "unesco", "unhcr", "undp", "unwomen", "iaea", "icj", "unctad", "wto", "nato", "au", "emblem-in"]);

/** Rooms made before a committee had its own logo stored the UN flag: upgrade by name. */
export function committeeIconFor(icon: string | null | undefined, short?: string | null): string | null {
  if (icon && icon !== "un") return icon;
  const p = short ? findCommittee(short) : null;
  return p && p.icon !== "un" ? p.icon : icon ?? null;
}

export function flagUrl(iso: string | null | undefined): string | null {
  return iso ? `/chamber/flags/${iso}.svg` : null;
}

export function initials(name: string): string {
  const parts = name.replace(/[^\p{L}\p{N}\s]/gu, " ").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

// ─── Bundles ──────────────────────────────────────────────────────

export const P5 = ["China", "France", "Russia", "United Kingdom", "United States"];

export const BUNDLES: { key: string; label: string; iso: string; members: string[] }[] = [
  { key: "p5", label: "P5", iso: "un", members: P5 },
  { key: "g7", label: "G7", iso: "", members: ["Canada", "France", "Germany", "Italy", "Japan", "United Kingdom", "United States"] },
  {
    key: "brics", label: "BRICS+", iso: "",
    members: ["Brazil", "Russia", "India", "China", "South Africa", "Egypt", "Ethiopia", "Iran", "United Arab Emirates", "Indonesia"],
  },
  {
    key: "g20", label: "G20", iso: "",
    members: [
      "Argentina", "Australia", "Brazil", "Canada", "China", "France", "Germany", "India", "Indonesia", "Italy", "Japan",
      "Mexico", "Russia", "Saudi Arabia", "South Africa", "South Korea", "Türkiye", "United Kingdom", "United States",
    ],
  },
  {
    key: "eu", label: "EU", iso: "eu",
    members: [
      "Austria", "Belgium", "Bulgaria", "Croatia", "Cyprus", "Czech Republic", "Denmark", "Estonia", "Finland", "France",
      "Germany", "Greece", "Hungary", "Ireland", "Italy", "Latvia", "Lithuania", "Luxembourg", "Malta", "Netherlands",
      "Poland", "Portugal", "Romania", "Slovakia", "Slovenia", "Spain", "Sweden",
    ],
  },
  {
    key: "nato", label: "NATO", iso: "",
    members: [
      "Albania", "Belgium", "Bulgaria", "Canada", "Croatia", "Czech Republic", "Denmark", "Estonia", "Finland", "France",
      "Germany", "Greece", "Hungary", "Iceland", "Italy", "Latvia", "Lithuania", "Luxembourg", "Montenegro", "Netherlands",
      "North Macedonia", "Norway", "Poland", "Portugal", "Romania", "Slovakia", "Slovenia", "Spain", "Sweden", "Türkiye",
      "United Kingdom", "United States",
    ],
  },
  {
    key: "asean", label: "ASEAN", iso: "asean",
    members: ["Brunei", "Cambodia", "Indonesia", "Laos", "Malaysia", "Myanmar", "Philippines", "Singapore", "Thailand", "Timor-Leste", "Vietnam"],
  },
  {
    key: "unsc", label: "UNSC 2026", iso: "un",
    members: [
      "China", "France", "Russia", "United Kingdom", "United States",
      "Bahrain", "Colombia", "DR Congo", "Denmark", "Greece", "Latvia", "Liberia", "Pakistan", "Panama", "Somalia",
    ],
  },
  {
    key: "au", label: "AU", iso: "",
    members: [
      "Algeria", "Angola", "Benin", "Botswana", "Burkina Faso", "Burundi", "Cabo Verde", "Cameroon", "Central African Republic",
      "Chad", "Comoros", "Congo", "Côte d'Ivoire", "DR Congo", "Djibouti", "Egypt", "Equatorial Guinea", "Eritrea", "Eswatini",
      "Ethiopia", "Gabon", "Gambia", "Ghana", "Guinea", "Guinea-Bissau", "Kenya", "Lesotho", "Liberia", "Libya", "Madagascar",
      "Malawi", "Mali", "Mauritania", "Mauritius", "Morocco", "Mozambique", "Namibia", "Niger", "Nigeria", "Rwanda",
      "Sao Tome and Principe", "Senegal", "Seychelles", "Sierra Leone", "Somalia", "South Africa", "South Sudan", "Sudan",
      "Tanzania", "Togo", "Tunisia", "Uganda", "Zambia", "Zimbabwe",
    ],
  },
  {
    key: "opec", label: "OPEC", iso: "",
    members: ["Algeria", "Congo", "Equatorial Guinea", "Gabon", "Iran", "Iraq", "Kuwait", "Libya", "Nigeria", "Saudi Arabia", "United Arab Emirates", "Venezuela"],
  },
  {
    key: "arab", label: "Arab League", iso: "arab",
    members: [
      "Algeria", "Bahrain", "Comoros", "Djibouti", "Egypt", "Iraq", "Jordan", "Kuwait", "Lebanon", "Libya", "Mauritania",
      "Morocco", "Oman", "Palestine", "Qatar", "Saudi Arabia", "Somalia", "Sudan", "Syria", "Tunisia", "United Arab Emirates", "Yemen",
    ],
  },
  {
    key: "saarc", label: "SAARC", iso: "",
    members: ["Afghanistan", "Bangladesh", "Bhutan", "India", "Maldives", "Nepal", "Pakistan", "Sri Lanka"],
  },
];

// ─── Committee presets ────────────────────────────────────────────

export type CommitteePreset = {
  short: string;
  full: string;
  /** flag/emblem iso for the committee icon */
  icon: string;
  /** bundle key loaded automatically when chosen */
  bundle?: string;
  aliases?: string[];
};

export const COMMITTEES: CommitteePreset[] = [
  { short: "UNSC", full: "UN Security Council", icon: "un", bundle: "unsc", aliases: ["Security Council"] },
  { short: "UNGA", full: "UN General Assembly", icon: "un", aliases: ["General Assembly"] },
  { short: "DISEC", full: "Disarmament and International Security Committee", icon: "un", aliases: ["GA1", "First Committee"] },
  { short: "ECOFIN", full: "Economic and Financial Committee", icon: "un", aliases: ["GA2", "Second Committee"] },
  { short: "SOCHUM", full: "Social, Humanitarian and Cultural Committee", icon: "un", aliases: ["GA3", "Third Committee"] },
  { short: "SPECPOL", full: "Special Political and Decolonization Committee", icon: "un", aliases: ["GA4", "Fourth Committee"] },
  { short: "LEGAL", full: "Legal Committee", icon: "un", aliases: ["GA6", "Sixth Committee"] },
  { short: "UNHRC", full: "UN Human Rights Council", icon: "un", aliases: ["Human Rights Council", "HRC"] },
  { short: "ECOSOC", full: "Economic and Social Council", icon: "un" },
  { short: "WHO", full: "World Health Organization", icon: "who", aliases: ["World Health Assembly", "WHA"] },
  { short: "UNEP", full: "UN Environment Programme", icon: "unep" },
  { short: "UNICEF", full: "UN Children's Fund", icon: "unicef" },
  { short: "UNESCO", full: "UN Educational, Scientific and Cultural Organization", icon: "unesco" },
  { short: "UNHCR", full: "UN Refugee Agency", icon: "unhcr" },
  { short: "UNDP", full: "UN Development Programme", icon: "undp" },
  { short: "UNODC", full: "UN Office on Drugs and Crime", icon: "un" },
  { short: "UNOOSA", full: "UN Office for Outer Space Affairs", icon: "un", aliases: ["COPUOS"] },
  { short: "UNCSW", full: "Commission on the Status of Women", icon: "unwomen", aliases: ["CSW"] },
  { short: "UN Women", full: "UN Entity for Gender Equality", icon: "unwomen" },
  { short: "IAEA", full: "International Atomic Energy Agency", icon: "iaea" },
  { short: "ICJ", full: "International Court of Justice", icon: "icj" },
  { short: "UNCTAD", full: "UN Conference on Trade and Development", icon: "unctad" },
  { short: "WTO", full: "World Trade Organization", icon: "wto" },
  { short: "G20", full: "Group of Twenty", icon: "un", bundle: "g20" },
  { short: "EU", full: "European Council", icon: "eu", bundle: "eu", aliases: ["European Union", "European Parliament"] },
  { short: "NATO", full: "North Atlantic Treaty Organization", icon: "nato", bundle: "nato" },
  { short: "Arab League", full: "League of Arab States", icon: "arab", bundle: "arab" },
  { short: "ASEAN", full: "Association of Southeast Asian Nations", icon: "asean", bundle: "asean" },
  { short: "AU", full: "African Union", icon: "au", bundle: "au" },
  { short: "BRICS", full: "BRICS Summit", icon: "un", bundle: "brics" },
  { short: "SAARC", full: "South Asian Association for Regional Cooperation", icon: "un", bundle: "saarc" },
  { short: "AIPPM", full: "All India Political Parties Meet", icon: "in" },
  { short: "Lok Sabha", full: "Lok Sabha", icon: "emblem-in" },
  { short: "Rajya Sabha", full: "Rajya Sabha", icon: "emblem-in" },
  { short: "IPC", full: "International Press Corps", icon: "un", aliases: ["Press"] },
];

export function searchCommittees(q: string, limit = 6): CommitteePreset[] {
  const n = norm(q);
  if (!n) return [];
  return COMMITTEES.map((c) => {
    const keys = [c.short, c.full, ...(c.aliases ?? [])].map(norm);
    let s = 0;
    for (const k of keys) {
      if (k === n) s = Math.max(s, 100);
      else if (k.startsWith(n)) s = Math.max(s, 70);
      else if (k.includes(n)) s = Math.max(s, 40);
    }
    return { c, s };
  })
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, limit)
    .map((x) => x.c);
}

export function findCommittee(q: string): CommitteePreset | null {
  const n = norm(q);
  return COMMITTEES.find((c) => [c.short, c.full, ...(c.aliases ?? [])].some((k) => norm(k) === n)) ?? null;
}
