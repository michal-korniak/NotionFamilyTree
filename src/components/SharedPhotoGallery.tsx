import { useMemo, useRef, useState } from 'react';
import { ImagePlus, Loader2, UserPlus, X } from 'lucide-react';
import type { PeopleById } from '../types/person';
import { usePhotosContext } from '../hooks/usePhotoQueue';
import { PHOTOS } from '../lib/notion/notionMapping';
import { newPhotoId, peopleOnPhoto, photosOfPerson } from '../lib/photos';
import { displayName } from '../lib/names';
import { ConfirmDialog } from './ConfirmDialog';
import { PersonPickDialog } from './PersonPickDialog';
import { PhotoTile, type ShownPhoto } from './PhotoGallery';
import { PhotoViewer } from './PhotoViewer';

interface SharedPhotoGalleryProps {
  personId: string;
  people: PeopleById;
  onSelectPerson: (id: string) => void;
}

// Photos from the Zdjęcia database that show this person. A photo added here starts with just this person on it; the viewer lists everyone
// on it and lets more people be tagged, after which it shows in their galleries too.
export function SharedPhotoGallery({ personId, people, onSelectPerson }: SharedPhotoGalleryProps) {
  const { queue, cache, listing, openFull, shared } = usePhotosContext();
  const [viewingId, setViewingId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const photos = useMemo(() => shared?.photos ?? {}, [shared?.photos]);

  const shown = useMemo<ShownPhoto[]>(() => photosOfPerson(photos, personId).map((id) => {
    const pending = queue.ops.find((op) => op.kind === 'add' && op.personId === id);
    if (pending?.kind === 'add') return { id, pendingId: pending.id, name: pending.filename, blob: pending.thumb ?? pending.blob, full: pending.blob };
    const stored = listing[id]?.[PHOTOS.file]?.[0];
    return stored ? { id, key: stored.key, name: stored.name } : { id, name: 'Zdjęcie' };
  }), [photos, personId, queue.ops, listing]);

  const viewingIndex = shown.findIndex((photo) => photo.id === viewingId);
  const viewing = shown[viewingIndex];
  const step = (by: number) => setViewingId(shown[(viewingIndex + by + shown.length) % shown.length]!.id);
  const navigation = shown.length > 1 ? { counter: `${viewingIndex + 1} / ${shown.length}`, onPrevious: () => step(-1), onNext: () => step(1) } : {};
  const loadViewing = useMemo(() => {
    if (!viewing) return null;
    if (viewing.full) { const full = viewing.full; return () => Promise.resolve(URL.createObjectURL(full)); }
    const { id, key } = viewing;
    return key ? () => openFull(id, key) : () => Promise.reject(new Error('To zdjęcie nie ma pliku w Notion.'));
  }, [viewing, openFull]);

  if (!shared) return null;

  const add = async (file: File) => {
    setAdding(true);
    setError(null);
    try {
      const id = newPhotoId(photos);
      await queue.add(id, PHOTOS.file, file);
      shared.update(id, { people: [personId] });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setAdding(false);
    }
  };

  // Taking the last person off a photo removes the photo; a file not saved yet is simply forgotten.
  const removeFromPerson = (id: string) => {
    const photo = photos[id];
    if (!photo) return;
    const others = photo.people.filter((other) => other !== personId);
    if (peopleOnPhoto({ people: others }, people).length) { const { [personId]: _, ...positions } = photo.positions ?? {}; shared.update(id, { ...photo, people: others, positions }); return; }
    void queue.drop(queue.ops.filter((op) => op.personId === id).map((op) => op.id));
    shared.update(id, null);
  };

  const removingOthers = removingId ? peopleOnPhoto(photos[removingId], people).filter((id) => id !== personId) : [];

  return (
    <div className="space-y-2">
      {shown.length > 0 && (
        <ul className="grid grid-cols-3 gap-2">
          {shown.map((photo) => <PhotoTile key={photo.id} photo={photo} cached={photo.key ? cache.cached.has(photo.key) : false} failed={!cache.syncing} onOpen={() => setViewingId(photo.id)} onRemove={() => setRemovingId(photo.id)} />)}
        </ul>
      )}
      <button type="button" onClick={() => inputRef.current?.click()} disabled={adding} className="inline-flex h-8 items-center gap-1.5 rounded-md border border-zinc-200 px-2.5 text-xs font-medium text-zinc-600 transition-colors hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800">
        {adding ? <Loader2 className="size-3.5 animate-spin" /> : <ImagePlus className="size-3.5" />}
        {adding ? 'Przygotowywanie…' : 'Dodaj zdjęcie'}
      </button>
      <input ref={inputRef} type="file" accept="image/*" hidden onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void add(file); }} />
      {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
      {queue.error && <p className="text-xs text-red-600 dark:text-red-400">{queue.error}</p>}
      {viewing && loadViewing && <SharedPhotoViewer key={viewing.id} photoId={viewing.id} name={viewing.name} load={loadViewing} navigation={navigation} people={people} onSelectPerson={(id) => { setViewingId(null); onSelectPerson(id); }} onClose={() => setViewingId(null)} />}
      {removingId && (
        <ConfirmDialog title={removingOthers.length ? 'Usunąć tę osobę ze zdjęcia?' : 'Usunąć zdjęcie?'} confirmLabel="Usuń" danger onConfirm={() => { removeFromPerson(removingId); setRemovingId(null); }} onCancel={() => setRemovingId(null)}>
          {removingOthers.length ? `Zdjęcie zostanie u: ${removingOthers.map((id) => displayName(people.get(id)!)).join(', ')}.` : 'Nikogo więcej na nim nie oznaczono, więc zdjęcie zniknie z Notion po użyciu „Zapisz zmiany”.'}
        </ConfirmDialog>
      )}
    </div>
  );
}

// Kept local while typing and saved on leaving the field, so each keystroke does not count as a change.
function PositionInput({ value, label, onSave }: { value: string; label: string; onSave: (value: string) => void }) {
  const [draft, setDraft] = useState(value);
  return <input value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={() => onSave(draft)} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} placeholder="gdzie, np. drugi rząd, trzeci od lewej" aria-label={label} className="h-7 min-w-0 flex-1 rounded-md border border-zinc-700 bg-transparent px-2 outline-none placeholder:text-zinc-500 focus:border-zinc-500" />;
}

function SharedPhotoViewer(
{ photoId, name, load, navigation, people, onSelectPerson, onClose }: { photoId: string; name: string; load: () => Promise<string>; navigation: { counter?: string; onPrevious?: () => void; onNext?: () => void }; people: PeopleById; onSelectPerson: (id: string) => void; onClose: () => void }) {
  const { shared } = usePhotosContext();
  const photo = shared?.photos[photoId];
  const [caption, setCaption] = useState(photo?.caption ?? '');
  const [picking, setPicking] = useState(false);
  if (!shared || !photo) return null;
  const onPhoto = peopleOnPhoto(photo, people);
  const saveCaption = () => { if (caption.trim() !== (photo.caption ?? '')) shared.update(photoId, { ...photo, caption: caption.trim() || undefined }); };
  const untag = (id: string) => { const { [id]: _, ...positions } = photo.positions ?? {}; shared.update(photoId, { ...photo, people: photo.people.filter((other) => other !== id), positions }); };
  const savePosition = (id: string, value: string) => {
    if (value.trim() === (photo.positions?.[id] ?? '')) return;
    const { [id]: _, ...rest } = photo.positions ?? {};
    shared.update(photoId, { ...photo, positions: value.trim() ? { ...rest, [id]: value.trim() } : rest });
  };

  return (
    <PhotoViewer name={name} load={load} onClose={picking ? () => setPicking(false) : onClose} {...(picking ? {} : navigation)}>
      <div className="space-y-2 rounded-lg bg-zinc-900/90 p-3 text-zinc-100">
        <textarea value={caption} onChange={(e) => setCaption(e.target.value)} onBlur={saveCaption} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.currentTarget.blur(); } }} rows={3} placeholder="Opis zdjęcia, np. ślub, Kraków 1958" aria-label="Opis zdjęcia" className="max-h-40 min-h-[4.5rem] w-full resize-y rounded-md border border-zinc-700 bg-transparent px-2 py-1.5 text-sm leading-snug outline-none [field-sizing:content] placeholder:text-zinc-500 focus:border-zinc-500" />
        <div className="text-[11px] tracking-wider text-zinc-400 uppercase">Na zdjęciu</div>
        <ul className="max-h-48 space-y-1 overflow-y-auto">
          {onPhoto.map((id) => (
            <li key={id} className="flex items-center gap-2 text-xs">
              <button type="button" onClick={() => onSelectPerson(id)} className="w-36 shrink-0 truncate text-left font-medium hover:underline">{displayName(people.get(id)!)}</button>
              <PositionInput value={photo.positions?.[id] ?? ''} label={`Gdzie na zdjęciu: ${displayName(people.get(id)!)}`} onSave={(value) => savePosition(id, value)} />
              {onPhoto.length > 1 ? <button type="button" onClick={() => untag(id)} aria-label={`Usuń ze zdjęcia: ${displayName(people.get(id)!)}`} title="Usuń ze zdjęcia" className="grid size-6 shrink-0 place-items-center rounded-full text-zinc-400 hover:bg-white/10 hover:text-white"><X className="size-3" /></button> : <span className="size-6 shrink-0" />}
            </li>
          ))}
        </ul>
        <button type="button" onClick={() => setPicking(true)} className="inline-flex h-7 items-center gap-1 rounded-full border border-dashed border-zinc-600 px-2.5 text-xs text-zinc-300 hover:border-zinc-400 hover:text-white"><UserPlus className="size-3.5" />Dodaj osobę</button>
        {picking && <PersonPickDialog title="Kto jest na zdjęciu?" people={people} exclude={new Set(onPhoto)} onPick={(id) => { shared.update(photoId, { ...photo, people: [...photo.people, id] }); setPicking(false); }} onClose={() => setPicking(false)} />}
      </div>
    </PhotoViewer>
  );
}

export function EnableSharedPhotos({ create }: { create: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async () => {
    setBusy(true);
    setError(null);
    try { await create(); } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-2 rounded-lg border border-dashed border-zinc-300 p-3 text-xs text-zinc-600 dark:border-zinc-700 dark:text-zinc-400">
      <p>Aby jedno zdjęcie mogło pokazywać kilka osób, potrzebna jest w Notion baza <span className="font-medium text-zinc-800 dark:text-zinc-200">Zdjęcia</span>. Powstanie obok bazy Osoby; dotychczasowe zdjęcia zostaną tam, gdzie są.</p>
      <button type="button" onClick={() => void run()} disabled={busy} className="inline-flex h-8 items-center gap-1.5 rounded-md bg-zinc-900 px-3 font-medium text-white hover:bg-zinc-700 disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300">
        {busy ? <Loader2 className="size-3.5 animate-spin" /> : <ImagePlus className="size-3.5" />}
        {busy ? 'Tworzenie bazy Zdjęcia…' : 'Utwórz bazę Zdjęcia w Notion'}
      </button>
      {error && <p className="text-red-600 dark:text-red-400">{error}</p>}
    </div>
  );
}
