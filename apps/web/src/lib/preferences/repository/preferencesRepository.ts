import type { CoursesViewMode, ThemePreference } from "@modulo7/shared";
import type { LocalPalette } from "../../theme/palettes.ts";

export type ExpandedModulesMap = Readonly<Record<string, Readonly<Record<number, true>>>>;

export type PreferencesRepositorySource = "local" | "remote";

/**
 * Preferences that synchronize with the worker when server sync is enabled.
 */
export interface SyncedPreferences {
  expandedModules: ExpandedModulesMap;
}

/**
 * Device-local preferences that never synchronize with the server.
 */
export interface DevicePreferences {
  theme: ThemePreference;
  coursesView: CoursesViewMode;
  autoDownloadLimitMb: number;
  offlineSyncEnabled: boolean;
  offlineSyncOnCellular: boolean;
  activePaletteId: string | null;
  customPalettes: readonly LocalPalette[];
  serverSyncEnabled: boolean;
}

export interface PreferencesSnapshot {
  synced: boolean;
  preferences: SyncedPreferences;
}

export interface SyncedPreferencesRepository {
  readonly source: PreferencesRepositorySource;
  getSyncedPreferences: () => Promise<PreferencesSnapshot>;
  saveSyncedPreferences: (preferences: SyncedPreferences) => Promise<PreferencesSnapshot>;
}

export interface LocalPreferencesRepository extends SyncedPreferencesRepository {
  readonly source: "local";
  getDevicePreferences: () => DevicePreferences;
  saveDevicePreferences: (patch: Partial<DevicePreferences>) => DevicePreferences;
  clearSyncedPreferences: () => void;
}
