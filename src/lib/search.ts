import type { PeopleById, Person } from '../types/person';
import { displayName, isUnknownPerson } from './names';

export function normalizeForSearch(text: string): string {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/ł/g, 'l').replace(/Ł/g, 'L').toLowerCase();
}

export function searchPeople(people: PeopleById, query: string, limit = Infinity, exclude: ReadonlySet<string> = new Set()): Person[] {
  const terms = normalizeForSearch(query).split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const matches: { person: Person; uncertain: boolean; score: number }[] = [];
  for (const person of people.values()) {
    if (exclude.has(person.id) || isUnknownPerson(person)) continue;
    // The shown name comes first so its first word ranks highest; the stored Notion name is searched too, so either spelling finds the person ("?" included).
    const name = normalizeForSearch(`${displayName(person)} ${person.name}`);
    // A year or a birthplace narrows down people with the same name ("kowalski 1921", "jan krakow").
    const details = normalizeForSearch(`${person.birthDate ?? ''} ${person.deathDate ?? ''} ${person.birthPlace ?? ''}`);
    if (!terms.every((t) => name.includes(t) || details.includes(t))) continue;
    const score = name.startsWith(terms[0]!) ? 0 : name.split(/\s+/).some((w) => w.startsWith(terms[0]!)) ? 1 : 2;
    const withoutSurname = !displayName(person).trim().includes(' ');
    matches.push({ person, uncertain: withoutSurname || name.includes('?') || name.includes('nieznan'), score });
  }
  return matches.sort((a, b) => Number(a.uncertain) - Number(b.uncertain) || a.score - b.score ||displayName(a.person).localeCompare(displayName(b.person))).slice(0, limit).map((m) => m.person);
}
