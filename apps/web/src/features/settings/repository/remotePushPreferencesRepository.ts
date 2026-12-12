import type { PushPreferences } from "@modulo7/shared";
import { getStoredPat } from "../../../lib/auth/canvasSession.ts";
import {
  getPushPreferencesFromWorker,
  updatePushPreferencesOnWorker,
} from "../../../lib/push/pushApi.ts";
import { DEFAULT_PUSH_PREFERENCES } from "../../../lib/storage/preferences.ts";
import type {
  PushPreferencesRepository,
  PushPreferencesSnapshot,
  SavePushPreferencesResult,
} from "./pushPreferencesRepository.ts";

async function getPreferences(): Promise<PushPreferencesSnapshot> {
  const token = getStoredPat() ?? "";
  const response = await getPushPreferencesFromWorker(token);
  return {
    enabled: Boolean(response.enabled),
    ...(typeof response.subscribed === "boolean" ? { subscribed: response.subscribed } : {}),
    feedToken: response.feedToken ?? null,
    preferences: response.preferences ?? { ...DEFAULT_PUSH_PREFERENCES },
  };
}

async function savePreferences(preferences: PushPreferences): Promise<SavePushPreferencesResult> {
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

export const remotePushPreferencesRepository: PushPreferencesRepository = {
  source: "remote",
  getPreferences,
  savePreferences,
};
