import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Download, Loader2, X } from 'lucide-react';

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
const topButton = 'grid size-9 place-items-center rounded-full bg-white/10 text-white hover:bg-white/20 disabled:opacity-40';
const MAX_ZOOM = 8;
const UNZOOMED = { scale: 1, x: 0, y: 0 };

// The Notion file link is cross-origin, where browsers ignore <a download>, so the photo is fetched and saved from a local blob URL instead.
async function downloadPhoto(url: string, name: string) {
  try {
    const blobUrl = URL.createObjectURL(await (await fetch(url)).blob());
    const link = Object.assign(document.createElement('a'), { href: blobUrl, download: name });
    link.click();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
  } catch {
    window.open(url, '_blank', 'noopener');
  }
}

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

  const stageRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ pointerX: number; pointerY: number; x: number; y: number } | null>(null);
  const [view, setView] = useState(UNZOOMED);
  useEffect(() => setView(UNZOOMED), [url]);

  // Zooms around the given screen point, so the spot under the cursor stays under it; x/y are offsets from the stage centre, where the unzoomed photo sits.
  const zoomAt = useCallback((clientX: number, clientY: number, factor: number) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;
    const pointX = clientX - rect.left - rect.width / 2;
    const pointY = clientY - rect.top - rect.height / 2;
    setView((current) => {
      const scale = Math.min(MAX_ZOOM, Math.max(1, current.scale * factor));
      if (scale === 1) return UNZOOMED;
      const ratio = scale / current.scale;
      return { scale, x: pointX - (pointX - current.x) * ratio, y: pointY - (pointY - current.y) * ratio };
    });
  }, []);

  // A native listener: React's onWheel is passive, so it could not stop the page behind from scrolling.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || !url) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const delta = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? event.deltaY * 40 : event.deltaY;
      zoomAt(event.clientX, event.clientY, Math.exp(-delta * 0.002));
    };
    stage.addEventListener('wheel', onWheel, { passive: false });
    return () => stage.removeEventListener('wheel', onWheel);
  }, [url, zoomAt]);

  const startDrag = (event: React.PointerEvent<HTMLImageElement>) => {
    if (view.scale === 1) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { pointerX: event.clientX, pointerY: event.clientY, x: view.x, y: view.y };
  };
  const moveDrag = (event: React.PointerEvent<HTMLImageElement>) => {
    const drag = dragRef.current;
    if (drag) setView((current) => ({ ...current, x: drag.x + event.clientX - drag.pointerX, y: drag.y + event.clientY - drag.pointerY }));
  };
  const endDrag = () => { dragRef.current = null; };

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
      <div className="absolute top-3 right-3 z-10 flex gap-2">
        <button type="button" onClick={(e) => { e.stopPropagation(); if (url) void downloadPhoto(url, name); }} disabled={!url} aria-label="Pobierz zdjęcie" title="Pobierz zdjęcie" className={topButton}><Download className="size-5" /></button>
        <button type="button" onClick={onClose} aria-label="Zamknij" className={topButton}><X className="size-5" /></button>
      </div>
      {counter && <div className="absolute top-4 left-4 z-10 rounded-full bg-white/10 px-2.5 py-1 font-mono text-xs text-white">{counter}</div>}
      <div ref={stageRef} className="relative flex min-h-0 w-full flex-1 items-center justify-center overflow-hidden">
        {onPrevious && <button type="button" onClick={(e) => { e.stopPropagation(); onPrevious(); }} aria-label="Poprzednie zdjęcie" title="Poprzednie zdjęcie (←)" className={`${arrowButton} left-0`}><ChevronLeft className="size-6" /></button>}
        {onNext && <button type="button" onClick={(e) => { e.stopPropagation(); onNext(); }} aria-label="Następne zdjęcie" title="Następne zdjęcie (→)" className={`${arrowButton} right-0`}><ChevronRight className="size-6" /></button>}
        {url ? <img src={url} alt={name} draggable={false} title={view.scale > 1 ? 'Przeciągnij, aby przesunąć (dwuklik: pomniejsz)' : 'Kółko myszy lub dwuklik: przybliż'} onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => { if (view.scale > 1) setView(UNZOOMED); else zoomAt(e.clientX, e.clientY, 2.5); }} onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag} style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }} className={`max-h-full max-w-full rounded-md object-contain select-none ${view.scale > 1 ? 'cursor-grab active:cursor-grabbing' : 'cursor-zoom-in'}`} /> : error ?<p className="text-sm text-red-300">{error}</p> : <Loader2 className="size-6 animate-spin text-white" />}
      </div>
      {children && <div onClick={(e) => e.stopPropagation()} className="w-full max-w-lg shrink-0">{children}</div>}
    </div>,
    document.body,
  );
}
