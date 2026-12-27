import type { CanvasCourse } from "@modulo7/shared";
import {
  getNavigatorOnline,
  isCellularConnection,
  setLastSyncedAt,
} from "../platform/connectivity.ts";
import { clearHeaderActivities } from "../ui/headerActivity/headerActivityStore.ts";
import { onDatabaseReset } from "./db.ts";
import {
  getStoredOfflineSyncEnabled,
  getStoredOfflineSyncOnCellular,
} from "../ui/preferences/preferencesStore.ts";

export const BYTES_PER_MEGABYTE = 1024 * 1024;
export const OFFLINE_SYNC_ACTIVITY_GROUP = "offline-sync";
export const FILE_DOWNLOAD_ACTIVITY_GROUP = "file-download";

export type OfflineSyncTrigger = "auto" | "manual";

export interface OfflineSyncOptions {
  trigger?: OfflineSyncTrigger;
}

export interface InFlightSyncEntry {
  token: string;
  trigger: OfflineSyncTrigger;
  promise: Promise<CanvasCourse[]>;
}

let inFlightSync: InFlightSyncEntry | null = null;
let syncEpoch = 0;
const syncCancelledListeners: Array<() => void> = [];

export function onSyncCancelled(listener: () => void): void {
  syncCancelledListeners.push(listener);
}

export function getSyncEpoch(): number {
  return syncEpoch;
}

export function isCurrentSyncEpoch(expectedEpoch: number): boolean {
  return expectedEpoch === syncEpoch;
}

export function getInFlightSync(): InFlightSyncEntry | null {
  return inFlightSync;
}

export function setInFlightSync(entry: InFlightSyncEntry): void {
  inFlightSync = entry;
}

export function clearInFlightSyncIfMatches(promise: Promise<CanvasCourse[]>): void {
  if (inFlightSync && inFlightSync.promise === promise) {
    inFlightSync = null;
  }
}

export function canRunOfflineSync(trigger: OfflineSyncTrigger = "auto"): boolean {
  if (!getNavigatorOnline() || !getStoredOfflineSyncEnabled()) {
    return false;
  }
  if (trigger === "auto" && isCellularConnection() && !getStoredOfflineSyncOnCellular()) {
    return false;
  }
  return true;
}

export function cancelInFlightOfflineSync(): void {
  inFlightSync = null;
  syncEpoch += 1;
  for (const listener of syncCancelledListeners) {
    listener();
  }
  clearHeaderActivities(OFFLINE_SYNC_ACTIVITY_GROUP);
  clearHeaderActivities(FILE_DOWNLOAD_ACTIVITY_GROUP);
}

export function cancelInFlightAutoOfflineSync(): void {
  if (inFlightSync?.trigger === "auto") {
    cancelInFlightOfflineSync();
  }
}

onDatabaseReset(() => {
  cancelInFlightOfflineSync();
  setLastSyncedAt(null);
});
