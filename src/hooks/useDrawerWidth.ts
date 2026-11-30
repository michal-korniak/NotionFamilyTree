import { useCallback, useState } from 'react';

const STORAGE_KEY = 'nft:drawer-width';
export const DEFAULT_DRAWER_WIDTH = 480;
const MIN_WIDTH = 360;
const MAX_WIDTH = 1000;
// The tree stays usable next to the panel however wide it is dragged.
const MAX_SHARE_OF_WINDOW = 0.75;

export function clampDrawerWidth(width: number): number {
  return Math.round(Math.max(MIN_WIDTH, Math.min(width, MAX_WIDTH, window.innerWidth * MAX_SHARE_OF_WINDOW)));
}

// Read by the graph when it centers a person beside the panel, so it is kept outside React state too.
export function storedDrawerWidth(): number {
  try {
    const stored = Number(localStorage.getItem(STORAGE_KEY));
    return clampDrawerWidth(stored > 0 ? stored : DEFAULT_DRAWER_WIDTH);
  } catch {
    return clampDrawerWidth(DEFAULT_DRAWER_WIDTH);
  }
}

export function useDrawerWidth() {
  const [width, setWidthState] = useState(storedDrawerWidth);
  const setWidth = useCallback((next: number, persist = true) => {
    const clamped = clampDrawerWidth(next);
    setWidthState(clamped);
    if (persist) try { localStorage.setItem(STORAGE_KEY, String(clamped)); } catch { /* storage unavailable: the width lasts for this session */ }
  }, []);
  return { width, setWidth };
}
