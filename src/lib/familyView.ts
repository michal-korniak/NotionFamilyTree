import type { PeopleById, Person } from '../types/person';

export type ViewMode = 'family' | 'ancestors' | 'descendants';

// What a family tab shows: the family around the person (range 1 Najbliżsi … 4 Cała rodzina, optionally with the spouse's family), or only the
// direct line up or down a number of generations.
export interface FamilyView {
  mode: ViewMode;
  range: number;
  generations: number;
  spouseFamily: boolean;
}

export const RANGE_LIMITS = { min: 1, max: 4 };
export const GENERATION_LIMITS = { min: 1, max: 8 };

// Matches Tailwind's sm breakpoint, below which the app uses its phone layout.
export function isPhoneLayout(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(max-width: 639px)').matches;
}

// A phone screen fits far fewer cards, so a new tab starts with the closest family only.
export function defaultView(): FamilyView {
  return isPhoneLayout() ? { mode: 'family', range: 1, generations: 2, spouseFamily: true } : { mode: 'family', range: 2, generations: 3, spouseFamily: true };
}

function directLine(people: PeopleById, rootId: string, generations: number, step: (person: Person) => string[]): string[] {
  const found: string[] = [];
  let level = [rootId];
  for (let i = 0; i < generations && level.length; i++) {
    level = [...new Set(level.flatMap((id) => step(people.get(id)!)))].filter((id) => people.has(id));
    found.push(...level);
  }
  return found;
}

// A blood relative is reached by going up `up` generations to a common ancestor and then down `down`; a path that goes down and then up again
// (to a child's other parent and their family) is not kinship. Each range allows the pairs below; range 4 is handled separately.
const RANGE_RULES: Record<number, { maxUp: number; maxDown: number; maxSum: number }> = {
  1: { maxUp: 1, maxDown: 1, maxSum: 2 },
  2: { maxUp: 2, maxDown: 2, maxSum: 3 },
  3: { maxUp: 3, maxDown: 3, maxSum: 4 },
};

function bloodRelatives(people: PeopleById, startId: string, range: number): Set<string> {
  const rule = RANGE_RULES[range];
  const found = new Set<string>([startId]);
  if (!rule) return found;
  let ancestors = [startId];
  for (let up = 0; up <= rule.maxUp && ancestors.length; up++) {
    let line = ancestors;
    for (let down = 0; down <= Math.min(rule.maxDown, rule.maxSum - up) && line.length; down++) {
      if (down > 0) line.forEach((id) => found.add(id));
      line = [...new Set(line.flatMap((id) => people.get(id)!.children))].filter((id) => people.has(id));
    }
    ancestors.forEach((id) => found.add(id));
    ancestors = [...new Set(ancestors.flatMap((id) => people.get(id)!.parents))].filter((id) => people.has(id));
  }
  return found;
}

function connectedTo(people: PeopleById, rootId: string): Set<string> {
  const found = new Set<string>([rootId]);
  const queue = [rootId];
  while (queue.length) {
    const person = people.get(queue.pop()!)!;
    for (const next of [...person.parents, ...person.children, ...person.spouses]) {
      if (!people.has(next) || found.has(next)) continue;
      found.add(next);
      queue.push(next);
    }
  }
  return found;
}

// Spouses of everyone shown are added so couples and children's lines stay whole. The spouse's own family is shown one range narrower than the
// person's, so at Bliska rodzina it brings the parents-in-law and the spouse's siblings and children, not their grandparents and cousins.
export function familyMembers(people: PeopleById, rootId: string, view: FamilyView): Set<string> {
  if (!people.has(rootId)) return new Set();
  const members = new Set<string>([rootId]);
  if (view.mode === 'ancestors') directLine(people, rootId, view.generations, (p) => p.parents).forEach((id) => members.add(id));
  else if (view.mode === 'descendants') directLine(people, rootId, view.generations, (p) => p.children).forEach((id) => members.add(id));
  else if (view.range >= RANGE_LIMITS.max) return connectedTo(people, rootId);
  else {
    bloodRelatives(people, rootId, view.range).forEach((id) => members.add(id));
    if (view.spouseFamily) for (const spouse of people.get(rootId)!.spouses.filter((id) => people.has(id))) bloodRelatives(people, spouse, view.range - 1).forEach((id) => members.add(id));
  }
  for (const id of [...members]) people.get(id)!.spouses.forEach((spouse) => { if (people.has(spouse)) members.add(spouse); });
  return members;
}

// Relations to people outside the view are dropped so the layout and lines only see what is drawn.
export function restrictTo(people: PeopleById, members: Set<string>): PeopleById {
  const keep = (ids: string[]) => ids.filter((id) => members.has(id));
  const result = new Map<string, Person>();
  for (const id of members) {
    const person = people.get(id)!;
    result.set(id, { ...person, parents: keep(person.parents), children: keep(person.children), spouses: keep(person.spouses) });
  }
  return result;
}


// Without a remembered focus, start from the person with the most direct relatives: usually the middle of the family rather than an isolated in-law.
export function defaultRoot(people: PeopleById): string | null {
  let best: string | null = null;
  let bestScore = -1;
  for (const person of people.values()) {
    const score = person.parents.length + person.children.length + person.spouses.length * 2;
    if (score > bestScore) { best = person.id; bestScore = score; }
  }
  return best;
}
