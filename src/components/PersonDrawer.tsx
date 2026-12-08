import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Cake, Flower2, Hourglass, Link2, Pencil, Trash2, Users, Waypoints, X } from 'lucide-react';
import type { Gender, GraveDetails, PeopleById, Person, UnionDetails } from '../types/person';
import { siblingIds, type NewPersonNames, type PersonDetails, type RelativeKind } from '../lib/treeEdits';
import { computeAge, formatDate, formatLifeYears, hasKnownDate, isDeceased } from '../lib/dates';
import { relativesOf } from '../lib/relationships';
import { Avatar } from './Avatar';
import { displayName, nameWithoutHonorific, maidenName, type UnknownRelativeKind } from '../lib/names';
import { GenderBadge } from './GenderBadge';
import { IconButton } from './IconButton';
import { PersonForm } from './PersonForm';
import { RelativeList, type RelativeEditing } from './RelativeList';
import { countOf } from '../lib/plural';
import { GRAVES } from '../lib/notion/notionMapping';
import { buriedIn } from '../lib/graves';
import { PhotoGallery } from './PhotoGallery';
import { EnableSharedPhotos, SharedPhotoGallery } from './SharedPhotoGallery';
import { LinkedText } from './LinkedText';
import { MentionText } from './MentionText';
import { mentionsOf } from '../lib/mentions';
import { usePhotosContext } from '../hooks/usePhotoQueue';
import { DEFAULT_DRAWER_WIDTH, useDrawerWidth } from '../hooks/useDrawerWidth';
import { useBackHandler } from '../hooks/useBackHandler';
import { isPhoneLayout } from '../lib/familyView';

export interface PersonEditActions {
  onStartEdit: () => void;
  onCancelEdit: () => void;
  onSaveDetails: (details: PersonDetails, grave?: { id: string; details: GraveDetails }) => void;
  onDelete: () => void;
  onAddRelation: (kind: RelativeKind, otherId: string, secondParentId?: string | null, siblingIds?: string[]) => string | null;
  onCreateRelative: (kind: RelativeKind, names: NewPersonNames, gender: Gender, secondParentId?: string | null, siblingIds?: string[]) => string | null;
  onCreateUnknownRelative: (kind: UnknownRelativeKind, gender: Gender, secondParentId?: string | null, siblingIds?: string[]) => string | null;
  onRemoveRelation: (kind: RelativeKind, otherId: string) => void;
}

interface PersonDrawerProps {
  person: Person | null;
  open: boolean;
  editing: boolean;
  people: PeopleById;
  graves: Record<string, GraveDetails>;
  gravesEnabled: boolean;
  describeUnion?: (personId: string, spouseId: string) => string | undefined;
  unions: { get: (personId: string, spouseId: string) => UnionDetails | undefined; save: (personId: string, spouseId: string, details: UnionDetails) => void };
  actions: PersonEditActions;
  onSelect: (id: string) => void;
  onFocus: (id: string) => void;
  onShowFamily: (id: string) => void;
  isNew?: boolean;
  relationToMe?: string;
  // undefined: the tree is not linked to Notion; null: this person has no Notion page yet.
  notionPageId?: string | null;
  onShowConnection?: (id: string) => void;
  // Opens a picker for the other person and then a connection tab between the two.
  onConnectWith?: (id: string) => void;
  onClose: () => void;
}

function Fact({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="flex gap-3 py-2">
      <div className="mt-0.5 text-zinc-400">{icon}</div>
      <div className="min-w-0">
        <div className="text-[11px] tracking-wider text-zinc-500 uppercase">{label}</div>
        <div className="text-sm">{children}</div>
      </div>
    </div>
  );
}

// The gender a new relative most likely has when it is the counterpart of someone known: the other parent, or a partner.
function oppositeGender(gender: Gender | undefined): Gender | undefined {
  return gender === 'M' ? 'F' : gender === 'F' ? 'M' : undefined;
}

function withPlace(date: string | undefined, place: string | undefined) {
  const knownDate = hasKnownDate(date);
  return (
    <>
      {knownDate && formatDate(date)}
      {place && <span className={knownDate ? 'text-zinc-500' : undefined}>{knownDate ? ' · ' : ''}{place}</span>}
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-1.5 text-[11px] font-medium tracking-wider text-zinc-500 uppercase">{title}</h3>
      {children}
    </section>
  );
}

function PersonDetailsView({ person, people, graves, relationToMe, actions, onSelect }: { person: Person; people: PeopleById; graves: Record<string, GraveDetails>; relationToMe?: string; actions?: ReactNode; onSelect: (id: string) => void }) {
  const { listing, queue, shared, createSharedDatabase } = usePhotosContext();
  const hasPhotos = (ownerId: string, property: string) => Boolean(listing[ownerId]?.[property]?.length) || queue.ops.some((op) => op.kind === 'add' && op.personId === ownerId && op.property === property);
  const grave = person.graveId ? graves[person.graveId] : undefined;
  const buriedWith = person.graveId ? buriedIn(people, person.graveId).filter((other) => other.id !== person.id) : [];
  const age = computeAge(person);
  const showBorn = hasKnownDate(person.birthDate) || Boolean(person.birthPlace);
  const showDied = hasKnownDate(person.deathDate) || Boolean(person.deathPlace);
  const mentions = useMemo(() => mentionsOf(people, person.id), [people, person.id]);
  return (
    <>
      <div className="flex items-center gap-4">
        <Avatar name={nameWithoutHonorific(person)} gender={person.gender} size="lg" deceased={isDeceased(person)} />
        <div className="min-w-0">
          <h2 className="text-lg leading-tight font-semibold break-words">{displayName(person)}</h2>
          {maidenName(person) && <div className="mt-0.5 text-sm text-zinc-500">z domu {maidenName(person)}</div>}
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs text-zinc-500">{formatLifeYears(person)}</span>
            <GenderBadge gender={person.gender} withTitle />
          </div>
          {relationToMe && <div className="mt-1.5 text-xs text-zinc-500 dark:text-zinc-400" title="Powiązanie ze mną">{relationToMe}</div>}
        </div>
      </div>
      {actions}

      {(showBorn || showDied || age !== undefined) && (
        <div className="divide-y divide-zinc-100 rounded-lg border border-zinc-200 px-3 dark:divide-zinc-900 dark:border-zinc-800">
          {showBorn && <Fact icon={<Cake className="size-4" />} label="Urodziny">{withPlace(person.birthDate, person.birthPlace)}</Fact>}
          {showDied && <Fact icon={<Flower2 className="size-4" />} label="Śmierć">{withPlace(person.deathDate, person.deathPlace)}</Fact>}
          {age !== undefined && <Fact icon={<Hourglass className="size-4" />} label={isDeceased(person) ? 'Wiek w chwili śmierci' : 'Wiek'}>{age.approximate ? '~' : ''}{countOf(age.years, 'rok', 'lata', 'lat')}</Fact>}
        </div>
      )}

      {person.biography && <Section title="Biografia"><p className="text-sm leading-relaxed whitespace-pre-wrap text-zinc-700 dark:text-zinc-300"><MentionText text={person.biography} people={people} onSelect={onSelect} /></p></Section>}

      {mentions.length > 0 && (
        <Section title="Wzmianki w innych biografiach">
          <ul className="space-y-2">
            {mentions.map(({ person: author, excerpt }, index) => (
              <li key={`${author.id}:${index}`}>
                <button type="button" onClick={() => onSelect(author.id)} className="w-full rounded-lg border border-zinc-200 px-3 py-2 text-left transition-colors hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-900">
                  <span className="block text-xs font-medium text-zinc-800 dark:text-zinc-200">{displayName(author)} <span className="font-normal text-zinc-500">{formatLifeYears(author)}</span></span>
                  <span className="mt-0.5 block text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">„{excerpt}”</span>
                </button>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {shared && <Section title="Zdjęcia"><SharedPhotoGallery personId={person.id} people={people} onSelectPerson={onSelect} /></Section>}
      {createSharedDatabase && <Section title="Wspólne zdjęcia"><EnableSharedPhotos create={createSharedDatabase} /></Section>}

      {grave && person.graveId && (
        <Section title="Pochówek">
          <div className="space-y-2">
            {grave.cemetery && <p className="text-sm font-medium text-zinc-800 dark:text-zinc-200">{grave.cemetery}</p>}
            {grave.info && <p className="text-sm leading-relaxed whitespace-pre-wrap text-zinc-700 dark:text-zinc-300"><LinkedText text={grave.info} /></p>}
            {hasPhotos(person.graveId, GRAVES.photos) && <PhotoGallery personId={person.graveId} property={GRAVES.photos} />}
            {buriedWith.length > 0 && (
              <p className="text-xs text-zinc-500">
                Pochowani razem:{' '}
                {buriedWith.map((other, index) => <span key={other.id}>{index > 0 && ', '}<button type="button" onClick={() => onSelect(other.id)} className="font-medium text-zinc-700 underline decoration-zinc-300 underline-offset-2 hover:decoration-zinc-500 dark:text-zinc-300 dark:decoration-zinc-600">{displayName(other)}</button></span>)}
              </p>
            )}
          </div>
        </Section>
      )}
    </>
  );
}

function DeleteConfirmation({ person, onCancel, onConfirm }: { person: Person; onCancel: () => void; onConfirm: () => void }) {
  return (
    <div role="alertdialog" aria-label={`Usuń: ${person.name}`} className="rounded-lg border border-red-200 bg-red-50 p-3 dark:border-red-900/60 dark:bg-red-950/40">
      <p className="text-sm font-medium text-red-800 dark:text-red-200">Usunąć: {displayName(person)}?</p>
      <p className="mt-1 text-xs text-red-700/80 dark:text-red-300/80">Możesz to cofnąć.</p>
      <div className="mt-3 flex justify-end gap-2">
        <button type="button" autoFocus onClick={onCancel} className="h-7 rounded-md px-3 text-xs font-medium text-zinc-700 hover:bg-red-100 dark:text-zinc-300 dark:hover:bg-red-900/40">Anuluj</button>
        <button type="button" onClick={onConfirm} className="h-7 rounded-md bg-red-600 px-3 text-xs font-medium text-white hover:bg-red-700">Usuń</button>
      </div>
    </div>
  );
}

function DrawerBody({ person, people, graves, gravesEnabled, editing, isNew, describeUnion, unions, relationToMe, notionPageId, onShowConnection, onConnectWith, actions, onSelect, onShowFamily, onClose }: Omit<PersonDrawerProps, 'person' | 'open'> & { person: Person }) {
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const siblings = useMemo(() => siblingIds(people, person.id), [people, person.id]);
  const siblingsWithoutSecondParent = useMemo(() => siblings.flatMap((id) => { const sibling = people.get(id); return sibling && sibling.parents.length < 2 ? [{ id, label: displayName(sibling) }] : []; }), [people, siblings]);
  const exclude = useMemo(() => new Set([person.id, ...relativesOf(person), ...siblings]), [person, siblings]);

  const relationEditing = (kind: RelativeKind, addLabel: string, canAdd = true): RelativeEditing => ({ exclude, addLabel, canAdd, onAdd: (id) => actions.onAddRelation(kind, id), onCreate: (names, gender) => actions.onCreateRelative(kind, names, gender), onRemove: (id) => actions.onRemoveRelation(kind, id) });

  return (
    <>
      <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-2 dark:border-zinc-800">
        <span className="font-mono text-[11px] text-zinc-400 max-sm:invisible">id: {person.id}</span>
        <div className="flex items-center gap-1">
          {!editing && <IconButton label="Edytuj dane" onClick={actions.onStartEdit}><Pencil className="size-4" /></IconButton>}
          <IconButton label="Usuń osobę" onClick={() => setConfirmingDelete(true)}><Trash2 className="size-4" /></IconButton>
          <IconButton label="Zamknij" onClick={onClose}><X className="size-4" /></IconButton>
        </div>
      </div>
      <div className="flex-1 space-y-6 overflow-y-auto p-5">
        {confirmingDelete && <DeleteConfirmation person={person} onCancel={() => setConfirmingDelete(false)} onConfirm={actions.onDelete} />}
        {editing ? <PersonForm person={person} isNew={isNew} notionPageId={notionPageId} people={people} graves={graves} gravesEnabled={gravesEnabled} onSave={actions.onSaveDetails} onCancel={actions.onCancelEdit} /> : <PersonDetailsView person={person} people={people} graves={graves} relationToMe={relationToMe} onSelect={onSelect} actions={(
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => onShowFamily(person.id)} className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-zinc-900 px-3 text-xs font-medium text-white transition-colors hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300 ${onShowConnection && relationToMe ? '' : 'col-span-2'}`}>
              <Users className="size-3.5" />
              Drzewo tej osoby
            </button>
            {onShowConnection && relationToMe && (
              <button type="button" onClick={() => onShowConnection(person.id)} className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800">
                <Link2 className="size-3.5" />
                Powiązanie ze mną
              </button>
            )}
            {onConnectWith && (
              <button type="button" onClick={() => onConnectWith(person.id)} className="col-span-2 inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800">
                <Waypoints className="size-3.5" />
                Powiązanie z inną osobą
              </button>
            )}
          </div>
        )} />}
        {!editing && <div className="space-y-4">
          <RelativeList title="Rodzice" relation="parent" ids={person.parents} people={people} onSelect={onSelect} editing={{ ...relationEditing('parents', 'Dodaj rodzica', person.parents.length < 2), onAdd: (id, _, siblingIds) => actions.onAddRelation('parents', id, null, siblingIds), onCreate: (names, gender, _, siblingIds) => actions.onCreateRelative('parents', names, gender, null, siblingIds), unknown: { kind: 'parents', onCreate: (gender, _, siblingIds) => actions.onCreateUnknownRelative('parents', gender, null, siblingIds) }, alsoForSiblings: siblingsWithoutSecondParent, presetGender: person.parents.length === 1 ? oppositeGender(people.get(person.parents[0]!)?.gender) : undefined }} />
          <RelativeList title="Związki" relation="spouse" ids={person.spouses} people={people} onSelect={onSelect} editing={{ ...relationEditing('spouses', 'Dodaj partnera'), unknown: { kind: 'spouses', onCreate: (gender) => actions.onCreateUnknownRelative('spouses', gender) }, presetGender: oppositeGender(person.gender) }} describe={describeUnion ? (spouseId) => describeUnion(person.id, spouseId) : undefined} unionEditor={{ get: (spouseId) => unions.get(person.id, spouseId), save: (spouseId, details) => unions.save(person.id, spouseId, details) }} />
          <RelativeList title="Rodzeństwo" ids={siblings} people={people} onSelect={onSelect} editing={{ ...relationEditing('siblings', 'Dodaj rodzeństwo'), unknown: { kind: 'siblings', onCreate: (gender) => actions.onCreateUnknownRelative('siblings', gender) } }} />
          <RelativeList title="Dzieci" relation="child" ids={person.children} people={people} onSelect={onSelect} editing={{ ...relationEditing('children', 'Dodaj dziecko'), secondParents: person.spouses.filter((id) => people.has(id)).map((id) => ({ id, label: displayName(people.get(id)!) })), onAdd: (id, secondParentId) => actions.onAddRelation('children', id, secondParentId), onCreate: (names, gender, secondParentId) => actions.onCreateRelative('children', names, gender, secondParentId), unknown: { kind: 'children', onCreate: (gender, secondParentId) => actions.onCreateUnknownRelative('children', gender, secondParentId) } }} />
        </div>}
      </div>
    </>
  );
}

const RESIZE_STEP = 24;
const SHEET_TAP_PX = 6;
const SHEET_SWIPE_PX = 40;
const SHEET_SCROLL_EXPAND_PX = 8;

// The panel's left edge: drag it, or focus it and use the arrow keys, to set the width; a double click restores the default.
function ResizeHandle({ panel, width, onResize }: { panel: React.RefObject<HTMLElement | null>; width: number; onResize: (width: number, persist?: boolean) => void }) {
  const widthFor = (clientX: number) => panel.current!.getBoundingClientRect().right - clientX;
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Szerokość panelu"
      aria-valuenow={width}
      tabIndex={0}
      title="Przeciągnij, aby zmienić szerokość (dwuklik: domyślna)"
      onPointerDown={(event) => { event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); }}
      onPointerMove={(event) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) onResize(widthFor(event.clientX), false); }}
      onPointerUp={(event) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) onResize(widthFor(event.clientX)); }}
      onDoubleClick={() => onResize(DEFAULT_DRAWER_WIDTH)}
      onKeyDown={(event) => {
        if (event.key === 'ArrowLeft') { event.preventDefault(); onResize(width + RESIZE_STEP); }
        else if (event.key === 'ArrowRight') { event.preventDefault(); onResize(width - RESIZE_STEP); }
      }}
      className="group/resize absolute inset-y-0 -left-1.5 z-10 hidden w-3 cursor-col-resize touch-none outline-none sm:block"
    >
      <div className="mx-auto h-full w-0.5 bg-transparent transition-colors group-hover/resize:bg-zinc-300 group-focus-visible/resize:bg-zinc-400 group-active/resize:bg-zinc-400 dark:group-hover/resize:bg-zinc-700 dark:group-active/resize:bg-zinc-600" />
    </div>
  );
}

export function PersonDrawer({ person, open, ...rest }: PersonDrawerProps) {
  const { onClose } = rest;
  const panelRef = useRef<HTMLElement>(null);
  const { width, setWidth } = useDrawerWidth();
  // On a phone the panel is a sheet over the lower half, so the tree and its highlighted relatives stay in view; it is pulled up for the rest,
  // and editing always uses the whole height.
  const [expanded, setExpanded] = useState(false);
  const full = expanded || rest.editing;
  useEffect(() => { if (!open) setExpanded(false); }, [open]);
  useBackHandler(open, 1, () => { if (expanded && !rest.editing && isPhoneLayout()) setExpanded(false); else onClose(); return true; });
  const [dragOffset, setDragOffset] = useState(0);
  const drag = useRef<{ pointerId: number; startY: number } | null>(null);
  const endDrag = (clientY: number) => {
    const dy = clientY - drag.current!.startY;
    drag.current = null;
    setDragOffset(0);
    if (Math.abs(dy) < SHEET_TAP_PX) setExpanded(!full);
    else if (dy < -SHEET_SWIPE_PX) setExpanded(true);
    else if (dy > SHEET_SWIPE_PX) { if (full && !rest.editing) setExpanded(false); else onClose(); }
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const inField = event.target instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target.tagName);
      if (event.key === 'Escape' && !inField) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  // Visibility is only transitioned on close (to keep the panel visible while it slides out); on open it must flip immediately so autoFocus inside works.
  return (
    <aside ref={panelRef} inert={!open} onScrollCapture={(event) => { if (!full && (event.target as HTMLElement).scrollTop > SHEET_SCROLL_EXPAND_PX) setExpanded(true); }} style={{ '--drawer-width': `${width}px`, ...(dragOffset ? { translate: `0 ${Math.max(0, dragOffset)}px`, transition: 'none' } : {}) } as CSSProperties} className={`absolute inset-y-0 right-0 z-30 flex w-full flex-col border-l border-zinc-200 bg-white duration-300 ease-out sm:w-(--drawer-width) sm:max-w-[75%] max-sm:top-auto max-sm:rounded-t-2xl max-sm:border-t max-sm:border-l-0 dark:border-zinc-800 dark:bg-zinc-950 ${full ? 'max-sm:h-full' : 'max-sm:h-[48%]'} ${open ? 'visible translate-x-0 shadow-2xl transition-[translate,box-shadow,height]' : 'pointer-events-none invisible translate-x-full max-sm:translate-x-0 max-sm:translate-y-full transition-[translate,box-shadow,visibility]'}`}>
      <ResizeHandle panel={panelRef} width={width} onResize={setWidth} />
      <div role="button" tabIndex={-1} aria-label={full ? 'Zwiń panel' : 'Rozwiń panel'} onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); drag.current = { pointerId: event.pointerId, startY: event.clientY }; }} onPointerMove={(event) => { if (drag.current?.pointerId === event.pointerId) setDragOffset(event.clientY - drag.current.startY); }} onPointerUp={(event) => { if (drag.current?.pointerId === event.pointerId) endDrag(event.clientY); }} onPointerCancel={() => { drag.current = null; setDragOffset(0); }} className="flex h-6 shrink-0 cursor-grab touch-none items-center justify-center sm:hidden">
        <span className="h-1 w-10 rounded-full bg-zinc-300 dark:bg-zinc-700" />
      </div>
      {person && <DrawerBody key={person.id} person={person} {...rest} />}

    </aside>
  );
}
