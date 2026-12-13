import { getStoredPat } from "../../auth/canvasSession.ts";
import { getGlobalStateFromWorker, updateGlobalStateOnWorker } from "../../push/pushApi.ts";
import { fromExpandedModulesPayload, toExpandedModulesPayload } from "../preferencesStore.ts";
import type {
  PreferencesSnapshot,
  SyncedPreferences,
  SyncedPreferencesRepository,
} from "./preferencesRepository.ts";

async function getSyncedPreferences(): Promise<PreferencesSnapshot> {
  const token = getStoredPat() ?? "";
  const response = await getGlobalStateFromWorker(token);
  return {
    synced: Boolean(response.synced),
    preferences: {
      expandedModules: fromExpandedModulesPayload(response.state?.expandedModules ?? {}),
    },
  };
}

async function saveSyncedPreferences(
  preferences: SyncedPreferences,
): Promise<PreferencesSnapshot> {
  const token = getStoredPat() ?? "";
  const response = await updateGlobalStateOnWorker(token, {
    expandedModules: toExpandedModulesPayload(preferences.expandedModules),
  });
  return {
    synced: response.synced ?? true,
    preferences: {
      expandedModules: fromExpandedModulesPayload(response.state?.expandedModules ?? {}),
    },
  };
}

export const remotePreferencesRepository: SyncedPreferencesRepository = {
  source: "remote",
  getSyncedPreferences,
  saveSyncedPreferences,
};
