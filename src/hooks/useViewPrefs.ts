import { useCallback, useEffect, useMemo, useState } from 'react';
import { defaultView, GENERATION_LIMITS, RANGE_LIMITS, type FamilyView, type ViewMode } from '../lib/familyView';

export const HOME_TAB_ID = 'home';

// rootId / fromId null means "me", so those tabs follow whoever is chosen in "Kim jesteś?".
export type ViewTab =
  | { id: string; kind: 'family'; rootId: string | null; view: FamilyView }
  | { id: string; kind: 'connection'; fromId: string | null; toId: string | null };

export interface ViewPrefs {
  meId: string | null;
  tabs: ViewTab[];
  activeTabId: string;
}

const STORAGE_KEY = 'nft:view';

// Anything that is not a finite number (missing after an app update, NaN from arithmetic on it) falls back to the default instead of sticking.
const clamp = (value: unknown, limits: { min: number; max: number }, fallback: number) => (typeof value === 'number' && Number.isFinite(value) ? Math.min(limits.max, Math.max(limits.min, Math.round(value))) : fallback);

const modes: ViewMode[] = ['family', 'ancestors', 'descendants'];

// Tabs saved before views existed carry the four degree counters; the kinship degree maps onto the nearest range.
function rangeFromKinship(kinship: unknown): number | undefined {
  if (typeof kinship !== 'number' || !Number.isFinite(kinship)) return undefined;
  return kinship <= 1 ? 1 : kinship <= 3 ? 2 : 3;
}

function loadView(stored: Partial<FamilyView> | undefined, legacyDegrees?: Record<string, unknown>): FamilyView {
  const fallback = defaultView();
  return {
    mode: modes.includes(stored?.mode as ViewMode) ? stored!.mode! : 'family',
    range: clamp(stored?.range ?? rangeFromKinship(legacyDegrees?.kinship), RANGE_LIMITS, fallback.range),
    generations: clamp(stored?.generations, GENERATION_LIMITS, fallback.generations),
    spouseFamily: typeof stored?.spouseFamily === 'boolean' ? stored.spouseFamily : fallback.spouseFamily,
  };
}

const legacy = (value: unknown) => (value && typeof value === 'object' ? (value as Record<string, unknown>) : undefined);

const asId = (value: unknown) => (typeof value === 'string' && value ? value : null);

function newTabId(): string {
  return `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

function normalizeTab(raw: unknown): ViewTab | null {
  if (!raw || typeof raw !== 'object') return null;
  const tab = raw as Record<string, unknown>;
  const id = asId(tab.id);
  if (!id) return null;
  if (tab.kind === 'connection') return { id, kind: 'connection', fromId: asId(tab.fromId), toId: asId(tab.toId) };
  return { id, kind: 'family', rootId: id === HOME_TAB_ID ? null : asId(tab.rootId), view: loadView(tab.view as Partial<FamilyView> | undefined, legacy(tab.degrees)) };
}

// The first tab is always "Moje drzewo"; settings saved before tabs existed (a single rootId and degrees) become that tab plus, if the
// view was on someone else, a tab for them.
function normalize(stored: Record<string, unknown>): ViewPrefs {
  const meId = asId(stored.meId);
  const legacyView = loadView(undefined, legacy(stored.degrees));
  const storedTabs = Array.isArray(stored.tabs) ? stored.tabs.map(normalizeTab).filter((t): t is ViewTab => t !== null) : [];
  const home = storedTabs.find((t) => t.id === HOME_TAB_ID) ?? { id: HOME_TAB_ID, kind: 'family' as const, rootId: null, view: legacyView };
  const tabs: ViewTab[] = [home, ...storedTabs.filter((t) => t.id !== HOME_TAB_ID)];
  const legacyRoot = asId(stored.rootId);
  if (!Array.isArray(stored.tabs) && legacyRoot && legacyRoot !== meId) tabs.push({ id: newTabId(), kind: 'family', rootId: legacyRoot, view: legacyView });
  const storedActive = asId(stored.activeTabId);
  const activeTabId = storedActive && tabs.some((t) => t.id === storedActive) ? storedActive : tabs[tabs.length - 1]!.id;
  return { meId, tabs, activeTabId };
}

function load(): ViewPrefs {
  try {
    return normalize(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Record<string, unknown>);
  } catch {
    return normalize({});
  }
}

// Going to another person starts from their closest family without their spouse's, whatever the previous tree showed; only the number of generations
// for the ancestor and descendant modes carries over.
function personView(prefs: ViewPrefs): FamilyView {
  const active = prefs.tabs.find((t) => t.id === prefs.activeTabId);
  const fresh = defaultView();
  return active?.kind === 'family' ? { ...fresh, generations: active.view.generations } : fresh;
}

export function useViewPrefs() {
  const [prefs, setPrefs] = useState<ViewPrefs>(load);

  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs)); } catch { /* storage unavailable */ }
  }, [prefs]);

  const activeTab = useMemo(() => prefs.tabs.find((t) => t.id === prefs.activeTabId) ?? prefs.tabs[0]!, [prefs]);

  const setMe = useCallback((meId: string) => setPrefs((p) => ({ ...p, meId, activeTabId: HOME_TAB_ID })), []);
  const activateTab = useCallback((id: string) => setPrefs((p) => (p.tabs.some((t) => t.id === id) ? { ...p, activeTabId: id } : p)), []);

  const closeTab = useCallback((id: string) => setPrefs((p) => {
    if (id === HOME_TAB_ID) return p;
    const index = p.tabs.findIndex((t) => t.id === id);
    if (index < 0) return p;
    const tabs = p.tabs.filter((t) => t.id !== id);
    return { ...p, tabs, activeTabId: p.activeTabId === id ? tabs[Math.max(0, index - 1)]!.id : p.activeTabId };
  }), []);

  // Closing several tabs from a tab's menu leaves that tab active if the active one was among those closed. "Moje drzewo" never closes.
  const closeTabs = useCallback((ids: string[], fallbackId: string) => setPrefs((p) => {
    const closing = new Set(ids.filter((id) => id !== HOME_TAB_ID));
    const tabs = p.tabs.filter((t) => !closing.has(t.id));
    return { ...p, tabs, activeTabId: closing.has(p.activeTabId) ? (tabs.some((t) => t.id === fallbackId) ? fallbackId : HOME_TAB_ID) : p.activeTabId };
  }), []);

  // Opens (or switches to) a tab with this person's family; my own family is always the "Moje drzewo" tab.
  const openFamilyTab = useCallback((personId: string) => setPrefs((p) => {
    if (personId === p.meId) return { ...p, activeTabId: HOME_TAB_ID };
    const existing = p.tabs.find((t) => t.kind === 'family' && t.rootId === personId);
    if (existing) return { ...p, activeTabId: existing.id };
    const tab: ViewTab = { id: newTabId(), kind: 'family', rootId: personId, view: personView(p) };
    return { ...p, tabs: [...p.tabs, tab], activeTabId: tab.id };
  }), []);

  // Moving to a relative changes the person in the current tab; "Moje drzewo" and connection tabs keep their content and a tab opens instead.
  const navigateTo = useCallback((personId: string) => setPrefs((p) => {
    const current = p.tabs.find((t) => t.id === p.activeTabId);
    if (personId === p.meId) return { ...p, activeTabId: HOME_TAB_ID };
    const duplicate = p.tabs.find((t) => t.kind === 'family' && t.rootId === personId);
    if (duplicate) return { ...p, activeTabId: duplicate.id };
    if (!current || current.id === HOME_TAB_ID || current.kind !== 'family') {
      const tab: ViewTab = { id: newTabId(), kind: 'family', rootId: personId, view: personView(p) };
      return { ...p, tabs: [...p.tabs, tab], activeTabId: tab.id };
    }
    return { ...p, tabs: p.tabs.map((t) => (t.id === current.id ? { ...current, rootId: personId, view: personView(p) } : t)) };
  }), []);

  // Going back to a tree seen before: its tab, showing the person it showed then.
  const showTab = useCallback((tabId: string, rootId: string | null) => setPrefs((p) => {
    const tab = p.tabs.find((t) => t.id === tabId);
    if (!tab) return p;
    return { ...p, activeTabId: tabId, tabs: tab.kind === 'family' && tabId !== HOME_TAB_ID && rootId ? p.tabs.map((t) => (t.id === tabId ? { ...tab, rootId } : t)) : p.tabs };
  }), []);

  const openConnectionTab = useCallback((fromId: string | null, toId: string | null) => setPrefs((p) => {
    const from = fromId === p.meId ? null : fromId;
    const existing = toId ? p.tabs.find((t) => t.kind === 'connection' && t.fromId === from && t.toId === toId) : undefined;
    if (existing) return { ...p, activeTabId: existing.id };
    const tab: ViewTab = { id: newTabId(), kind: 'connection', fromId: from, toId };
    return { ...p, tabs: [...p.tabs, tab], activeTabId: tab.id };
  }), []);

  const changeView = useCallback((change: Partial<FamilyView>) => setPrefs((p) => ({
    ...p,
    tabs: p.tabs.map((t) => (t.id === p.activeTabId && t.kind === 'family' ? { ...t, view: loadView({ ...t.view, ...change }) } : t)),
  })), []);

  return { prefs, activeTab, setMe, activateTab, closeTab, closeTabs, openFamilyTab, navigateTo, showTab, openConnectionTab, changeView };
}
