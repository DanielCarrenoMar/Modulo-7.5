import type {
  CoursesViewMode,
  CustomCalendarEvent,
  DefaultStartTab,
  PushPreferences,
  ThemePreference,
} from "@modulo7/shared";
import type { RecentFileEntry } from "../../domain/recentFilesStore.ts";
import type { LocalPalette } from "../theme/palettes.ts";

export type ExpandedModulesMap = Readonly<Record<string, Readonly<Record<number, true>>>>;

export type PreferencesRepositorySource = "local" | "remote";

/**
 * Preferences that synchronize with the worker when server sync is enabled.
 */
export interface SyncedPreferences {
  expandedModules: ExpandedModulesMap;
  recentFiles: readonly RecentFileEntry[];
}

/**
 * Device-local preferences that never synchronize with the server.
 */
export interface DevicePreferences {
  theme: ThemePreference;
  coursesView: CoursesViewMode;
  defaultStartTab: DefaultStartTab;
  autoDownloadLimitMb: number;
  offlineSyncEnabled: boolean;
  offlineSyncOnCellular: boolean;
  activePaletteId: string | null;
  customPalettes: readonly LocalPalette[];
  courseColors: Readonly<Record<string, string>>;
  serverSyncEnabled: boolean;
}

export interface PreferencesSnapshot {
  synced: boolean;
  preferences: SyncedPreferences;
}

export interface PushPreferencesSnapshot {
  enabled: boolean;
  subscribed?: boolean;
  feedToken: string | null;
  preferences: PushPreferences;
}

export interface SavePushPreferencesResult {
  preferences: PushPreferences;
  feedToken: string | null;
  subscribed?: boolean;
  deletedEventUids?: string[];
  customEvents?: CustomCalendarEvent[];
}

export interface PreferencesRepository {
  readonly source: PreferencesRepositorySource;
  getSyncedPreferences: () => Promise<PreferencesSnapshot>;
  saveSyncedPreferences: (preferences: SyncedPreferences) => Promise<PreferencesSnapshot>;
  getPushPreferences: () => Promise<PushPreferencesSnapshot>;
  savePushPreferences: (preferences: PushPreferences) => Promise<SavePushPreferencesResult>;
}

export type SyncedPreferencesRepository = PreferencesRepository;

export interface LocalPreferencesRepository extends PreferencesRepository {
  readonly source: "local";
  getDevicePreferences: () => DevicePreferences;
  saveDevicePreferences: (patch: Partial<DevicePreferences>) => DevicePreferences;
  clearSyncedPreferences: () => void;
}
