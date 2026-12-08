import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import type { Gender, GraveDetails, PeopleById, Person } from '../types/person';
import type { PersonDetails } from '../lib/treeEdits';
import { isDeceased, isUnknownDate, parseYear } from '../lib/dates';
import { DateField } from './DateField';
import { composeName, displayName, isUnknownPerson, nameParts, unknownPersonName } from '../lib/names';
import { GRAVES } from '../lib/notion/notionMapping';
import { buriedIn, cemeteryGroups, closenessTo, graveTitle, newGraveId } from '../lib/graves';
import { PhotoGallery } from './PhotoGallery';
import { usePhotoDraft } from '../hooks/usePhotoQueue';
import { focusOnOpen, useOpenForm } from '../hooks/useOpenForm';
import { CemeteryInput } from './CemeteryInput';
import { MentionTextarea } from './MentionTextarea';
import { resolveTypedMentions } from '../lib/mentions';

interface PersonFormProps {
  person: Person;
  // A person being added must get a gender (Mężczyzna or Kobieta) before saving; existing records may stay "Nieznana".
  isNew?: boolean;
  // The grave is saved with the person: it is shared, so its details change for everyone buried in it.
  onSave: (details: PersonDetails, grave?: { id: string; details: GraveDetails }) => void;
  onCancel: () => void;
  // undefined: the tree is not linked to Notion, so there is nowhere to keep photos.
  notionPageId?: string | null;
  people: PeopleById;
  graves: Record<string, GraveDetails>;
  // False for a Notion tree whose Osoby has no "Grób" relation yet.
  gravesEnabled: boolean;
}

type FormValues = Record<'honorific' | 'givenNames' | 'birthSurname' | 'marriedSurname' | 'birthDate' | 'deathDate' | 'birthPlace' | 'deathPlace' | 'biography', string> & { gender: Gender | null; deceased: boolean };

type GraveValues = Record<keyof GraveDetails, string>;

const NEW_GRAVE = '__new';

type FormErrors = Partial<Record<keyof FormValues, string>>;

const inputClass = 'w-full rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-sm outline-none transition-colors placeholder:text-zinc-400 focus:border-zinc-400 focus:ring-2 focus:ring-zinc-200 aria-invalid:border-red-400 dark:border-zinc-800 dark:bg-zinc-900 dark:focus:border-zinc-600 dark:focus:ring-zinc-800';

function toValues(person: Person, isNew: boolean): FormValues {
  return { ...nameParts(person), gender: isNew && person.gender === 'U' ? null : person.gender, birthDate: person.birthDate ?? '', deathDate: person.deathDate ?? '', deceased: Boolean(person.deathDate?.trim()) || deceasedByAge(person) || Boolean(person.graveId), birthPlace: person.birthPlace ?? '', deathPlace: person.deathPlace ?? '', biography: person.biography ?? '' };
}

// Born so long ago that the app counts them as deceased without a death date; saving keeps it that way instead of writing "nieznana".
const deceasedByAge = (person: Person) => !person.deathDate?.trim() && isDeceased(person);

function toGraveValues(grave: GraveDetails | undefined): GraveValues {
  return { name: grave?.name ?? '', cemetery: grave?.cemetery ?? '', info: grave?.info ?? '' };
}

type DateErrors = Partial<Record<'birthDate' | 'deathDate', string>>;

function validate(values: FormValues, dateErrors: DateErrors, namelessAllowed: boolean): FormErrors {
  const errors: FormErrors = {};
  if (!namelessAllowed && !values.givenNames.trim() && !values.birthSurname.trim() && !values.marriedSurname.trim()) errors.givenNames = 'Podaj imię albo nazwisko.';
  if (!values.gender) errors.gender = 'Wybierz płeć.';
  if (dateErrors.birthDate) errors.birthDate = dateErrors.birthDate;
  if (!values.deceased) return errors;
  if (dateErrors.deathDate) errors.deathDate = dateErrors.deathDate;
  const birth = parseYear(values.birthDate);
  const death = parseYear(values.deathDate);
  if (!errors.deathDate && birth !== undefined && death !== undefined && death < birth) errors.deathDate = 'Data śmierci nie może być wcześniejsza niż urodzenia.';
  return errors;
}

function optional(value: string): string | undefined {
  return value.trim() || undefined;
}

function Field({ label, hint, error, children, className = '' }: { label: string; hint?: string; error?: string; children: ReactNode; className?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1 block truncate text-[11px] font-medium tracking-wider text-zinc-500 uppercase">{label}{hint && <span className="ml-1 font-normal tracking-normal text-zinc-400 normal-case">{hint}</span>}</span>
      {children}
      {error && <span className="mt-1 block text-xs text-red-600 dark:text-red-400">{error}</span>}
    </label>
  );
}

// Not a <label> like Field: a label would forward every click inside it to the gallery's hidden file input.
function PhotoField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <span className="mb-1 block text-[11px] font-medium tracking-wider text-zinc-500 uppercase">{label}</span>
      {children}
    </div>
  );
}

export function PersonForm({ person, isNew = false, onSave, onCancel, notionPageId, people, graves, gravesEnabled }: PersonFormProps) {
  const [values, setValues] = useState(() => toValues(person, isNew));
  const [errors, setErrors] = useState<FormErrors>({});
  const fullName = composeName(values);
  const [graveId, setGraveId] = useState(person.graveId && graves[person.graveId] ? person.graveId : '');
  const [graveValues, setGraveValues] = useState(() => toGraveValues(person.graveId ? graves[person.graveId] : undefined));
  const isNewGrave = graveId !== '' && !graves[graveId];
  const photoOwners = graveId ? [person.id, graveId] : [person.id];
  const photoDraft = usePhotoDraft(photoOwners);
  const buriedWith = useMemo(() => (graveId ? buriedIn(people, graveId).filter((other) => other.id !== person.id) : []), [people, graveId, person.id]);

  const set = <K extends keyof FormValues>(key: K, value: FormValues[K]) => setValues((v) => ({ ...v, [key]: value }));
  const [dateErrors, setDateErrors] = useState<DateErrors>({});
  const setDate = (key: keyof DateErrors, value: string, error: string | null) => {
    set(key, value);
    setDateErrors((current) => { const next = { ...current }; if (error) next[key] = error; else delete next[key]; return next; });
    if (!error) setErrors((current) => { const next = { ...current }; delete next[key]; return next; });
  };
  // Unticking only hides the death date, place and grave; they are dropped on save, so ticking again before that brings them back.
  const setDeceased = (deceased: boolean) => set('deceased', deceased);
  const setGrave = (key: keyof GraveValues, value: string) => setGraveValues((v) => ({ ...v, [key]: value }));
  const chooseGrave = (value: string) => {
    const id = value === NEW_GRAVE ? newGraveId(graves) : value;
    setGraveId(id);
    setGraveValues(toGraveValues(graves[id]));
  };

  const [initial] = useState(() => JSON.stringify({ values, graveId, graveValues }));
  const changed = () => photoDraft.hasChanges() || JSON.stringify({ values, graveId, graveValues }) !== initial;
  useOpenForm({ isDirty: () => isNew || changed(), save: () => submit(), discard: onCancel });

  const submit = (event?: FormEvent): boolean => {
    event?.preventDefault();
    const found = validate(values, dateErrors, isUnknownPerson(person));
    setErrors(found);
    if (Object.keys(found).length) return false;
    // A placeholder saved with no name stays a placeholder: it keeps the gender-matching "Nieznany" name and no name parts, which would otherwise display as "?".
    const nameless = !fullName;
    const details: PersonDetails = { name: nameless ? unknownPersonName(values.gender ?? 'U') : fullName, honorific: nameless ? undefined : values.honorific.trim(), givenNames: nameless ? undefined : values.givenNames.trim(), birthSurname: nameless ? undefined : values.birthSurname.trim(), marriedSurname: nameless ? undefined : values.marriedSurname.trim(), gender: values.gender ?? 'U', birthDate: optional(values.birthDate), deathDate: values.deceased ? optional(values.deathDate) ?? (deceasedByAge(person) ? undefined : 'nieznana') : undefined, birthPlace: optional(values.birthPlace), deathPlace: values.deceased ? optional(values.deathPlace) : undefined, graveId: (values.deceased && graveId) || undefined, biography: optional(resolveTypedMentions(values.biography, people)) };
    const grave = values.deceased && graveId ? { id: graveId, details: { name: graveTitle(undefined, [...buriedWith, { ...person, ...details }]), cemetery: optional(graveValues.cemetery), info: optional(graveValues.info) } } : undefined;
    photoDraft.keep(values.deceased ? photoOwners : [person.id]);
    onSave(details, grave);
    return true;
  };

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) submit();
    // With changes, Escape is left to the panel, which asks before closing; dropping them on a single key press would lose typing for good.
    else if (event.key === 'Escape' && !changed()) { event.stopPropagation(); onCancel(); }
  };

  return (
    <form onSubmit={submit} onKeyDown={handleKeyDown} className="space-y-4" noValidate>
      <div className="grid grid-cols-[6rem_1fr] gap-3">
        <Field label="Tytuł">
          <input value={values.honorific} placeholder="np. ks., dr" onChange={(e) => set('honorific', e.target.value)} className={inputClass} />
        </Field>
        <Field label="Imiona" error={errors.givenNames}>
          <input autoFocus={focusOnOpen()} value={values.givenNames} onChange={(e) => set('givenNames', e.target.value)} aria-invalid={Boolean(errors.givenNames)} className={inputClass} />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Nazwisko">
          <input value={values.marriedSurname} onChange={(e) => set('marriedSurname', e.target.value)} className={inputClass} />
        </Field>
        <Field label="Nazwisko rodowe">
          <input value={values.birthSurname} onChange={(e) => set('birthSurname', e.target.value)} className={inputClass} />
        </Field>
      </div>
      <Field label="Płeć" error={errors.gender}>
        <div className={`grid ${isNew ? 'grid-cols-2' : 'grid-cols-3'} gap-1 rounded-md border p-0.5 ${errors.gender ? 'border-red-400' : 'border-zinc-200 dark:border-zinc-800'}`}>
          {(isNew ? (['M', 'F'] as const) : (['M', 'F', 'U'] as const)).map((g) => (
            <button key={g} type="button" onClick={() => set('gender', g)} className={`rounded px-2 py-1 text-xs font-medium transition-colors ${values.gender === g ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900' : 'text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800'}`}>{g === 'M' ? 'Mężczyzna' : g === 'F' ? 'Kobieta' : 'Nieznana'}</button>
          ))}
        </div>
      </Field>
      <Field label="Data urodzenia" error={dateErrors.birthDate ? undefined : errors.birthDate}>
        <DateField value={values.birthDate} onChange={(value, error) => setDate('birthDate', value, error)} invalid={Boolean(errors.birthDate)} />
      </Field>
      <Field label="Miejsce urodzenia">
        <input value={values.birthPlace} onChange={(e) => set('birthPlace', e.target.value)} className={inputClass} />
      </Field>
      <label className="flex w-fit items-center gap-1.5 text-xs text-zinc-600 select-none dark:text-zinc-400"><input type="checkbox" checked={values.deceased} onChange={(e) => setDeceased(e.target.checked)} className="size-3.5 accent-zinc-900 dark:accent-zinc-100" />Nie żyje</label>
      {values.deceased && (
        <div>
          <span className="mb-1 block truncate text-[11px] font-medium tracking-wider text-zinc-500 uppercase">Data śmierci</span>
          {/* "nieznana" marks a death with no known date; the field then starts empty. */}
          <DateField value={isUnknownDate(values.deathDate) ? '' : values.deathDate} onChange={(value, error) => setDate('deathDate', value, error)} invalid={Boolean(errors.deathDate)} />
          {!dateErrors.deathDate && errors.deathDate && <span className="mt-1 block text-xs text-red-600 dark:text-red-400">{errors.deathDate}</span>}
        </div>
      )}
      {values.deceased && (
        <Field label="Miejsce śmierci">
          <input value={values.deathPlace} onChange={(e) => set('deathPlace', e.target.value)} className={inputClass} />
        </Field>
      )}
      {gravesEnabled && values.deceased && <GraveField person={person} people={people} graves={graves} graveId={graveId} isNewGrave={isNewGrave} values={graveValues} buriedWith={buriedWith} withPhotos={notionPageId !== undefined} onChoose={chooseGrave} onChange={setGrave} />}
      <Field label="Biografia">
        <MentionTextarea value={values.biography} onChange={(value) => set('biography', value)} people={people} excludeId={person.id} rows={6} className={`${inputClass} resize-y leading-relaxed`} />
      </Field>
      <div className="flex items-center justify-end gap-2 pt-1">
        <button type="button" onClick={onCancel} className="h-8 rounded-md px-3 text-xs font-medium text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-900">Anuluj</button>
        <button type="submit" className="h-8 rounded-md bg-zinc-900 px-3 text-xs font-medium text-white hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300">Zapisz</button>
      </div>
    </form>
  );
}

function GraveField({ person, people, graves, graveId, isNewGrave, values, buriedWith, withPhotos, onChoose, onChange }: { person: Person; people: PeopleById; graves: Record<string, GraveDetails>; graveId: string; isNewGrave: boolean; values: GraveValues; buriedWith: Person[]; withPhotos: boolean; onChoose: (value: string) => void; onChange: (key: keyof GraveValues, value: string) => void }) {
  // Ranked by kinship to the person being edited: they are most often buried with a spouse, parent or child.
  const groups = useMemo(() => cemeteryGroups(people, graves, closenessTo(people, person.id)), [people, graves, person.id]);
  const label = (id: string, grave: GraveDetails) => graveTitle(grave, buriedIn(people, id));
  return (
    <fieldset className="space-y-3 rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
      <Field label="Grób">
        <select value={isNewGrave ? NEW_GRAVE : graveId} onChange={(e) => onChoose(e.target.value)} className={inputClass}>
          <option value="">— brak —</option>
          {groups.map((group) => <optgroup key={group.cemetery} label={group.cemetery}>{group.graves.map(({ id, grave }) => <option key={id} value={id}>{label(id, grave)}</option>)}</optgroup>)}
          <option value={NEW_GRAVE}>+ Nowy grób…</option>
        </select>
      </Field>
      {graveId && (
        <>
          {buriedWith.length > 0 && <p className="-mt-1 text-xs text-zinc-500">Wspólny z: <span className="font-medium text-zinc-700 dark:text-zinc-300">{buriedWith.map(displayName).join(', ')}</span>. Zmiany poniżej dotyczą wszystkich pochowanych w tym grobie.</p>}
          <Field label="Cmentarz">
            <CemeteryInput value={values.cemetery} onChange={(value) => onChange('cemetery', value)} graves={graves} className={inputClass} />
          </Field>
          <Field label="Informacje">
            <textarea value={values.info} onChange={(e) => onChange('info', e.target.value)} rows={3} className={`${inputClass} resize-y leading-relaxed`} />
          </Field>
          {withPhotos && <PhotoField label="Zdjęcie nagrobka"><PhotoGallery personId={graveId} property={GRAVES.photos} addLabel="Dodaj zdjęcie nagrobka" /></PhotoField>}
        </>
      )}
    </fieldset>
  );
}
