import { useSyncExternalStore } from "react";

type StoreListener = () => void;

export interface LocalStorageStoreOptions<T> {
  key: string;
  fallback: T;
  parse: (raw: string | null) => T;
  serialize: (value: T) => string | null;
}

export interface LocalStorageStore<T> {
  getSnapshot: () => T;
  set: (value: T) => void;
  clear: () => void;
  subscribe: (listener: StoreListener) => () => void;
  useStoreValue: () => T;
}

/**
 * Creates a referentially stable, localStorage-backed external store
 * compatible with React's `useSyncExternalStore`.
 */
export function createLocalStorageStore<T>({
  key,
  fallback,
  parse,
  serialize,
}: LocalStorageStoreOptions<T>): LocalStorageStore<T> {
  let listeners: StoreListener[] = [];
  let cachedRaw: string | null | undefined;
  let cachedValue: T = fallback;

  function notify(): void {
    for (const listener of listeners) {
      listener();
    }
  }

  function subscribe(listener: StoreListener): () => void {
    listeners = [...listeners, listener];
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === key) {
        listener();
      }
    };
    window.addEventListener("storage", onStorage);
    return () => {
      listeners = listeners.filter((item) => item !== listener);
      window.removeEventListener("storage", onStorage);
    };
  }

  function getSnapshot(): T {
    if (typeof localStorage === "undefined") {
      return fallback;
    }
    const raw = localStorage.getItem(key);
    if (raw === cachedRaw) {
      return cachedValue;
    }
    cachedRaw = raw;
    try {
      cachedValue = parse(raw);
    } catch {
      cachedValue = fallback;
    }
    return cachedValue;
  }

  function set(value: T): void {
    if (typeof localStorage === "undefined") {
      return;
    }
    const nextRaw = serialize(value);
    if (nextRaw === null) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, nextRaw);
    }
    cachedRaw = nextRaw;
    cachedValue = value;
    notify();
  }

  function clear(): void {
    if (typeof localStorage === "undefined") {
      return;
    }
    const hasStoredKey = localStorage.getItem(key) !== null;
    if (!hasStoredKey && cachedRaw === null && cachedValue === fallback) {
      return;
    }
    localStorage.removeItem(key);
    cachedRaw = null;
    cachedValue = fallback;
    notify();
  }

  function useStoreValue(): T {
    return useSyncExternalStore(subscribe, getSnapshot, () => fallback);
  }

  return {
    getSnapshot,
    set,
    clear,
    subscribe,
    useStoreValue,
  };
}
