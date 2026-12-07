import { useMemo, useState, type FormEvent } from 'react';
import { Search, UserPlus } from 'lucide-react';
import type { Gender, PeopleById } from '../types/person';
import type { NewPersonNames } from '../lib/treeEdits';
import { formatLifeYears, isDeceased } from '../lib/dates';
import { searchPeople } from '../lib/search';
import { Avatar } from './Avatar';
import { displayName, nameWithoutHonorific, type UnknownRelativeKind } from '../lib/names';

const MAX_RESULTS = 6;

const inputClass = 'w-full rounded-md border border-zinc-200 bg-white px-2 py-1 text-xs outline-none focus:border-zinc-400 focus:ring-2 focus:ring-zinc-200 dark:border-zinc-700 dark:bg-zinc-950 dark:focus:ring-zinc-800';
const labelClass = 'mb-0.5 block text-[10px] font-medium tracking-wider text-zinc-500 uppercase';

interface RelativePickerProps {
  people: PeopleById;
  exclude: ReadonlySet<string>;
  placeholder: string;
  onPick: (id: string, secondParentId?: string | null, siblingIds?: string[]) => string | null;
  onCreate: (names: NewPersonNames, gender: Gender, secondParentId?: string | null, siblingIds?: string[]) => string | null;
  presetGender?: Gender;
  secondParents?: { id: string; label: string }[];
  unknown?: UnknownRelativeOption;
  // Siblings who can be given the same new parent; all are preselected and can be deselected.
  alsoForSiblings?: { id: string; label: string }[];
  onClose: () => void;
}

export interface UnknownRelativeOption {
  kind: UnknownRelativeKind;
  onCreate: (gender: Gender, secondParentId?: string | null, siblingIds?: string[]) => string | null;
}

export function RelativePicker({ people, exclude, placeholder, onPick, onCreate, presetGender, secondParents, unknown, alsoForSiblings, onClose }: RelativePickerProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const results = useMemo(() => searchPeople(people, query, MAX_RESULTS, exclude), [people, query, exclude]);
  // The new-person form (opened first) or, when null, the search. A name left empty is unknown.
  const emptyDraft = () => ({ givenNames: '', surname: '', gender: presetGender ?? null });
  const [draft, setDraft] = useState<{ givenNames: string; surname: string; gender: Gender | null } | null>(emptyDraft);
  const [secondParentId, setSecondParentId] = useState<string | null>(secondParents?.[0]?.id ?? null);
  const [siblingIds, setSiblingIds] = useState<string[]>(() => alsoForSiblings?.map((sibling) => sibling.id) ?? []);
  const toggleSibling = (id: string) => setSiblingIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  const optionCount = results.length;

  const choose = (index: number) => {
    const person = results[index];
    const failure = person ? onPick(person.id, secondParentId, siblingIds) : null;
    if (failure) setError(failure); else onClose();
  };

  const draftGivenNames = draft?.givenNames.trim() ?? '';
  const draftSurname = draft?.surname.trim() ?? '';
  // With neither name known the person can only be a placeholder, which exists just for parents and children.
  const nameless = !!draft && !draftGivenNames && !draftSurname;
  const canCreate = !!draft?.gender && (!nameless || !!unknown);
  const create = (event: FormEvent) => {
    event.preventDefault();
    if (!draft?.gender || !canCreate) return;
    if (nameless) { createUnknown(draft.gender); return; }
    const failure = onCreate({ givenNames: draftGivenNames, surname: draftSurname }, draft.gender, secondParentId, siblingIds);
    if (failure) setError(failure); else onClose();
  };

  const createUnknown = (gender: Gender) => {
    const failure = unknown?.onCreate(gender, secondParentId, siblingIds);
    if (failure) setError(failure); else onClose();
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') { event.preventDefault(); setActiveIndex((i) => Math.min(i + 1, optionCount - 1)); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); setActiveIndex((i) => Math.max(i - 1, 0)); }
    else if (event.key === 'Enter') { event.preventDefault(); if (optionCount) choose(activeIndex); }
    else if (event.key === 'Escape') { event.stopPropagation(); onClose(); }
  };

  const optionClass = (index: number) => `flex w-full cursor-pointer items-center gap-2.5 rounded px-2 py-1.5 text-left ${index === activeIndex ? 'bg-zinc-100 dark:bg-zinc-800' : ''}`;

  return (
    // A mouse press on a label or empty space would otherwise blur the input with nothing focusable to receive focus, and the blur closes the picker.
    // The blur check waits a tick because switching between the search box and the new-person form removes the focused field before the other one takes focus.
    <div onMouseDown={(e) => { if (!(e.target as HTMLElement).closest('input')) e.preventDefault(); }} onBlur={(e) => { const container = e.currentTarget; window.setTimeout(() => { if (!container.contains(document.activeElement)) onClose(); }); }} className="mb-2 rounded-md border border-zinc-300 bg-white p-1 shadow-sm dark:border-zinc-700 dark:bg-zinc-900">
      <div role="tablist" aria-label="Wyszukaj albo dodaj" className="mb-1 grid grid-cols-2 gap-0.5 rounded-md bg-zinc-100 p-0.5 dark:bg-zinc-800">
        {([['add', 'Dodaj nową osobę', UserPlus], ['search', 'Wyszukaj', Search]] as const).map(([mode, label, Icon]) => {
          const active = (mode === 'add') === (draft !== null);
          return <button key={mode} type="button" role="tab" aria-selected={active} onClick={() => setDraft(mode === 'add' ? draft ?? emptyDraft() : null)} className={`inline-flex items-center justify-center gap-1.5 rounded px-2 py-1 text-xs font-medium transition-colors ${active ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-950 dark:text-zinc-100' : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100'}`}><Icon className="size-3.5" />{label}</button>;
        })}
      </div>
      {secondParents && secondParents.length > 0 && (
        <div className="flex flex-wrap items-center gap-1 border-b border-zinc-100 px-1.5 pt-0.5 pb-1.5 dark:border-zinc-800">
          <span className="mr-0.5 text-[11px] text-zinc-500">Drugi rodzic:</span>
          {[...secondParents, { id: '', label: 'brak' }].map((option) => {
            const active = (secondParentId ?? '') === option.id;
            return <button key={option.id || 'none'} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => setSecondParentId(option.id || null)} className={`max-w-44 truncate rounded-full border px-2 py-0.5 text-[11px] transition-colors ${active ? 'border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-900' : 'border-zinc-200 text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800'}`}>{option.label}</button>;
          })}
        </div>
      )}
      {alsoForSiblings && alsoForSiblings.length > 0 && (
        <div className="flex flex-wrap items-center gap-1 border-b border-zinc-100 px-1.5 pt-0.5 pb-1.5 dark:border-zinc-800">
          <span className="mr-0.5 text-[11px] text-zinc-500">Także dla rodzeństwa:</span>
          {alsoForSiblings.map((sibling) => {
            const active = siblingIds.includes(sibling.id);
            return <button key={sibling.id} type="button" aria-pressed={active} onMouseDown={(e) => e.preventDefault()} onClick={() => toggleSibling(sibling.id)} className={`max-w-44 truncate rounded-full border px-2 py-0.5 text-[11px] transition-colors ${active ? 'border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-900' : 'border-zinc-200 text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800'}`}>{sibling.label}</button>;
          })}
        </div>
      )}
      {!draft && (
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-zinc-400" />
          <input autoFocus value={query} onChange={(e) => { setQuery(e.target.value); setActiveIndex(0); setError(null); }} onKeyDown={handleKeyDown} placeholder={placeholder} className="h-8 w-full bg-transparent pr-2 pl-7 text-sm outline-none placeholder:text-zinc-400" />
        </div>
      )}
      {(optionCount > 0 || error || draft || query.trim()) && (
        <ul className="mt-1 border-t border-zinc-100 pt-1 dark:border-zinc-800">
          {results.map((person, index) => (
            <li key={person.id}>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => choose(index)} onMouseEnter={() => setActiveIndex(index)} className={optionClass(index)}>
                <Avatar name={nameWithoutHonorific(person)} gender={person.gender} size="sm" deceased={isDeceased(person)} />
                <span className="min-w-0 flex-1 truncate text-sm">{displayName(person)}</span>
                <span className="font-mono text-[11px] text-zinc-500">{formatLifeYears(person)}</span>
              </button>
            </li>
          ))}
          {draft && (
            <li>
              <form onSubmit={create} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }} className="space-y-2.5 px-2 py-2">
                <div className="grid grid-cols-2 gap-2">
                  <label className="block"><span className={labelClass}>Imiona</span><input autoFocus value={draft.givenNames} placeholder="nieznane" onChange={(e) => setDraft({ ...draft, givenNames: e.target.value })} className={`${inputClass} placeholder:italic`} /></label>
                  <label className="block"><span className={labelClass}>Nazwisko</span><input value={draft.surname} placeholder="nieznane" onChange={(e) => setDraft({ ...draft, surname: e.target.value })} className={`${inputClass} placeholder:italic`} /></label>
                </div>
                <div>
                  <span className={labelClass}>Płeć</span>
                  <div className={`grid grid-cols-3 gap-0.5 rounded-md border border-zinc-200 p-0.5 dark:border-zinc-700`}>
                    {(['M', 'F', 'U'] as const).map((g) => (
                      <button key={g} type="button" onClick={() => setDraft({ ...draft, gender: g })} className={`rounded px-2 py-1 text-xs font-medium transition-colors ${draft.gender === g ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900' : 'text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800'}`}>{g === 'M' ? 'Mężczyzna' : g === 'F' ? 'Kobieta' : 'Nieznana'}</button>
                    ))}
                  </div>
                </div>
                {/* Utwórz is only marked disabled: a disabled button gets no mouse events, so pressing it would blur the picker and close it. */}
                <div className="flex items-center gap-1">
                  <button type="button" onClick={onClose} className="ml-auto h-7 shrink-0 rounded-md px-2.5 text-xs font-medium text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800">Anuluj</button>
                  <button type="submit" aria-disabled={!canCreate} className="h-7 shrink-0 rounded-md bg-zinc-900 px-3 text-xs font-medium text-white hover:bg-zinc-700 aria-disabled:cursor-default aria-disabled:opacity-40 aria-disabled:hover:bg-zinc-900 dark:aria-disabled:hover:bg-zinc-100 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300">Utwórz</button>
                </div>
              </form>
            </li>
          )}
          {!draft && query.trim() && results.length === 0 && <li className="px-2 py-1.5 text-xs text-zinc-500">Nie znaleziono. Nową osobę dodasz w zakładce „Dodaj nową osobę”.</li>}
          {error && <li className="px-2 py-1.5 text-xs text-red-600 dark:text-red-400">{error}</li>}
        </ul>
      )}
    </div>
  );
}
