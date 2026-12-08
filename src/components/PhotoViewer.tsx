import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Download, Loader2, X } from 'lucide-react';
import { useCloseOnBack } from '../hooks/useBackHandler';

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
const arrowButton = 'absolute top-1/2 z-10 grid size-11 -translate-y-1/2 place-items-center rounded-full bg-zinc-900/70 text-white hover:bg-zinc-800/90';
const topButton = 'grid size-9 place-items-center rounded-full bg-zinc-900/70 text-white hover:bg-zinc-800/90 disabled:opacity-40';
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 8;

type Point = { x: number; y: number };
// x/y offset the photo from the stage centre, where it sits at 100%.
type View = Point & { scale: number };
const UNZOOMED: View = { scale: 1, x: 0, y: 0 };

// Scales start so that the photo point that was at `from` lands at `to`, both relative to the stage centre. At 100% or less the photo just stays centred.
function zoomedView(start: View, from: Point, to: Point, scale: number): View {
  const clamped = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, scale));
  if (clamped <= 1) return { scale: clamped, x: 0, y: 0 };
  const ratio = clamped / start.scale;
  return { scale: clamped, x: to.x - (from.x - start.x) * ratio, y: to.y - (from.y - start.y) * ratio };
}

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
  useCloseOnBack(true, onClose);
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
  const [view, setView] = useState(UNZOOMED);
  const viewRef = useRef(UNZOOMED);
  const applyView = useCallback((next: View) => { viewRef.current = next; setView(next); }, []);
  useEffect(() => applyView(UNZOOMED), [url, applyView]);

  const toStage = useCallback((clientX: number, clientY: number): Point => {
    const rect = stageRef.current!.getBoundingClientRect();
    return { x: clientX - rect.left - rect.width / 2, y: clientY - rect.top - rect.height / 2 };
  }, []);

  const toggleZoom = (clientX: number, clientY: number) => {
    const point = toStage(clientX, clientY);
    applyView(viewRef.current.scale === 1 ? zoomedView(UNZOOMED, point, point, 2.5) : UNZOOMED);
  };

  // A native listener: React's onWheel is passive, so it could not stop the page behind from scrolling.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || !url) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const delta = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? event.deltaY * 40 : event.deltaY;
      const point = toStage(event.clientX, event.clientY);
      applyView(zoomedView(viewRef.current, point, point, viewRef.current.scale * Math.exp(-delta * 0.002)));
    };
    stage.addEventListener('wheel', onWheel, { passive: false });
    return () => stage.removeEventListener('wheel', onWheel);
  }, [url, toStage, applyView]);

  // One pointer pans a zoomed photo, two pinch; the gesture restarts from the current view whenever a finger is added or lifted.
  const gesture = useRef({ pointers: new Map<number, Point>(), start: UNZOOMED, from: { x: 0, y: 0 }, distance: 1, moved: false, onPhoto: false, pointerType: '', lastTap: { time: 0, x: 0, y: 0 } });
  const restartGesture = () => {
    const g = gesture.current;
    const [a, b] = [...g.pointers.values()];
    g.start = viewRef.current;
    if (a) g.from = toStage(b ? (a.x + b.x) / 2 : a.x, b ? (a.y + b.y) / 2 : a.y);
    g.distance = a && b ? Math.hypot(a.x - b.x, a.y - b.y) || 1 : 1;
  };
  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    const target = event.target as HTMLElement;
    if (!g.pointers.size) { g.moved = false; g.onPhoto = target.tagName === 'IMG'; }
    if (!url || event.button !== 0 || target.closest('button')) return;
    g.pointerType = event.pointerType;
    g.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    event.currentTarget.setPointerCapture(event.pointerId);
    restartGesture();
  };
  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    if (!g.pointers.has(event.pointerId)) return;
    g.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const [a, b] = [...g.pointers.values()] as [Point, Point | undefined];
    if (b) {
      g.moved = true;
      applyView(zoomedView(g.start, g.from, toStage((a.x + b.x) / 2, (a.y + b.y) / 2), g.start.scale * Math.hypot(a.x - b.x, a.y - b.y) / g.distance));
      return;
    }
    const point = toStage(a.x, a.y);
    if (Math.hypot(point.x - g.from.x, point.y - g.from.y) > 4) g.moved = true;
    if (g.moved && g.start.scale > 1) applyView({ ...g.start, x: g.start.x + point.x - g.from.x, y: g.start.y + point.y - g.from.y });
  };
  const onPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    if (!g.pointers.delete(event.pointerId)) return;
    if (event.type === 'pointerup' && event.pointerType === 'touch' && !g.moved && !g.pointers.size) {
      const isDoubleTap = event.timeStamp - g.lastTap.time < 300 && Math.hypot(event.clientX - g.lastTap.x, event.clientY - g.lastTap.y) < 30;
      g.lastTap = isDoubleTap ? { time: 0, x: 0, y: 0 } : { time: event.timeStamp, x: event.clientX, y: event.clientY };
      if (isDoubleTap) toggleZoom(event.clientX, event.clientY);
    }
    restartGesture();
  };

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
    <div role="dialog" aria-modal="true" aria-label={name} onClick={onClose} className="fixed inset-0 z-[70] flex flex-col items-center gap-3 bg-zinc-950/90 px-4 pt-14 pb-4">
      <div className="absolute top-3 right-3 z-10 flex gap-2">
        <button type="button" onClick={(e) => { e.stopPropagation(); if (url) void downloadPhoto(url, name); }} disabled={!url} aria-label="Pobierz zdjęcie" title="Pobierz zdjęcie" className={topButton}><Download className="size-5" /></button>
        <button type="button" onClick={onClose} aria-label="Zamknij" className={topButton}><X className="size-5" /></button>
      </div>
      {counter && <div className="absolute top-4 left-4 z-10 rounded-full bg-zinc-900/70 px-2.5 py-1 font-mono text-xs text-white">{counter}</div>}
      <div ref={stageRef} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} onClickCapture={(e) => { if (gesture.current.moved || gesture.current.onPhoto) e.stopPropagation(); }} onDoubleClick={(e) => { if (gesture.current.onPhoto && gesture.current.pointerType !== 'touch') toggleZoom(e.clientX, e.clientY); }} className="relative flex min-h-0 w-full flex-1 touch-none items-center justify-center overflow-hidden">
        {onPrevious && <button type="button" onClick={(e) => { e.stopPropagation(); onPrevious(); }} aria-label="Poprzednie zdjęcie" title="Poprzednie zdjęcie (←)" className={`${arrowButton} left-0`}><ChevronLeft className="size-6" /></button>}
        {onNext && <button type="button" onClick={(e) => { e.stopPropagation(); onNext(); }} aria-label="Następne zdjęcie" title="Następne zdjęcie (→)" className={`${arrowButton} right-0`}><ChevronRight className="size-6" /></button>}
        {url ? <img src={url} alt={name} draggable={false} title={view.scale > 1 ? 'Przeciągnij, aby przesunąć (dwuklik: 100%)' : 'Kółko myszy: przybliż lub oddal (dwuklik: przybliż)'} style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }} className={`max-h-full max-w-full rounded-md object-contain select-none ${view.scale > 1 ? 'cursor-grab active:cursor-grabbing' : 'cursor-zoom-in'}`} /> : error ?<p className="text-sm text-red-300">{error}</p> : <Loader2 className="size-6 animate-spin text-white" />}
      </div>
      {children && <div onClick={(e) => e.stopPropagation()} className="w-full max-w-lg shrink-0">{children}</div>}
    </div>,
    document.body,
  );
}
