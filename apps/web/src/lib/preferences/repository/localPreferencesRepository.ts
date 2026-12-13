import {
  clearStoredSyncedPreferences,
  getStoredDevicePreferences,
  getStoredServerSyncEnabled,
  getStoredSyncedPreferences,
  saveStoredDevicePreferences,
  setStoredSyncedPreferences,
} from "../preferencesStore.ts";
import type {
  DevicePreferences,
  LocalPreferencesRepository,
  PreferencesSnapshot,
  SyncedPreferences,
} from "./preferencesRepository.ts";

async function getSyncedPreferences(): Promise<PreferencesSnapshot> {
  return {
    synced: getStoredServerSyncEnabled(),
    preferences: getStoredSyncedPreferences(),
  };
}

async function saveSyncedPreferences(
  preferences: SyncedPreferences,
): Promise<PreferencesSnapshot> {
  setStoredSyncedPreferences(preferences);
  return {
    synced: getStoredServerSyncEnabled(),
    preferences: getStoredSyncedPreferences(),
  };
}

function getDevicePreferences(): DevicePreferences {
  return getStoredDevicePreferences();
}

function saveDevicePreferences(patch: Partial<DevicePreferences>): DevicePreferences {
  return saveStoredDevicePreferences(patch);
}

function clearSyncedPreferences(): void {
  clearStoredSyncedPreferences();
}

export const localPreferencesRepository: LocalPreferencesRepository = {
  source: "local",
  getSyncedPreferences,
  saveSyncedPreferences,
  getDevicePreferences,
  saveDevicePreferences,
  clearSyncedPreferences,
};
