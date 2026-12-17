import type { PushPreferences } from "@modulo7/shared";
import { getStoredPat } from "../../auth/canvasSession.ts";
import { normalizeRecentFiles } from "../../domain/recentFilesStore.ts";
import {
  getGlobalStateFromWorker,
  getPushPreferencesFromWorker,
  updateGlobalStateOnWorker,
  updatePushPreferencesOnWorker,
} from "../../platform/pushApi.ts";
import {
  DEFAULT_PUSH_PREFERENCES,
  fromExpandedModulesPayload,
  toExpandedModulesPayload,
} from "./preferencesStore.ts";
import type {
  PreferencesRepository,
  PreferencesSnapshot,
  PushPreferencesSnapshot,
  SavePushPreferencesResult,
  SyncedPreferences,
} from "./preferencesRepository.ts";

async function getSyncedPreferences(): Promise<PreferencesSnapshot> {
  const token = getStoredPat() ?? "";
  const response = await getGlobalStateFromWorker(token);
  return {
    synced: Boolean(response.synced),
    preferences: {
      expandedModules: fromExpandedModulesPayload(response.state?.expandedModules ?? {}),
      recentFiles: normalizeRecentFiles(response.state?.recentFiles),
    },
  };
}

async function saveSyncedPreferences(
  preferences: SyncedPreferences,
): Promise<PreferencesSnapshot> {
  const token = getStoredPat() ?? "";
  const normalizedRecentFiles = normalizeRecentFiles(preferences.recentFiles);
  const response = await updateGlobalStateOnWorker(token, {
    expandedModules: toExpandedModulesPayload(preferences.expandedModules),
    recentFiles: [...normalizedRecentFiles],
  });
  return {
    synced: response.synced ?? true,
    preferences: {
      expandedModules: fromExpandedModulesPayload(response.state?.expandedModules ?? {}),
      recentFiles: normalizeRecentFiles(response.state?.recentFiles),
    },
  };
}

async function getPushPreferences(): Promise<PushPreferencesSnapshot> {
  const token = getStoredPat() ?? "";
  const response = await getPushPreferencesFromWorker(token);
  return {
    enabled: Boolean(response.enabled),
    ...(typeof response.subscribed === "boolean" ? { subscribed: response.subscribed } : {}),
    feedToken: response.feedToken ?? null,
    preferences: response.preferences ?? { ...DEFAULT_PUSH_PREFERENCES },
  };
}

async function savePushPreferences(
  preferences: PushPreferences,
): Promise<SavePushPreferencesResult> {
  const token = getStoredPat() ?? "";
  const response = await updatePushPreferencesOnWorker(token, preferences);
  return {
    preferences: response.preferences ?? preferences,
    feedToken: response.feedToken ?? null,
    ...(typeof response.subscribed === "boolean" ? { subscribed: response.subscribed } : {}),
    ...(Array.isArray(response.deletedEventUids)
      ? { deletedEventUids: response.deletedEventUids }
      : {}),
    ...(Array.isArray(response.customEvents) ? { customEvents: response.customEvents } : {}),
  };
}

export const remotePreferencesRepository: PreferencesRepository = {
  source: "remote",
  getSyncedPreferences,
  saveSyncedPreferences,
  getPushPreferences,
  savePushPreferences,
};
