import type { PushPreferences } from "@modulo7/shared";
import { getStoredFeedToken } from "../../auth/canvasSession.ts";
import {
  clearStoredSyncedPreferences,
  getStoredDevicePreferences,
  getStoredPushPreferences,
  getStoredServerSyncEnabled,
  getStoredSyncedPreferences,
  saveStoredDevicePreferences,
  setStoredPushPreferences,
  setStoredSyncedPreferences,
} from "../preferencesStore.ts";
import type {
  DevicePreferences,
  LocalPreferencesRepository,
  PreferencesSnapshot,
  PushPreferencesSnapshot,
  SavePushPreferencesResult,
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

function getPushPreferences(): Promise<PushPreferencesSnapshot> {
  return Promise.resolve({
    enabled: getStoredServerSyncEnabled(),
    feedToken: getStoredFeedToken(),
    preferences: getStoredPushPreferences(),
  });
}

function savePushPreferences(preferences: PushPreferences): Promise<SavePushPreferencesResult> {
  setStoredPushPreferences(preferences);
  return Promise.resolve({
    preferences: getStoredPushPreferences(),
    feedToken: getStoredFeedToken(),
  });
}

export const localPreferencesRepository: LocalPreferencesRepository = {
  source: "local",
  getSyncedPreferences,
  saveSyncedPreferences,
  getPushPreferences,
  savePushPreferences,
  getDevicePreferences,
  saveDevicePreferences,
  clearSyncedPreferences,
};
