import type { PeopleById, Person } from '../types/person';
import { displayName, isUnknownPerson } from './names';
import { normalizeForSearch } from './search';

// A mention is kept in the biography text as @[label](personId): the label is what the reader sees, the id survives renames. In Notion it becomes a page mention.
const MENTION_PATTERN = /@\[([^\]\n]+)\]\(([^)\s]+)\)/g;

export type MentionSegment = { kind: 'text'; text: string } | { kind: 'mention'; label: string; personId: string };

export function mentionToken(label: string, personId: string): string {
  return `@[${label.replace(/[[\]\n]/g, ' ').trim()}](${personId})`;
}

export function splitMentions(text: string): MentionSegment[] {
  const segments: MentionSegment[] = [];
  let from = 0;
  for (const match of text.matchAll(MENTION_PATTERN)) {
    if (match.index > from) segments.push({ kind: 'text', text: text.slice(from, match.index) });
    segments.push({ kind: 'mention', label: match[1]!, personId: match[2]! });
    from = match.index + match[0].length;
  }
  if (from < text.length) segments.push({ kind: 'text', text: text.slice(from) });
  return segments;
}

export function hasMentions(text: string | undefined): boolean {
  return Boolean(text) && splitMentions(text!).some((s) => s.kind === 'mention');
}

export function mentionedIds(text: string | undefined): Set<string> {
  return new Set(text ? splitMentions(text).flatMap((s) => (s.kind === 'mention' ? [s.personId] : [])) : []);
}

// For places without links (GEDCOM, plain exports): the label alone.
export function stripMentions(text: string): string {
  return text.replace(MENTION_PATTERN, (_, label: string) => label);
}

export interface Mention {
  person: Person;
  // The sentence around the mention, with every mention in it reduced to its label.
  excerpt: string;
}

const EXCERPT_RADIUS = 90;

function excerptAround(text: string, start: number, end: number): string {
  const sentenceStart = Math.max(text.lastIndexOf('\n', start - 1), ...['. ', '! ', '? '].map((stop) => { const at = text.lastIndexOf(stop, start - 1); return at < 0 ? -1 : at + 1; })) + 1;
  const stops = ['\n', '. ', '! ', '? '].map((stop) => text.indexOf(stop, end)).filter((at) => at >= 0);
  const sentenceEnd = stops.length ? Math.min(...stops) + 1 : text.length;
  const from = Math.max(sentenceStart, start - EXCERPT_RADIUS);
  const to = Math.min(sentenceEnd, end + EXCERPT_RADIUS);
  return `${from > sentenceStart ? '…' : ''}${stripMentions(text.slice(from, to)).trim()}${to < sentenceEnd ? '…' : ''}`;
}

// Every other person whose biography mentions personId, one entry per sentence that mentions them.
export function mentionsOf(people: PeopleById, personId: string): Mention[] {
  const found: Mention[] = [];
  for (const person of people.values()) {
    if (person.id === personId || !person.biography) continue;
    const excerpts = new Set<string>();
    for (const match of person.biography.matchAll(MENTION_PATTERN)) if (match[2] === personId) excerpts.add(excerptAround(person.biography, match.index, match.index + match[0].length));
    for (const excerpt of excerpts) found.push({ person, excerpt });
  }
  return found.sort((a, b) => displayName(a.person).localeCompare(displayName(b.person)));
}

// "@Teofila Korniak" typed by hand becomes a mention when exactly one person goes by that name; anything else stays as written.
export function resolveTypedMentions(text: string, people: PeopleById): string {
  const byName = new Map<string, Person[]>();
  for (const person of people.values()) {
    if (isUnknownPerson(person)) continue;
    for (const name of new Set([displayName(person), person.name])) {
      const key = normalizeForSearch(name.trim());
      if (key) byName.set(key, [...(byName.get(key) ?? []), person]);
    }
  }
  const names = [...byName.keys()].sort((a, b) => b.length - a.length);
  const normalized = normalizeForSearch(text);
  let result = '';
  let from = 0;
  for (let at = text.indexOf('@'); at >= 0; at = text.indexOf('@', at + 1)) {
    if (at < from || text[at + 1] === '[' || (at > 0 && /[\p{L}\p{N}]/u.test(text[at - 1]!))) continue;
    const name = names.find((candidate) => normalized.startsWith(candidate, at + 1) && !/[\p{L}\p{N}]/u.test(normalized[at + 1 + candidate.length] ?? ''));
    const matches = name ? [...new Set(byName.get(name))] : [];
    if (matches.length !== 1) continue;
    const end = at + 1 + name!.length;
    result += text.slice(from, at) + mentionToken(text.slice(at + 1, end), matches[0]!.id);
    from = end;
  }
  return result + text.slice(from);
}
