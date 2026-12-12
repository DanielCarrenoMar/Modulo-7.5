import type { PushPreferences } from "@modulo7/shared";
import {
  getStoredFeedToken,
  getStoredPushPreferences,
  getStoredServerSyncEnabled,
  setStoredPushPreferences,
} from "../../../lib/storage/preferences.ts";
import type {
  PushPreferencesRepository,
  PushPreferencesSnapshot,
  SavePushPreferencesResult,
} from "./pushPreferencesRepository.ts";

function getPreferences(): Promise<PushPreferencesSnapshot> {
  return Promise.resolve({
    enabled: getStoredServerSyncEnabled(),
    feedToken: getStoredFeedToken(),
    preferences: getStoredPushPreferences(),
  });
}

function savePreferences(preferences: PushPreferences): Promise<SavePushPreferencesResult> {
  setStoredPushPreferences(preferences);
  return Promise.resolve({
    preferences: getStoredPushPreferences(),
    feedToken: getStoredFeedToken(),
  });
}

export const localPushPreferencesRepository: PushPreferencesRepository = {
  source: "local",
  getPreferences,
  savePreferences,
};
