import { findCommittee, findCountry } from "@/lib/dais/countries";

/** Shared by Conference.tsx and ConferenceCommittees.tsx (kept apart to avoid an import cycle). */
export interface CommitteeLike {
  name: string;
  abbreviation: string | null;
}

export const countryKey = (s: string) => (findCountry(s)?.name ?? s).trim().toLowerCase();
export const committeeIcon = (c: CommitteeLike) => findCommittee(c.abbreviation || c.name)?.icon ?? findCommittee(c.name)?.icon ?? "un";
export const committeeShort = (c: CommitteeLike) => c.abbreviation || c.name;
