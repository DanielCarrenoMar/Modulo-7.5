import { createLocalStorageStore } from "../../lib/sync/localStorageStore.ts";

const RECENT_SEARCHES_STORAGE_KEY = "modulo7:recent-searches";
export const MAX_RECENT_SEARCHES = 8;

const EMPTY_RECENT_SEARCHES: readonly string[] = [];

function normalizeRecentSearches(rawList: unknown): readonly string[] {
  if (!Array.isArray(rawList)) {
    return EMPTY_RECENT_SEARCHES;
  }

  const seen = new Set<string>();
  const normalized: string[] = [];

  for (const item of rawList) {
    if (typeof item !== "string") {
      continue;
    }
    const trimmed = item.trim();
    if (!trimmed) {
      continue;
    }
    const key = trimmed.toLocaleLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    normalized.push(trimmed);
    if (normalized.length >= MAX_RECENT_SEARCHES) {
      break;
    }
  }

  return normalized.length > 0 ? normalized : EMPTY_RECENT_SEARCHES;
}

function parseRecentSearches(raw: string | null): readonly string[] {
  if (!raw) {
    return EMPTY_RECENT_SEARCHES;
  }
  const parsed: unknown = JSON.parse(raw);
  return normalizeRecentSearches(parsed);
}

const recentSearchesStore = createLocalStorageStore<readonly string[]>({
  key: RECENT_SEARCHES_STORAGE_KEY,
  fallback: EMPTY_RECENT_SEARCHES,
  parse: parseRecentSearches,
  serialize: (value) => (value.length > 0 ? JSON.stringify(value) : null),
});

export function recordRecentSearch(term: string): void {
  const trimmed = term.trim();
  if (!trimmed) {
    return;
  }

  const key = trimmed.toLocaleLowerCase();
  const current = recentSearchesStore.getSnapshot();
  const remaining = current.filter((item) => item.toLocaleLowerCase() !== key);
  const next = [trimmed, ...remaining].slice(0, MAX_RECENT_SEARCHES);
  recentSearchesStore.set(next);
}

export function clearRecentSearches(): void {
  recentSearchesStore.clear();
}

export function useRecentSearches(): readonly string[] {
  return recentSearchesStore.useStoreValue();
}
