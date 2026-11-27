import { useSyncExternalStore } from "react";

const LAST_SYNCED_AT_STORAGE_KEY = "modulo7:last-synced-at";

type ConnectivityListener = () => void;

let syncListeners: ConnectivityListener[] = [];
let syncInProgress = false;
let syncStatusListeners: ConnectivityListener[] = [];

function notifySyncListeners(): void {
  for (const listener of syncListeners) {
    listener();
  }
}

function notifySyncStatusListeners(): void {
  for (const listener of syncStatusListeners) {
    listener();
  }
}

export function getSyncInProgress(): boolean {
  return syncInProgress;
}

export function setSyncInProgress(active: boolean): void {
  if (syncInProgress === active) {
    return;
  }
  syncInProgress = active;
  notifySyncStatusListeners();
}

function subscribeSyncStatus(listener: ConnectivityListener): () => void {
  syncStatusListeners = [...syncStatusListeners, listener];
  return () => {
    syncStatusListeners = syncStatusListeners.filter((item) => item !== listener);
  };
}

export function useIsSyncing(): boolean {
  return useSyncExternalStore(subscribeSyncStatus, getSyncInProgress, () => false);
}

export function getNavigatorOnline(): boolean {
  if (typeof window === "undefined" || typeof window.navigator === "undefined") {
    return true;
  }
  return window.navigator.onLine !== false;
}

function subscribeOnlineStatus(listener: ConnectivityListener): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }
  window.addEventListener("online", listener);
  window.addEventListener("offline", listener);
  return () => {
    window.removeEventListener("online", listener);
    window.removeEventListener("offline", listener);
  };
}

export function useIsOnline(): boolean {
  return useSyncExternalStore(subscribeOnlineStatus, getNavigatorOnline, () => true);
}

export function getLastSyncedAt(): string | null {
  if (typeof localStorage === "undefined") {
    return null;
  }
  const value = localStorage.getItem(LAST_SYNCED_AT_STORAGE_KEY)?.trim();
  return value && value.length > 0 ? value : null;
}

export function setLastSyncedAt(isoTimestamp?: string | null): void {
  if (typeof localStorage === "undefined") {
    return;
  }
  if (isoTimestamp === null) {
    localStorage.removeItem(LAST_SYNCED_AT_STORAGE_KEY);
  } else {
    const value = isoTimestamp ?? (Reflect.construct(Date, []) as Date).toISOString();
    localStorage.setItem(LAST_SYNCED_AT_STORAGE_KEY, value);
  }
  notifySyncListeners();
}

function subscribeLastSyncedAt(listener: ConnectivityListener): () => void {
  syncListeners = [...syncListeners, listener];
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === LAST_SYNCED_AT_STORAGE_KEY) {
      listener();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    syncListeners = syncListeners.filter((item) => item !== listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function useLastSyncedAt(): string | null {
  return useSyncExternalStore(subscribeLastSyncedAt, getLastSyncedAt, () => null);
}

export function formatLastSyncedLabel(isoTimestamp: string | null): string | null {
  if (!isoTimestamp) {
    return null;
  }
  const parsed = Date.parse(isoTimestamp);
  if (Number.isNaN(parsed)) {
    return null;
  }
  const date = Reflect.construct(Date, [parsed]) as Date;
  return date.toLocaleTimeString("es-VE", {
    hour: "2-digit",
    minute: "2-digit",
  });
}
