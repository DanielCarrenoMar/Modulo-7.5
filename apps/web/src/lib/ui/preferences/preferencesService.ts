import type { PushPreferences } from "@modulo7/shared";
import { getStoredPat, setStoredFeedToken } from "../../auth/canvasSession.ts";
import {
  areRecentFilesEqual,
  getRecentFiles,
  mergeRecentFiles,
  recordRecentFile,
  type RecentFileEntry,
  type RecordRecentFileInput,
} from "../../domain/recentFilesStore.ts";
import { getNavigatorOnline } from "../../platform/connectivity.ts";
import {
  clearExpandedModulesForCourseInStore,
  DEFAULT_PUSH_PREFERENCES,
  getExpandedModulesMap,
  getStoredServerSyncEnabled,
  pruneExpandedModulesForCoursesInStore,
  reconcileExpandedModulesInStore,
  setStoredServerSyncEnabled,
  toggleExpandedModuleInStore,
  toExpandedModulesPayload,
} from "./preferencesStore.ts";
import { localPreferencesRepository } from "./localPreferencesRepository.ts";
import type {
  DevicePreferences,
  PushPreferencesSnapshot,
  SavePushPreferencesResult,
  SyncedPreferences,
} from "./preferencesRepository.ts";
import { remotePreferencesRepository } from "./remotePreferencesRepository.ts";

const PENDING_PREFERENCES_SYNC_KEY = "modulo7:preferences-pending-sync";
const inFlightSyncByToken = new Map<string, Promise<SyncedPreferences>>();

function hasPendingSync(): boolean {
  if (typeof localStorage === "undefined") {
    return false;
  }
  return localStorage.getItem(PENDING_PREFERENCES_SYNC_KEY) === "1";
}

function setPendingSync(pending: boolean): void {
  if (typeof localStorage === "undefined") {
    return;
  }
  if (pending) {
    localStorage.setItem(PENDING_PREFERENCES_SYNC_KEY, "1");
  } else {
    localStorage.removeItem(PENDING_PREFERENCES_SYNC_KEY);
  }
}

async function pushSyncedPreferencesIfEnabled(token?: string): Promise<void> {
  const activeToken = (token ?? getStoredPat() ?? "").trim();
  if (!activeToken || !getStoredServerSyncEnabled()) {
    return;
  }
  if (!getNavigatorOnline()) {
    setPendingSync(true);
    return;
  }
  try {
    const local = await localPreferencesRepository.getSyncedPreferences();
    await remotePreferencesRepository.saveSyncedPreferences(local.preferences);
    setPendingSync(false);
  } catch {
    setPendingSync(true);
  }
}

export function getSyncedPreferencesPayload(): {
  expandedModules: Record<string, number[]>;
  recentFiles: RecentFileEntry[];
} {
  return {
    expandedModules: toExpandedModulesPayload(getExpandedModulesMap()),
    recentFiles: [...getRecentFiles()],
  };
}

export function updateDevicePreferences(patch: Partial<DevicePreferences>): DevicePreferences {
  return localPreferencesRepository.saveDevicePreferences(patch);
}

export function getCourseColorsPreference(): Readonly<Record<string, string>> {
  return localPreferencesRepository.getDevicePreferences().courseColors;
}

export function setCourseColorPreference(
  courseId: number,
  hexColor: string,
): Readonly<Record<string, string>> {
  const current = localPreferencesRepository.getDevicePreferences().courseColors;
  const next = {
    ...current,
    [`course_${courseId}`]: hexColor,
  };
  return localPreferencesRepository.saveDevicePreferences({ courseColors: next }).courseColors;
}

export async function toggleCourseExpandedModule(
  courseId: number,
  moduleId: number,
  token?: string,
): Promise<void> {
  toggleExpandedModuleInStore(courseId, moduleId);
  await pushSyncedPreferencesIfEnabled(token);
}

export async function reconcileCourseExpandedModules(
  courseId: number,
  validModuleIds: readonly number[],
  token?: string,
): Promise<void> {
  const before = getExpandedModulesMap();
  reconcileExpandedModulesInStore(courseId, validModuleIds);
  const after = getExpandedModulesMap();
  if (before !== after) {
    await pushSyncedPreferencesIfEnabled(token);
  }
}

export async function clearCourseExpandedModules(
  courseId: number,
  token?: string,
): Promise<void> {
  const before = getExpandedModulesMap();
  clearExpandedModulesForCourseInStore(courseId);
  const after = getExpandedModulesMap();
  if (before !== after) {
    await pushSyncedPreferencesIfEnabled(token);
  }
}

export async function pruneCoursesExpandedModules(
  accessibleCourseIds: readonly number[],
  token?: string,
): Promise<void> {
  const before = getExpandedModulesMap();
  pruneExpandedModulesForCoursesInStore(accessibleCourseIds);
  const after = getExpandedModulesMap();
  if (before !== after) {
    await pushSyncedPreferencesIfEnabled(token);
  }
}

export async function recordRecentFilePreference(
  input: RecordRecentFileInput,
  token?: string,
): Promise<void> {
  const before = getRecentFiles();
  recordRecentFile(input);
  const after = getRecentFiles();
  if (!areRecentFilesEqual(before, after)) {
    await pushSyncedPreferencesIfEnabled(token);
  }
}

async function runSyncPreferencesWithWorker(token: string): Promise<SyncedPreferences> {
  const local = await localPreferencesRepository.getSyncedPreferences();
  if (!token || !getNavigatorOnline()) {
    return local.preferences;
  }

  try {
    if (hasPendingSync() && getStoredServerSyncEnabled()) {
      const pushed = await remotePreferencesRepository.saveSyncedPreferences(local.preferences);
      setPendingSync(false);
      await localPreferencesRepository.saveSyncedPreferences(pushed.preferences);
      return pushed.preferences;
    }

    const remote = await remotePreferencesRepository.getSyncedPreferences();
    if (!remote.synced) {
      return local.preferences;
    }

    const mergedRecentFiles = mergeRecentFiles(
      local.preferences.recentFiles,
      remote.preferences.recentFiles,
    );
    const mergedPreferences: SyncedPreferences = {
      expandedModules: remote.preferences.expandedModules,
      recentFiles: mergedRecentFiles,
    };

    setStoredServerSyncEnabled(true);
    await localPreferencesRepository.saveSyncedPreferences(mergedPreferences);

    if (!areRecentFilesEqual(mergedRecentFiles, remote.preferences.recentFiles)) {
      try {
        await remotePreferencesRepository.saveSyncedPreferences(mergedPreferences);
        setPendingSync(false);
      } catch {
        setPendingSync(true);
      }
    } else {
      setPendingSync(false);
    }

    return mergedPreferences;
  } catch {
    return local.preferences;
  }
}

export function syncPreferencesWithWorker(token: string): Promise<SyncedPreferences> {
  const normalizedToken = token.trim();
  const existing = inFlightSyncByToken.get(normalizedToken);
  if (existing) {
    return existing;
  }

  const syncPromise = runSyncPreferencesWithWorker(normalizedToken).finally(() => {
    inFlightSyncByToken.delete(normalizedToken);
  });
  inFlightSyncByToken.set(normalizedToken, syncPromise);
  return syncPromise;
}

export function getLocalPushPreferences(): Promise<PushPreferencesSnapshot> {
  return localPreferencesRepository.getPushPreferences();
}

export function saveLocalPushPreferences(
  preferences: PushPreferences,
): Promise<SavePushPreferencesResult> {
  return localPreferencesRepository.savePushPreferences(preferences);
}

export function resetLocalPushPreferences(): Promise<SavePushPreferencesResult> {
  return localPreferencesRepository.savePushPreferences({ ...DEFAULT_PUSH_PREFERENCES });
}

function applyFeedTokenFromPushResponse(
  preferences: PushPreferences,
  feedToken: string | null,
): void {
  if (preferences.calendarFeedEnabled && feedToken) {
    setStoredFeedToken(feedToken);
  } else if (!preferences.calendarFeedEnabled) {
    setStoredFeedToken(null);
  }
}

export async function syncPushPreferencesFromWorker(): Promise<PushPreferencesSnapshot> {
  const response = await remotePreferencesRepository.getPushPreferences();
  setStoredServerSyncEnabled(response.enabled);
  await localPreferencesRepository.savePushPreferences(response.preferences);
  applyFeedTokenFromPushResponse(response.preferences, response.feedToken);
  return response;
}

export async function saveRemotePushPreferences(
  preferences: PushPreferences,
): Promise<SavePushPreferencesResult> {
  const response = await remotePreferencesRepository.savePushPreferences(preferences);
  applyFeedTokenFromPushResponse(preferences, response.feedToken);
  return response;
}
