import type { CoursesViewMode, PushPreferences, ThemePreference } from "@modulo7/shared";
import { useSyncExternalStore } from "react";
import { isInstalledWebApp, subscribeInstalledWebApp } from "../pwa/connectivity.ts";
import type { LocalPalette } from "../theme/palettes.ts";
import { createLocalStorageStore } from "./localStorageStore.ts";

// Re-export session helpers so existing imports from preferences.ts remain valid
// while keeping session state decoupled in lib/auth/canvasSession.ts.
export {
  getPatExpired,
  getStoredFeedToken,
  getStoredPat,
  setPatExpired,
  setStoredFeedToken,
  setStoredPat,
  useFeedToken,
  usePat,
  usePatExpired,
} from "../auth/canvasSession.ts";

const THEME_STORAGE_KEY = "modulo7:theme";
const COURSES_VIEW_STORAGE_KEY = "modulo7:courses-view";
const AUTO_DOWNLOAD_LIMIT_MB_KEY = "modulo7:auto-download-limit-mb";
const OFFLINE_SYNC_ENABLED_KEY = "modulo7:offline-sync-enabled";
const OFFLINE_SYNC_ON_CELLULAR_KEY = "modulo7:offline-sync-on-cellular";
const ACTIVE_PALETTE_ID_KEY = "modulo7:active-palette-id";
const CUSTOM_PALETTES_KEY = "modulo7:custom-palettes";
const PUSH_PREFERENCES_KEY = "modulo7:push-preferences";
const SERVER_SYNC_ENABLED_KEY = "modulo7:server-sync-enabled";
const LAST_SEEN_ACTIVITY_AT_KEY = "modulo7:last-seen-activity-at";

export const DEFAULT_PUSH_PREFERENCES: PushPreferences = {
  gradeNotificationsEnabled: false,
  remindersEnabled: false,
  reminderWindowsHours: [168, 72, 24],
  calendarFeedEnabled: false,
  messageNotificationsEnabled: false,
};

export const DEFAULT_AUTO_DOWNLOAD_LIMIT_MB = 10;

type StoreListener = () => void;

let listeners: StoreListener[] = [];

const EMPTY_PALETTES: readonly LocalPalette[] = [];

const customPalettesStore = createLocalStorageStore<readonly LocalPalette[]>({
  key: CUSTOM_PALETTES_KEY,
  fallback: EMPTY_PALETTES,
  parse: (raw) => {
    if (!raw) {
      return EMPTY_PALETTES;
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      return EMPTY_PALETTES;
    }
    return parsed.filter(
      (item): item is LocalPalette =>
        Boolean(item) &&
        typeof item === "object" &&
        typeof (item as LocalPalette).id === "string" &&
        typeof (item as LocalPalette).name === "string" &&
        Boolean((item as LocalPalette).tokens),
    );
  },
  serialize: (palettes) => JSON.stringify(palettes),
});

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

function notifyListeners(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function subscribePreferences(listener: StoreListener): () => void {
  listeners = [...listeners, listener];
  const onStorage = () => {
    listener();
  };
  window.addEventListener("storage", onStorage);
  const unsubscribeInstallState = subscribeInstalledWebApp(listener);
  return () => {
    listeners = listeners.filter((item) => item !== listener);
    window.removeEventListener("storage", onStorage);
    unsubscribeInstallState();
  };
}

export function getStoredTheme(): ThemePreference {
  const value = localStorage.getItem(THEME_STORAGE_KEY);
  if (value === "light" || value === "dark" || value === "system") {
    return value;
  }
  return "system";
}

export function setStoredTheme(preference: ThemePreference): void {
  localStorage.setItem(THEME_STORAGE_KEY, preference);
  notifyListeners();
}

export function getStoredCoursesView(): CoursesViewMode {
  const value = localStorage.getItem(COURSES_VIEW_STORAGE_KEY);
  if (value === "blocks" || value === "list") {
    return value;
  }
  return "blocks";
}

export function setStoredCoursesView(viewMode: CoursesViewMode): void {
  localStorage.setItem(COURSES_VIEW_STORAGE_KEY, viewMode);
  notifyListeners();
}

export function getStoredAutoDownloadLimitMb(): number {
  const raw = localStorage.getItem(AUTO_DOWNLOAD_LIMIT_MB_KEY);
  if (raw === null) {
    return DEFAULT_AUTO_DOWNLOAD_LIMIT_MB;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return DEFAULT_AUTO_DOWNLOAD_LIMIT_MB;
  }
  return parsed;
}

export function setStoredAutoDownloadLimitMb(limitMb: number): void {
  const normalized =
    Number.isFinite(limitMb) && limitMb >= 0 ? limitMb : DEFAULT_AUTO_DOWNLOAD_LIMIT_MB;
  localStorage.setItem(AUTO_DOWNLOAD_LIMIT_MB_KEY, String(normalized));
  notifyListeners();
}

export function getStoredOfflineSyncEnabled(): boolean {
  const raw = localStorage.getItem(OFFLINE_SYNC_ENABLED_KEY);
  if (raw === "true") {
    return true;
  }
  if (raw === "false") {
    return false;
  }
  return isInstalledWebApp();
}

export function setStoredOfflineSyncEnabled(enabled: boolean): void {
  localStorage.setItem(OFFLINE_SYNC_ENABLED_KEY, enabled ? "true" : "false");
  notifyListeners();
}

export function getStoredOfflineSyncOnCellular(): boolean {
  return localStorage.getItem(OFFLINE_SYNC_ON_CELLULAR_KEY) === "true";
}

export function setStoredOfflineSyncOnCellular(enabled: boolean): void {
  localStorage.setItem(OFFLINE_SYNC_ON_CELLULAR_KEY, enabled ? "true" : "false");
  notifyListeners();
}

export function getStoredActivePaletteId(): string | null {
  const value = localStorage.getItem(ACTIVE_PALETTE_ID_KEY)?.trim();
  return value && value.length > 0 ? value : null;
}

export function setStoredActivePaletteId(paletteId: string | null): void {
  const trimmed = paletteId?.trim() ?? "";
  if (trimmed.length > 0) {
    localStorage.setItem(ACTIVE_PALETTE_ID_KEY, trimmed);
  } else {
    localStorage.removeItem(ACTIVE_PALETTE_ID_KEY);
  }
  notifyListeners();
}

export function getStoredCustomPalettes(): readonly LocalPalette[] {
  return customPalettesStore.getSnapshot();
}

export function setStoredCustomPalettes(palettes: readonly LocalPalette[]): void {
  customPalettesStore.set([...palettes]);
}

export function useThemePreference(): ThemePreference {
  return useSyncExternalStore(subscribePreferences, getStoredTheme, () => "system");
}

export function useCoursesViewPreference(): CoursesViewMode {
  return useSyncExternalStore(subscribePreferences, getStoredCoursesView, () => "blocks");
}

export function useAutoDownloadLimitMb(): number {
  return useSyncExternalStore(
    subscribePreferences,
    getStoredAutoDownloadLimitMb,
    () => DEFAULT_AUTO_DOWNLOAD_LIMIT_MB,
  );
}

export function useOfflineSyncEnabled(): boolean {
  return useSyncExternalStore(subscribePreferences, getStoredOfflineSyncEnabled, () => false);
}

export function useOfflineSyncOnCellular(): boolean {
  return useSyncExternalStore(subscribePreferences, getStoredOfflineSyncOnCellular, () => false);
}

export function useActivePaletteId(): string | null {
  return useSyncExternalStore(subscribePreferences, getStoredActivePaletteId, () => null);
}

export function useCustomPalettes(): readonly LocalPalette[] {
  return customPalettesStore.useStoreValue();
}

export function getStoredPushPreferences(): PushPreferences {
  return pushPreferencesStore.getSnapshot();
}

export function setStoredPushPreferences(preferences: PushPreferences): void {
  pushPreferencesStore.set(preferences);
}

export function usePushPreferences(): PushPreferences {
  return pushPreferencesStore.useStoreValue();
}

export function getStoredServerSyncEnabled(): boolean {
  return localStorage.getItem(SERVER_SYNC_ENABLED_KEY) === "1";
}

export function setStoredServerSyncEnabled(enabled: boolean): void {
  if (enabled) {
    localStorage.setItem(SERVER_SYNC_ENABLED_KEY, "1");
  } else {
    localStorage.removeItem(SERVER_SYNC_ENABLED_KEY);
  }
  notifyListeners();
}

export function useServerSyncEnabled(): boolean {
  return useSyncExternalStore(subscribePreferences, getStoredServerSyncEnabled, () => false);
}

export function getStoredLastSeenActivityAt(): string | null {
  const value = localStorage.getItem(LAST_SEEN_ACTIVITY_AT_KEY)?.trim();
  return value && value.length > 0 ? value : null;
}

export function setStoredLastSeenActivityAt(isoTimestamp: string | null): void {
  const trimmed = isoTimestamp?.trim() ?? "";
  if (trimmed.length > 0) {
    localStorage.setItem(LAST_SEEN_ACTIVITY_AT_KEY, trimmed);
  } else {
    localStorage.removeItem(LAST_SEEN_ACTIVITY_AT_KEY);
  }
  notifyListeners();
}

export function useLastSeenActivityAt(): string | null {
  return useSyncExternalStore(subscribePreferences, getStoredLastSeenActivityAt, () => null);
}
