import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Loader2, X } from 'lucide-react';

interface PhotoViewerProps {
  name: string;
  // Resolves to the full photo's URL: a fresh Notion link, or a local one for a photo that is not saved yet.
  load: () => Promise<string>;
  onClose: () => void;
  // Shown under the photo, e.g. who is on it; clicks there do not close the viewer.
  children?: ReactNode;
  // Set when the photo is one of several, e.g. "2 / 5"; the arrows (buttons and keys) then move between them.
  counter?: string;
  onPrevious?: () => void;
  onNext?: () => void;
}

const isTyping = (target: EventTarget | null) => target instanceof HTMLElement && (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable);
const arrowButton = 'absolute top-1/2 z-10 grid size-11 -translate-y-1/2 place-items-center rounded-full bg-white/10 text-white hover:bg-white/25';

// Rendered into <body>: the drawer's own positioning would otherwise clip a fixed overlay.
export function PhotoViewer({ name, load, onClose, children, counter, onPrevious, onNext }: PhotoViewerProps) {
  const [url, setUrl] = useState<string>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    let cancelled = false;
    setUrl(undefined);
    setError(undefined);
    load().then((loaded) => { if (!cancelled) setUrl(loaded); }, (e: unknown) => { if (!cancelled) setError(e instanceof Error ? e.message : String(e)); });
    return () => { cancelled = true; };
  }, [load]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.stopPropagation(); onClose(); }
      else if (event.key === 'ArrowLeft' && onPrevious && !isTyping(event.target)) { event.preventDefault(); onPrevious(); }
      else if (event.key === 'ArrowRight' && onNext && !isTyping(event.target)) { event.preventDefault(); onNext(); }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose, onPrevious, onNext]);

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={name} onClick={onClose} className="fixed inset-0 z-[70] flex flex-col items-center gap-3 bg-zinc-950/90 p-4">
      <button type="button" onClick={onClose} aria-label="Zamknij" className="absolute top-3 right-3 z-10 grid size-9 place-items-center rounded-full bg-white/10 text-white hover:bg-white/20"><X className="size-5" /></button>
      {counter && <div className="absolute top-4 left-4 z-10 rounded-full bg-white/10 px-2.5 py-1 font-mono text-xs text-white">{counter}</div>}
      <div className="relative flex min-h-0 w-full flex-1 items-center justify-center">
        {onPrevious && <button type="button" onClick={(e) => { e.stopPropagation(); onPrevious(); }} aria-label="Poprzednie zdjęcie" title="Poprzednie zdjęcie (←)" className={`${arrowButton} left-0`}><ChevronLeft className="size-6" /></button>}
        {onNext && <button type="button" onClick={(e) => { e.stopPropagation(); onNext(); }} aria-label="Następne zdjęcie" title="Następne zdjęcie (→)" className={`${arrowButton} right-0`}><ChevronRight className="size-6" /></button>}
        {url ? <img src={url} alt={name} onClick={(e) => e.stopPropagation()} className="max-h-full max-w-full rounded-md object-contain" /> : error ? <p className="text-sm text-red-300">{error}</p> : <Loader2 className="size-6 animate-spin text-white" />}
      </div>
      {children && <div onClick={(e) => e.stopPropagation()} className="w-full max-w-lg shrink-0">{children}</div>}
    </div>,
    document.body,
  );
}
