const STORAGE_KEY = 'nft:recent';
const LIMIT = 8;

export function loadRecentPeople(): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function rememberRecentPerson(id: string): string[] {
  const recent = [id, ...loadRecentPeople().filter((other) => other !== id)].slice(0, LIMIT);
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(recent)); } catch { /* private mode: the list just is not kept */ }
  return recent;
}
