import { createLocalStorageStore } from "../../../lib/storage/localStorageStore.ts";

const LAST_SEEN_ACTIVITY_AT_KEY = "modulo7:last-seen-activity-at";

const lastSeenActivityAtStore = createLocalStorageStore<string | null>({
  key: LAST_SEEN_ACTIVITY_AT_KEY,
  fallback: null,
  parse: (raw) => {
    const trimmed = raw?.trim();
    return trimmed && trimmed.length > 0 ? trimmed : null;
  },
  serialize: (value) => {
    const trimmed = value?.trim() ?? "";
    return trimmed.length > 0 ? trimmed : null;
  },
});

export function getStoredLastSeenActivityAt(): string | null {
  return lastSeenActivityAtStore.getSnapshot();
}

export function setStoredLastSeenActivityAt(isoTimestamp: string | null): void {
  const trimmed = isoTimestamp?.trim() ?? "";
  if (trimmed.length > 0) {
    lastSeenActivityAtStore.set(trimmed);
  } else {
    lastSeenActivityAtStore.clear();
  }
}

export function useLastSeenActivityAt(): string | null {
  return lastSeenActivityAtStore.useStoreValue();
}
