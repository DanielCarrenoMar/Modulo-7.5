import { useSyncExternalStore } from "react";
import { createLocalStorageStore } from "../storage/localStorageStore.ts";

const PAT_STORAGE_KEY = "modulo7:pat";
const PAT_EXPIRED_KEY = "modulo7:pat-expired";
const CALENDAR_FEED_TOKEN_KEY = "modulo7:calendar-feed-token";

const patStore = createLocalStorageStore<string | null>({
  key: PAT_STORAGE_KEY,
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

const patExpiredStore = createLocalStorageStore<boolean>({
  key: PAT_EXPIRED_KEY,
  fallback: false,
  parse: (raw) => raw === "1",
  serialize: (value) => (value ? "1" : null),
});

const feedTokenStore = createLocalStorageStore<string | null>({
  key: CALENDAR_FEED_TOKEN_KEY,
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

export function subscribePat(listener: () => void): () => void {
  return patStore.subscribe(listener);
}

export function getStoredPat(): string | null {
  return patStore.getSnapshot();
}

export function setStoredPat(token: string | null): void {
  const trimmed = token?.trim() ?? "";
  if (trimmed.length > 0) {
    patStore.set(trimmed);
  } else {
    patStore.clear();
  }
  patExpiredStore.clear();
}

export function getPatExpired(): boolean {
  return Boolean(getStoredPat()) && patExpiredStore.getSnapshot();
}

export function setPatExpired(expired: boolean): void {
  if (expired && getStoredPat()) {
    if (patExpiredStore.getSnapshot()) {
      return;
    }
    patExpiredStore.set(true);
  } else {
    if (!patExpiredStore.getSnapshot()) {
      return;
    }
    patExpiredStore.clear();
  }
}

export function usePat(): string | null {
  return patStore.useStoreValue();
}

export function usePatExpired(): boolean {
  const subscribe = (listener: () => void) => {
    const unsubPat = patStore.subscribe(listener);
    const unsubExpired = patExpiredStore.subscribe(listener);
    return () => {
      unsubPat();
      unsubExpired();
    };
  };
  return useSyncExternalStore(subscribe, getPatExpired, () => false);
}

export function getStoredFeedToken(): string | null {
  return feedTokenStore.getSnapshot();
}

export function setStoredFeedToken(token: string | null): void {
  const trimmed = token?.trim() ?? "";
  if (trimmed.length > 0) {
    feedTokenStore.set(trimmed);
  } else {
    feedTokenStore.clear();
  }
}

export function useFeedToken(): string | null {
  return feedTokenStore.useStoreValue();
}
