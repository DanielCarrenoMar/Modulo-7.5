import { useSyncExternalStore } from "react";

const LAST_SYNCED_AT_STORAGE_KEY = "modulo7:last-synced-at";
const STANDALONE_DISPLAY_MEDIA_QUERIES = [
  "(display-mode: standalone)",
  "(display-mode: window-controls-overlay)",
] as const;

type ConnectivityListener = () => void;

export type ActiveTransferKind = "download" | "drive_upload";

export interface ActiveDownloadProgress {
  id: string;
  name: string;
  kind: ActiveTransferKind;
  loadedBytes: number;
  totalBytes: number | null;
  percent: number | null;
}

interface NetworkInformationLike {
  type?: string;
  effectiveType?: string;
  saveData?: boolean;
  addEventListener?: (type: string, listener: EventListenerOrEventListenerObject) => void;
  removeEventListener?: (type: string, listener: EventListenerOrEventListenerObject) => void;
  addListener?: (listener: () => void) => void;
  removeListener?: (listener: () => void) => void;
}

let syncListeners: ConnectivityListener[] = [];
let syncInProgress = false;
let syncStatusListeners: ConnectivityListener[] = [];
let activeDownloads: ActiveDownloadProgress[] = [];
let activeDownloadSnapshot: ActiveDownloadProgress | null = null;
let downloadListeners: ConnectivityListener[] = [];
let nextDownloadId = 1;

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

function notifyDownloadListeners(): void {
  for (const listener of downloadListeners) {
    listener();
  }
}

function refreshActiveDownloadSnapshot(): void {
  const latest = activeDownloads.at(-1) ?? null;
  activeDownloadSnapshot = latest ? { ...latest } : null;
  notifyDownloadListeners();
}

export function getActiveDownload(): ActiveDownloadProgress | null {
  return activeDownloadSnapshot;
}

export function startDownloadProgress(
  name: string,
  totalBytes: number | null = null,
  kind: ActiveTransferKind = "download",
): string {
  const id = `download-${nextDownloadId}`;
  nextDownloadId += 1;
  const normalizedTotal = totalBytes && totalBytes > 0 ? totalBytes : null;
  activeDownloads = [
    ...activeDownloads,
    {
      id,
      name,
      kind,
      loadedBytes: 0,
      totalBytes: normalizedTotal,
      percent: normalizedTotal ? 0 : null,
    },
  ];
  refreshActiveDownloadSnapshot();
  return id;
}

export function updateDownloadProgress(
  id: string,
  progress: { loadedBytes: number; totalBytes: number | null; percent: number | null },
): void {
  let updated = false;
  activeDownloads = activeDownloads.map((item) => {
    if (item.id !== id) {
      return item;
    }
    updated = true;
    return {
      ...item,
      loadedBytes: progress.loadedBytes,
      totalBytes: progress.totalBytes,
      percent: progress.percent,
    };
  });
  if (updated) {
    refreshActiveDownloadSnapshot();
  }
}

export function finishDownloadProgress(id: string): void {
  const next = activeDownloads.filter((item) => item.id !== id);
  if (next.length === activeDownloads.length) {
    return;
  }
  activeDownloads = next;
  refreshActiveDownloadSnapshot();
}

export function clearDownloadProgress(): void {
  if (activeDownloads.length === 0 && activeDownloadSnapshot === null) {
    return;
  }
  activeDownloads = [];
  refreshActiveDownloadSnapshot();
}

function subscribeDownloadProgress(listener: ConnectivityListener): () => void {
  downloadListeners = [...downloadListeners, listener];
  return () => {
    downloadListeners = downloadListeners.filter((item) => item !== listener);
  };
}

export function useActiveDownload(): ActiveDownloadProgress | null {
  return useSyncExternalStore(subscribeDownloadProgress, getActiveDownload, () => null);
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

function getNetworkConnection(): NetworkInformationLike | null {
  if (typeof window === "undefined" || typeof window.navigator === "undefined") {
    return null;
  }
  const nav = window.navigator as Navigator & {
    connection?: NetworkInformationLike;
    mozConnection?: NetworkInformationLike;
    webkitConnection?: NetworkInformationLike;
  };
  return nav.connection ?? nav.mozConnection ?? nav.webkitConnection ?? null;
}

export interface NetworkConnectionInfo {
  readonly type: string | null;
  readonly effectiveType: string | null;
  readonly saveData: boolean;
}

export function getNetworkConnectionInfo(): NetworkConnectionInfo {
  const connection = getNetworkConnection();
  return {
    type:
      typeof connection?.type === "string" && connection.type.length > 0 ? connection.type : null,
    effectiveType:
      typeof connection?.effectiveType === "string" && connection.effectiveType.length > 0
        ? connection.effectiveType
        : null,
    saveData: connection?.saveData === true,
  };
}

export function isCellularConnection(): boolean {
  return getNetworkConnection()?.type === "cellular";
}

export function isNetworkTypeSupported(): boolean {
  const connectionType = getNetworkConnection()?.type;
  return (
    typeof connectionType === "string" && connectionType.length > 0 && connectionType !== "unknown"
  );
}

export function subscribeNetworkConnection(listener: ConnectivityListener): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }
  const cleanups: Array<() => void> = [];
  const onChange = () => {
    listener();
  };

  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  cleanups.push(() => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  });

  const connection = getNetworkConnection();
  if (connection) {
    if (typeof connection.addEventListener === "function") {
      connection.addEventListener("change", onChange);
      cleanups.push(() => {
        connection.removeEventListener?.("change", onChange);
      });
    } else if (typeof connection.addListener === "function") {
      connection.addListener(onChange);
      cleanups.push(() => {
        connection.removeListener?.(onChange);
      });
    }
  }

  return () => {
    for (const cleanup of cleanups) {
      cleanup();
    }
  };
}

export function useIsCellularConnection(): boolean {
  return useSyncExternalStore(subscribeNetworkConnection, isCellularConnection, () => false);
}

export function useIsNetworkTypeSupported(): boolean {
  return useSyncExternalStore(subscribeNetworkConnection, isNetworkTypeSupported, () => false);
}

export function isInstalledWebApp(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  if (typeof window.matchMedia === "function") {
    for (const query of STANDALONE_DISPLAY_MEDIA_QUERIES) {
      if (window.matchMedia(query).matches) {
        return true;
      }
    }
  }
  const nav = window.navigator as Navigator & { standalone?: boolean };
  if (nav?.standalone === true) {
    return true;
  }
  if (typeof document !== "undefined" && document.referrer.startsWith("android-app://")) {
    return true;
  }
  return false;
}

export function subscribeInstalledWebApp(listener: ConnectivityListener): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }
  const cleanups: Array<() => void> = [];
  if (typeof window.matchMedia === "function") {
    for (const query of STANDALONE_DISPLAY_MEDIA_QUERIES) {
      const mediaQueryList = window.matchMedia(query);
      const onChange = () => {
        listener();
      };
      if (typeof mediaQueryList.addEventListener === "function") {
        mediaQueryList.addEventListener("change", onChange);
        cleanups.push(() => {
          mediaQueryList.removeEventListener("change", onChange);
        });
      } else if (typeof mediaQueryList.addListener === "function") {
        mediaQueryList.addListener(onChange);
        cleanups.push(() => {
          mediaQueryList.removeListener(onChange);
        });
      }
    }
  }
  window.addEventListener("appinstalled", listener);
  cleanups.push(() => {
    window.removeEventListener("appinstalled", listener);
  });
  return () => {
    for (const cleanup of cleanups) {
      cleanup();
    }
  };
}

export function useIsInstalledWebApp(): boolean {
  return useSyncExternalStore(subscribeInstalledWebApp, isInstalledWebApp, () => false);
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
