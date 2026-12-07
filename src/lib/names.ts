import type { Gender, Person } from '../types/person';

type NameSource = Pick<Person, 'name' | 'honorific' | 'givenNames' | 'birthSurname' | 'marriedSurname'>;

export interface NameParts {
  honorific: string;
  givenNames: string;
  birthSurname: string;
  marriedSurname: string;
}

// Name parts come only from Notion's own columns (Imiona, Nazwisko rodowe, Nazwisko po ślubie); nothing is parsed out of the full
// name, so a wrong or missing part is fixed in Notion, not guessed here.
function hasParts(person: NameSource): boolean {
  return person.honorific !== undefined || person.givenNames !== undefined || person.birthSurname !== undefined || person.marriedSurname !== undefined;
}

export function nameParts(person: NameSource): NameParts {
  return { honorific: person.honorific ?? '', givenNames: person.givenNames ?? '', birthSurname: person.birthSurname ?? '', marriedSurname: person.marriedSurname ?? '' };
}

function currentSurname(parts: NameParts): string {
  return parts.marriedSurname.trim() || parts.birthSurname.trim();
}

function withHonorific(parts: NameParts, name: string): string {
  const honorific = parts.honorific.trim();
  return honorific ? `${honorific} ${name}` : name;
}

// Given names and current surname; an unknown first name shows as "?". People without name parts (added before they were imported)
// keep their full name exactly as stored.
export function displayName(person: NameSource): string {
  if (!hasParts(person)) return person.name;
  const parts = nameParts(person);
  return withHonorific(parts, plainName(parts));
}

function plainName(parts: NameParts): string {
  const given = parts.givenNames.trim() || '?';
  const surname = currentSurname(parts);
  return surname ? `${given} ${surname}` : given;
}

// The shown name without the title ("ks.", "dr"), for avatar initials.
export function nameWithoutHonorific(person: NameSource): string {
  return hasParts(person) ? plainName(nameParts(person)) : person.name;
}

export function maidenName(person: NameSource): string | undefined {
  const { birthSurname, marriedSurname } = nameParts(person);
  return marriedSurname.trim() && birthSurname.trim() && marriedSurname.trim() !== birthSurname.trim() ? birthSurname.trim() : undefined;
}

// The full name (Notion's title) in the same form as the MyHeritage import: "Tytuł Imiona Nazwisko", with "(z d. Rodowe)" when the married surname differs.
// A title alone is no name: a placeholder with only "ks." stays nameless.
export function composeName(parts: NameParts): string {
  const base = [parts.givenNames.trim(), currentSurname(parts)].filter(Boolean).join(' ');
  if (!base) return '';
  const birth = parts.birthSurname.trim();
  const married = parts.marriedSurname.trim();
  return withHonorific(parts, married && birth && married !== birth ? `${base} (z d. ${birth})` : base);
}

export type UnknownRelativeKind = 'parents' | 'children' | 'spouses' | 'siblings';

// A placeholder is named by grammatical gender only, with no role: it is a daughter to one person and a mother to another, and the tree shows that role beside the name.
const UNKNOWN_NAMES: Record<Gender, string> = { M: 'Nieznany', F: 'Nieznana', U: 'Nieznany' };

// Names placeholders were given before; they still mark a placeholder.
const FORMER_UNKNOWN_NAMES = ['Nieznane', 'Nieznany mężczyzna', 'Nieznana kobieta', 'Nieznana osoba', 'Nieznany ojciec', 'Nieznana matka', 'Nieznany rodzic', 'Nieznany syn', 'Nieznana córka', 'Nieznane dziecko', 'Nieznany mąż', 'Nieznana żona', 'Nieznany partner', 'Nieznany brat', 'Nieznana siostra', 'Nieznane rodzeństwo'];

const unknownNames = new Set([...Object.values(UNKNOWN_NAMES), ...FORMER_UNKNOWN_NAMES]);

export function unknownPersonName(gender: Gender): string {
  return UNKNOWN_NAMES[gender];
}

// Placeholders only connect real people (a parent shared by siblings, a child linking a parent to grandchildren, the other parent of someone's children). They are recognised by their name alone, so they stay placeholders after a round trip through Notion.
export function isUnknownPerson(person: Pick<Person, 'name'>): boolean {
  return unknownNames.has(person.name.trim());
}
