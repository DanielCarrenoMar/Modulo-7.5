import type { CoursesViewMode, ThemePreference } from "@modulo7/shared";
import { useSyncExternalStore } from "react";
import { isInstalledWebApp, subscribeInstalledWebApp } from "../pwa/connectivity.ts";
import type { LocalPalette } from "../theme/palettes.ts";

const PAT_STORAGE_KEY = "modulo7:pat";
const THEME_STORAGE_KEY = "modulo7:theme";
const COURSES_VIEW_STORAGE_KEY = "modulo7:courses-view";
const AUTO_DOWNLOAD_LIMIT_MB_KEY = "modulo7:auto-download-limit-mb";
const OFFLINE_SYNC_ENABLED_KEY = "modulo7:offline-sync-enabled";
const OFFLINE_SYNC_ON_CELLULAR_KEY = "modulo7:offline-sync-on-cellular";
const ACTIVE_PALETTE_ID_KEY = "modulo7:active-palette-id";
const CUSTOM_PALETTES_KEY = "modulo7:custom-palettes";

export const DEFAULT_AUTO_DOWNLOAD_LIMIT_MB = 10;

type StoreListener = () => void;

let listeners: StoreListener[] = [];
let cachedCustomPalettesRaw: string | null | undefined;
let cachedCustomPalettesValue: readonly LocalPalette[] = [];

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
