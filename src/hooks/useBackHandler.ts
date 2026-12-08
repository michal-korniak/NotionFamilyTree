import { useEffect, useRef } from 'react';

// The browser's Back (Android's back gesture, Alt+←, a mouse's back button) first closes whatever is open on top and then returns to the previous
// tree, instead of leaving the app. One extra history entry sits above the page; each Back pops it, the newest open handler that can act does so,
// and the entry is put back. Only when nothing can act does Back go on and leave. A history entry per overlay would have to be popped again
// whenever the overlay closes some other way, and could fall out of order with them.
interface BackHandler { priority: number; handle: () => boolean }

const handlers: BackHandler[] = [];
const TRAP = { nftBack: true };
let installed = false;

function onPopState() {
  const handler = [...handlers].reverse().sort((a, b) => b.priority - a.priority).find((h) => h.handle());
  if (handler) history.pushState(TRAP, '');
  else history.back();
}

function install() {
  if (installed) return;
  installed = true;
  if (!(history.state as typeof TRAP | null)?.nftBack) history.pushState(TRAP, '');
  window.addEventListener('popstate', onPopState);
}

// An overlay closes on Back while it is open; the one opened last closes first.
export function useCloseOnBack(open: boolean, onClose: () => void): void {
  useBackHandler(open, 1, () => { onClose(); return true; });
}

export function useBackHandler(active: boolean, priority: number, handle: () => boolean): void {
  const latest = useRef(handle);
  latest.current = handle;
  useEffect(() => {
    if (!active) return;
    install();
    const handler = { priority, handle: () => latest.current() };
    handlers.push(handler);
    return () => { handlers.splice(handlers.indexOf(handler), 1); };
  }, [active, priority]);
}
