import { useEffect, useRef } from 'react';

// The browser's Back (Android's back gesture, Alt+←, a mouse's back button) first closes whatever is open on top and then returns to the previous
// tree, instead of leaving the app. A few extra history entries sit above the page; each Back pops one and the newest open handler that can act
// does so. When none can, Back carries on down to the page's own entry and leaves. A history entry per overlay would have to be popped again
// whenever the overlay closes some other way, and could fall out of order with them.
//
// Chrome skips, on Back, history entries a page added without a user gesture, which would make Back leave the app at once. So the entries are
// only added from a click or key press, one per gesture, up to MAX_DEPTH, and Back itself never adds one.
interface BackHandler { priority: number; handle: () => boolean }
interface TrapState { nftBack: number }

const MAX_DEPTH = 5;
const handlers: BackHandler[] = [];
let installed = false;

function depthOf(state: unknown): number {
  return typeof (state as TrapState | null)?.nftBack === 'number' ? (state as TrapState).nftBack : 0;
}

function addEntry() {
  const depth = depthOf(history.state);
  if (depth < MAX_DEPTH) history.pushState({ ...(history.state as object | null), nftBack: depth + 1 }, '');
}

function onPopState() {
  const handler = [...handlers].reverse().sort((a, b) => b.priority - a.priority).find((h) => h.handle());
  // Nothing left to close or go back to: skip the remaining extra entries and leave, as Back would without them.
  if (!handler) history.go(-(depthOf(history.state) + 1));
}

function install() {
  if (installed) return;
  installed = true;
  window.addEventListener('popstate', onPopState);
  window.addEventListener('click', addEntry, { capture: true });
  window.addEventListener('keydown', addEntry, { capture: true });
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
