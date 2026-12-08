import { Check, ChevronDown, LocateFixed, Minus, Plus } from 'lucide-react';
import { useState } from 'react';
import { GENERATION_LIMITS, RANGE_LIMITS, type FamilyView, type ViewMode } from '../lib/familyView';
import { countOf } from '../lib/plural';

interface ViewControlsProps {
  view?: FamilyView;
  rootName?: string;
  isMine: boolean;
  connection?: { fromName: string; fromIsMe: boolean; name: string; description: string };
  shownCount: number;
  totalCount: number;
  countFor: (view: FamilyView) => number;
  onViewChange: (change: Partial<FamilyView>) => void;
  onCenterRoot?: () => void;
}

const modes: { mode: ViewMode; label: string }[] = [
  { mode: 'family', label: 'Rodzina' },
  { mode: 'ancestors', label: 'Przodkowie' },
  { mode: 'descendants', label: 'Potomkowie' },
];

const rangeNames: Record<number, string> = { 1: 'Najbliżsi', 2: 'Bliska rodzina', 3: 'Szeroka rodzina', 4: 'Cała rodzina' };

const rangeDescriptions: Record<number, string> = {
  1: 'rodzice, rodzeństwo, małżonek, dzieci',
  2: '+ dziadkowie, wnuki, wujostwo, bratankowie i siostrzeńcy',
  3: '+ kuzynostwo, pradziadkowie, prawnuki, rodzeństwo dziadków',
  4: 'wszyscy powiązani z tą osobą',
};

const ancestorNames = ['Rodzice', 'Dziadkowie', 'Pradziadkowie'];
const descendantNames = ['Dzieci', 'Wnuki', 'Prawnuki'];
const ancestorLine = ['rodzice', 'dziadkowie', 'pradziadkowie'];
const descendantLine = ['dzieci', 'wnuki', 'prawnuki'];

const generationsLabel = (n: number) => countOf(n, 'pokolenie', 'pokolenia', 'pokoleń');

function levelOf(view: FamilyView): number {
  return view.mode === 'family' ? view.range : view.generations;
}

function limitsOf(mode: ViewMode) {
  return mode === 'family' ? RANGE_LIMITS : GENERATION_LIMITS;
}

function withLevel(view: FamilyView, level: number): Partial<FamilyView> {
  return view.mode === 'family' ? { range: level } : { generations: level };
}

function levelName(mode: ViewMode, level: number): string {
  if (mode === 'family') return rangeNames[level] ?? '';
  const names = mode === 'ancestors' ? ancestorNames : descendantNames;
  return names[level - 1] ?? generationsLabel(level);
}

function levelDescription(mode: ViewMode, level: number): string {
  if (mode === 'family') return rangeDescriptions[level] ?? '';
  const line = mode === 'ancestors' ? ancestorLine : descendantLine;
  const direction = mode === 'ancestors' ? 'w górę' : 'w dół';
  return level <= line.length ? `linia prosta ${direction}: ${line.slice(0, level).join(', ')}` : `linia prosta ${direction}: ${generationsLabel(level)}`;
}

const panelClass = 'pointer-events-auto rounded-lg border border-zinc-200 bg-white/90 shadow-sm backdrop-blur dark:border-zinc-800 dark:bg-zinc-900/90';

function ModeSwitch({ view, onViewChange, className = '' }: { view: FamilyView; onViewChange: ViewControlsProps['onViewChange']; className?: string }) {
  return (
    <div role="group" aria-label="Rodzaj widoku" className={`flex gap-0.5 rounded-md bg-zinc-100 p-0.5 dark:bg-zinc-800 ${className}`}>
      {modes.map(({ mode, label }) => (
        <button key={mode} type="button" aria-pressed={view.mode === mode} onClick={() => onViewChange({ mode })} className={`flex-1 rounded px-3 text-xs font-medium transition-colors max-sm:h-10 sm:h-7 ${view.mode === mode ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-950 dark:text-zinc-100' : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'}`}>{label}</button>
      ))}
    </div>
  );
}

function SpouseSwitch({ view, onViewChange, className = '' }: { view: FamilyView; onViewChange: ViewControlsProps['onViewChange']; className?: string }) {
  return (
    <button type="button" role="switch" aria-checked={view.spouseFamily} onClick={() => onViewChange({ spouseFamily: !view.spouseFamily })} title="Rodzice, rodzeństwo i dzieci małżonka (szerzej przy szerszym zakresie)" className={`flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-300 ${className}`}>
      <span aria-hidden="true" className={`relative h-4 w-7 shrink-0 rounded-full transition-colors ${view.spouseFamily ? 'bg-zinc-900 dark:bg-zinc-100' : 'bg-zinc-300 dark:bg-zinc-700'}`}>
        <span className={`absolute top-0.5 size-3 rounded-full bg-white transition-[left] dark:bg-zinc-900 ${view.spouseFamily ? 'left-3.5' : 'left-0.5'}`} />
      </span>
      Rodzina małżonka
    </button>
  );
}

function DesktopPanel({ view, shownCount, totalCount, onViewChange }: { view: FamilyView; shownCount: number; totalCount: number; onViewChange: ViewControlsProps['onViewChange'] }) {
  const level = levelOf(view);
  const limits = limitsOf(view.mode);
  const stepButton = 'grid size-7 place-items-center rounded text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 disabled:opacity-30 disabled:hover:bg-transparent dark:hover:bg-zinc-800 dark:hover:text-zinc-100';
  return (
    <div className="flex flex-col items-start gap-1 max-sm:hidden">
      <div className={`${panelClass} flex flex-wrap items-center gap-2 p-1`}>
        <ModeSwitch view={view} onViewChange={onViewChange} />
        <div className="flex items-center">
          <button type="button" className={stepButton} onClick={() => onViewChange(withLevel(view, level - 1))} disabled={level <= limits.min} aria-label="Mniej"><Minus className="size-3.5" /></button>
          <span className="min-w-28 text-center text-xs font-semibold text-zinc-900 dark:text-zinc-100">{levelName(view.mode, level)}</span>
          <button type="button" className={stepButton} onClick={() => onViewChange(withLevel(view, level + 1))} disabled={level >= limits.max} aria-label="Więcej"><Plus className="size-3.5" /></button>
        </div>
        {view.mode === 'family' && view.range < RANGE_LIMITS.max && <SpouseSwitch view={view} onViewChange={onViewChange} className="h-7 border-l border-zinc-200 pr-2 pl-3 dark:border-zinc-800" />}
      </div>
      <p className="rounded bg-zinc-50/90 px-1.5 text-xs text-zinc-500 backdrop-blur dark:bg-zinc-950/90">
        {levelDescription(view.mode, level)} · <span className="font-medium text-zinc-700 dark:text-zinc-300">{shownCount} z {countOf(totalCount, 'osoby', 'osób', 'osób')}</span>
      </p>
    </div>
  );
}

function PhoneSheet({ view, countFor, onViewChange, onClose }: { view: FamilyView; countFor: ViewControlsProps['countFor']; onViewChange: ViewControlsProps['onViewChange']; onClose: () => void }) {
  const level = levelOf(view);
  const limits = limitsOf(view.mode);
  const levels = Array.from({ length: limits.max - limits.min + 1 }, (_, i) => limits.min + i);
  return (
    <div className="fixed inset-0 z-40 sm:hidden">
      <button type="button" aria-label="Zamknij" onClick={onClose} className="absolute inset-0 bg-zinc-950/30" />
      <div role="dialog" aria-label="Widok" className="absolute inset-x-0 bottom-0 flex max-h-[85%] flex-col gap-3 rounded-t-2xl bg-white px-4 pt-2 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl dark:bg-zinc-900">
        <div aria-hidden="true" className="mx-auto h-1 w-9 rounded-full bg-zinc-300 dark:bg-zinc-700" />
        <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">Widok</h2>
        <ModeSwitch view={view} onViewChange={onViewChange} />
        <div className="-mx-1 flex flex-col overflow-y-auto">
          {levels.map((l) => {
            const selected = l === level;
            return (
              <button key={l} type="button" aria-pressed={selected} onClick={() => onViewChange(withLevel(view, l))} className="flex min-h-14 items-center gap-3 border-b border-zinc-100 px-1 py-1.5 text-left last:border-b-0 dark:border-zinc-800">
                <span aria-hidden="true" className={`grid size-5 shrink-0 place-items-center rounded-full border-2 ${selected ? 'border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-900' : 'border-zinc-300 dark:border-zinc-600'}`}>{selected && <Check className="size-3" strokeWidth={3} />}</span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{levelName(view.mode, l)}</span>
                  <span className="text-xs text-zinc-500">{levelDescription(view.mode, l)}</span>
                </span>
                <span className="shrink-0 text-xs text-zinc-500 tabular-nums">{countFor({ ...view, ...withLevel(view, l) })} os.</span>
              </button>
            );
          })}
        </div>
        {view.mode === 'family' && view.range < RANGE_LIMITS.max && <SpouseSwitch view={view} onViewChange={onViewChange} className="min-h-12 flex-row-reverse justify-between px-1 text-sm! text-zinc-900! dark:text-zinc-100!" />}
        <button type="button" onClick={onClose} className="h-12 shrink-0 rounded-lg bg-zinc-900 text-sm font-semibold text-white dark:bg-zinc-100 dark:text-zinc-900">Gotowe</button>
      </div>
    </div>
  );
}

export function ViewControls({ view, rootName, isMine, connection, shownCount, totalCount, countFor, onViewChange, onCenterRoot }: ViewControlsProps) {
  const [sheetOpen, setSheetOpen] = useState(false);
  return (
    <>
    <div className="pointer-events-none absolute top-3 left-3 z-10 flex max-w-[calc(100%-1.5rem)] flex-col items-start gap-2">
      {connection ? (
        <div className="pointer-events-auto max-w-full rounded-lg bg-zinc-50/90 px-2 py-1 backdrop-blur dark:bg-zinc-950/90">
          <h2 className="truncate text-base font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">Powiązanie: {connection.fromName} ↔ {connection.name}</h2>
          <p className="text-xs text-zinc-500">{connection.fromIsMe ? 'Dla mnie' : `Dla: ${connection.fromName}`} — {connection.name} to {connection.description.charAt(0).toLowerCase() + connection.description.slice(1)}</p>
        </div>
      ) : rootName && (
        // On a phone the heading is left out, as the tab already names the tree.
        <h2 className="pointer-events-auto max-w-full truncate max-sm:hidden rounded-lg bg-zinc-50/90 px-2 py-0.5 backdrop-blur dark:bg-zinc-950/90 text-base font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
          {isMine ? 'Moje drzewo' : <>Drzewo: <span className="font-medium">{rootName}</span></>}
        </h2>
      )}
      {!connection && view && <DesktopPanel view={view} shownCount={shownCount} totalCount={totalCount} onViewChange={onViewChange} />}
    </div>
    {!connection && view && (
      <div className="pointer-events-none absolute top-3 left-3 z-10 flex gap-2 sm:hidden">
        {onCenterRoot && rootName && <button type="button" onClick={onCenterRoot} aria-label={`Wyśrodkuj: ${rootName}`} title={`Wyśrodkuj: ${rootName}`} className={`${panelClass} grid size-11 shrink-0 place-items-center text-zinc-500`}><LocateFixed className="size-4" /></button>}
        <button type="button" onClick={() => setSheetOpen(true)} aria-haspopup="dialog" className={`${panelClass} flex h-11 items-center gap-1.5 pr-2.5 pl-3 text-sm font-semibold text-zinc-900 dark:text-zinc-100`}>
          {levelName(view.mode, levelOf(view))}
          <span className="font-normal text-zinc-500">· {shownCount}</span>
          <ChevronDown className="size-4 text-zinc-500" />
        </button>
      </div>
    )}
    {!connection && view && sheetOpen && <PhoneSheet view={view} countFor={countFor} onViewChange={onViewChange} onClose={() => setSheetOpen(false)} />}
    </>
  );
}
