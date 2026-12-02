import type { PeopleResponse, PersonCategory, PersonRecord } from "../types";

export type CategoryFilter = PersonCategory | "all";

/** Display order of the category filters. */
export const CATEGORY_ORDER: PersonCategory[] = [
  "volunteer",
  "permanent_guest",
  "volunteer_guest",
  "temporary_guest"
];

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** A stored photo reference; "-" is NoctuList's "photo removed" sentinel. */
function photoRef(value: unknown): string | undefined {
  const ref = text(value);
  return ref && ref !== "-" ? ref : undefined;
}

function normalizePerson(person: PersonRecord, index: number): PersonRecord {
  return {
    ...person,
    id: String(person.id || `${person.source || "person"}:${person.rowNumber || index + 1}`),
    eventManagerId: text(person.eventManagerId),
    displayName: text(person.displayName) || `#${index + 1}`,
    abbreviation: text(person.abbreviation),
    email: text(person.email),
    phone: text(person.phone),
    venue: text(person.venue),
    notes: text(person.notes),
    artistName: text(person.artistName),
    profilePhotoUrl: photoRef(person.profilePhotoUrl),
    profilePhotoPath: photoRef(person.profilePhotoPath)
  };
}

/** People of a load response with every text field trimmed and photo sentinels cleared. */
export function normalizePeople(response: PeopleResponse): PersonRecord[] {
  return (response.people ?? []).map(normalizePerson);
}

/**
 * Number of people behind each filter. "all" leaves temporary guests out: they are per-event
 * entries that rarely get a badge, and they have their own filter.
 */
export function countPeople(people: PersonRecord[]): Record<CategoryFilter, number> {
  const counts: Record<CategoryFilter, number> = {
    all: 0,
    volunteer: 0,
    permanent_guest: 0,
    volunteer_guest: 0,
    temporary_guest: 0
  };
  for (const person of people) {
    if (person.category in counts) counts[person.category] += 1;
    if (person.category !== "temporary_guest") counts.all += 1;
  }
  return counts;
}

/** Lower-cased, accent-free form used to compare search text. */
function fold(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

/** People matching the category filter and every word of the search query. */
export function filterPeople(
  people: PersonRecord[],
  query: string,
  category: CategoryFilter
): PersonRecord[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  return people.filter((person) => {
    if (category === "all") {
      if (person.category === "temporary_guest") return false;
    } else if (person.category !== category) {
      return false;
    }
    if (words.length === 0) return true;
    const haystack = fold(
      [
        person.displayName,
        person.abbreviation,
        person.email,
        person.phone,
        person.rank,
        person.venue,
        person.artistName,
        person.notes,
        person.nfcCardUid
      ]
        .filter(Boolean)
        .join(" ")
    );
    return words.every((word) => haystack.includes(word));
  });
}

/** Up to two initials for the avatar placeholder. */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const first = Array.from(parts[0])[0] ?? "";
  const last = parts.length > 1 ? (Array.from(parts[parts.length - 1])[0] ?? "") : "";
  return (first + last).toUpperCase();
}
