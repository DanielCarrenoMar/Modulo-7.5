import type { PushPreferences } from "@modulo7/shared";
import { createLocalStorageStore } from "../../../lib/storage/localStorageStore.ts";

const PUSH_PREFERENCES_KEY = "modulo7:push-preferences";

export const DEFAULT_PUSH_PREFERENCES: PushPreferences = {
  gradeNotificationsEnabled: false,
  remindersEnabled: false,
  reminderWindowsHours: [168, 72, 24],
  calendarFeedEnabled: false,
  messageNotificationsEnabled: false,
};

const pushPreferencesStore = createLocalStorageStore<PushPreferences>({
  key: PUSH_PREFERENCES_KEY,
  fallback: DEFAULT_PUSH_PREFERENCES,
  parse: (raw) => {
    if (!raw) {
      return DEFAULT_PUSH_PREFERENCES;
    }
    const parsed = JSON.parse(raw) as Partial<PushPreferences>;
    return {
      gradeNotificationsEnabled: Boolean(parsed.gradeNotificationsEnabled),
      remindersEnabled:
        typeof parsed.remindersEnabled === "boolean"
          ? parsed.remindersEnabled
          : DEFAULT_PUSH_PREFERENCES.remindersEnabled,
      reminderWindowsHours: Array.isArray(parsed.reminderWindowsHours)
        ? parsed.reminderWindowsHours.filter((v) => typeof v === "number" && Number.isFinite(v))
        : DEFAULT_PUSH_PREFERENCES.reminderWindowsHours,
      calendarFeedEnabled: Boolean(parsed.calendarFeedEnabled),
      messageNotificationsEnabled: Boolean(parsed.messageNotificationsEnabled),
    };
  },
  serialize: (preferences) => JSON.stringify(preferences),
});

export function getStoredPushPreferences(): PushPreferences {
  return pushPreferencesStore.getSnapshot();
}

export function setStoredPushPreferences(preferences: PushPreferences): void {
  pushPreferencesStore.set(preferences);
}

export function usePushPreferences(): PushPreferences {
  return pushPreferencesStore.useStoreValue();
}
