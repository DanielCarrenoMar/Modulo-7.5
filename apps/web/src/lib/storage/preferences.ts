import type { CoursesViewMode, PushPreferences, ThemePreference } from "@modulo7/shared";
import { useSyncExternalStore } from "react";
import { isInstalledWebApp, subscribeInstalledWebApp } from "../pwa/connectivity.ts";
import type { LocalPalette } from "../theme/palettes.ts";

const PAT_STORAGE_KEY = "modulo7:pat";
const PAT_EXPIRED_KEY = "modulo7:pat-expired";
const THEME_STORAGE_KEY = "modulo7:theme";
const COURSES_VIEW_STORAGE_KEY = "modulo7:courses-view";
const AUTO_DOWNLOAD_LIMIT_MB_KEY = "modulo7:auto-download-limit-mb";
const OFFLINE_SYNC_ENABLED_KEY = "modulo7:offline-sync-enabled";
const OFFLINE_SYNC_ON_CELLULAR_KEY = "modulo7:offline-sync-on-cellular";
const ACTIVE_PALETTE_ID_KEY = "modulo7:active-palette-id";
const CUSTOM_PALETTES_KEY = "modulo7:custom-palettes";
const PUSH_PREFERENCES_KEY = "modulo7:push-preferences";
const CALENDAR_FEED_TOKEN_KEY = "modulo7:calendar-feed-token";
const SERVER_SYNC_ENABLED_KEY = "modulo7:server-sync-enabled";

export const DEFAULT_PUSH_PREFERENCES: PushPreferences = {
  gradeNotificationsEnabled: false,
  remindersEnabled: false,
  reminderWindowsHours: [24, 6, 2],
  calendarFeedEnabled: false,
};

export const DEFAULT_AUTO_DOWNLOAD_LIMIT_MB = 10;

type StoreListener = () => void;

let listeners: StoreListener[] = [];
let cachedCustomPalettesRaw: string | null | undefined;
let cachedCustomPalettesValue: readonly LocalPalette[] = [];
let cachedPushPreferencesRaw: string | null | undefined;
let cachedPushPreferencesValue: PushPreferences = DEFAULT_PUSH_PREFERENCES;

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

export function getStoredPat(): string | null {
  const value = localStorage.getItem(PAT_STORAGE_KEY)?.trim();
  return value && value.length > 0 ? value : null;
}

export function setStoredPat(token: string | null): void {
  const trimmed = token?.trim() ?? "";
  if (trimmed.length > 0) {
    localStorage.setItem(PAT_STORAGE_KEY, trimmed);
  } else {
    localStorage.removeItem(PAT_STORAGE_KEY);
  }
  localStorage.removeItem(PAT_EXPIRED_KEY);
  notifyListeners();
}

export function getPatExpired(): boolean {
  return Boolean(getStoredPat()) && localStorage.getItem(PAT_EXPIRED_KEY) === "1";
}

export function setPatExpired(expired: boolean): void {
  if (expired && getStoredPat()) {
    if (localStorage.getItem(PAT_EXPIRED_KEY) === "1") {
      return;
    }
    localStorage.setItem(PAT_EXPIRED_KEY, "1");
  } else {
    if (localStorage.getItem(PAT_EXPIRED_KEY) === null) {
      return;
    }
    localStorage.removeItem(PAT_EXPIRED_KEY);
  }
  notifyListeners();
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
  const raw = localStorage.getItem(CUSTOM_PALETTES_KEY);
  if (raw === cachedCustomPalettesRaw) {
    return cachedCustomPalettesValue;
  }
  cachedCustomPalettesRaw = raw;
  if (!raw) {
    cachedCustomPalettesValue = [];
    return cachedCustomPalettesValue;
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      cachedCustomPalettesValue = parsed.filter(
        (item): item is LocalPalette =>
          Boolean(item) &&
          typeof item === "object" &&
          typeof (item as LocalPalette).id === "string" &&
          typeof (item as LocalPalette).name === "string" &&
          Boolean((item as LocalPalette).tokens),
      );
      return cachedCustomPalettesValue;
    }
  } catch {
    // Ignore malformed local palette data.
  }
  cachedCustomPalettesValue = [];
  return cachedCustomPalettesValue;
}

export function setStoredCustomPalettes(palettes: readonly LocalPalette[]): void {
  const serialized = JSON.stringify(palettes);
  localStorage.setItem(CUSTOM_PALETTES_KEY, serialized);
  cachedCustomPalettesRaw = serialized;
  cachedCustomPalettesValue = [...palettes];
  notifyListeners();
}

export function usePat(): string | null {
  return useSyncExternalStore(subscribePreferences, getStoredPat, () => null);
}

export function usePatExpired(): boolean {
  return useSyncExternalStore(subscribePreferences, getPatExpired, () => false);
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
  return useSyncExternalStore(subscribePreferences, getStoredCustomPalettes, () => []);
}

export function getStoredPushPreferences(): PushPreferences {
  const raw = localStorage.getItem(PUSH_PREFERENCES_KEY);
  if (raw === cachedPushPreferencesRaw) {
    return cachedPushPreferencesValue;
  }
  if (!raw) {
    cachedPushPreferencesRaw = raw;
    cachedPushPreferencesValue = DEFAULT_PUSH_PREFERENCES;
    return cachedPushPreferencesValue;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<PushPreferences>;
    const normalized: PushPreferences = {
      gradeNotificationsEnabled: Boolean(parsed.gradeNotificationsEnabled),
      remindersEnabled:
        typeof parsed.remindersEnabled === "boolean"
          ? parsed.remindersEnabled
          : DEFAULT_PUSH_PREFERENCES.remindersEnabled,
      reminderWindowsHours: Array.isArray(parsed.reminderWindowsHours)
        ? parsed.reminderWindowsHours.filter((v) => typeof v === "number" && Number.isFinite(v))
        : DEFAULT_PUSH_PREFERENCES.reminderWindowsHours,
      calendarFeedEnabled: Boolean(parsed.calendarFeedEnabled),
    };
    cachedPushPreferencesRaw = raw;
    cachedPushPreferencesValue = normalized;
    return normalized;
  } catch {
    cachedPushPreferencesRaw = raw;
    cachedPushPreferencesValue = DEFAULT_PUSH_PREFERENCES;
    return cachedPushPreferencesValue;
  }
}

export function setStoredPushPreferences(preferences: PushPreferences): void {
  const serialized = JSON.stringify(preferences);
  localStorage.setItem(PUSH_PREFERENCES_KEY, serialized);
  cachedPushPreferencesRaw = serialized;
  cachedPushPreferencesValue = preferences;
  notifyListeners();
}

export function usePushPreferences(): PushPreferences {
  return useSyncExternalStore(
    subscribePreferences,
    getStoredPushPreferences,
    () => DEFAULT_PUSH_PREFERENCES,
  );
}

export function getStoredFeedToken(): string | null {
  const value = localStorage.getItem(CALENDAR_FEED_TOKEN_KEY)?.trim();
  return value && value.length > 0 ? value : null;
}

export function setStoredFeedToken(token: string | null): void {
  const trimmed = token?.trim() ?? "";
  if (trimmed.length > 0) {
    localStorage.setItem(CALENDAR_FEED_TOKEN_KEY, trimmed);
  } else {
    localStorage.removeItem(CALENDAR_FEED_TOKEN_KEY);
  }
  notifyListeners();
}

export function useFeedToken(): string | null {
  return useSyncExternalStore(subscribePreferences, getStoredFeedToken, () => null);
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
