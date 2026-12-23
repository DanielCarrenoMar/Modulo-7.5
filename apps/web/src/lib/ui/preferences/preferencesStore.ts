import type {
  CoursesViewMode,
  DefaultStartTab,
  PushPreferences,
  ThemePreference,
} from "@modulo7/shared";
import { useSyncExternalStore } from "react";
import { getStoredPat, subscribePat } from "../../auth/canvasSession.ts";
import { isInstalledWebApp, subscribeInstalledWebApp } from "../../platform/connectivity.ts";
import { clearRecentFiles } from "../../domain/recentFilesStore.ts";
import { createLocalStorageStore } from "../../sync/localStorageStore.ts";
import type { LocalPalette } from "../theme/palettes.ts";
import type {
  DevicePreferences,
  ExpandedModulesMap,
  SyncedPreferences,
} from "./preferencesRepository.ts";

export const SYNCED_PREFERENCES_STORAGE_KEY = "modulo7:synced-preferences";
const THEME_STORAGE_KEY = "modulo7:theme";
const COURSES_VIEW_STORAGE_KEY = "modulo7:courses-view";
const DEFAULT_START_TAB_STORAGE_KEY = "modulo7:default-start-tab";
const AUTO_DOWNLOAD_LIMIT_MB_KEY = "modulo7:auto-download-limit-mb";
const OFFLINE_SYNC_ENABLED_KEY = "modulo7:offline-sync-enabled";
const OFFLINE_SYNC_ON_CELLULAR_KEY = "modulo7:offline-sync-on-cellular";
const ACTIVE_PALETTE_ID_KEY = "modulo7:active-palette-id";
const CUSTOM_PALETTES_KEY = "modulo7:custom-palettes";
const COURSE_COLORS_KEY = "modulo7:course-colors";
const SERVER_SYNC_ENABLED_KEY = "modulo7:server-sync-enabled";
export const PUSH_PREFERENCES_KEY = "modulo7:push-preferences";

export const DEFAULT_AUTO_DOWNLOAD_LIMIT_MB = 10;

export const DEFAULT_PUSH_PREFERENCES: PushPreferences = {
  gradeNotificationsEnabled: false,
  assignmentNotificationsEnabled: false,
  fileNotificationsEnabled: false,
  remindersEnabled: false,
  reminderWindowsHours: [168, 72, 24],
  calendarFeedEnabled: false,
  messageNotificationsEnabled: false,
};

const EMPTY_EXPANDED_MODULES: Readonly<Record<number, true>> = {};
const EMPTY_EXPANDED_MODULES_MAP: ExpandedModulesMap = {};
const EMPTY_SYNCED_PREFERENCES: SyncedPreferences = {
  expandedModules: EMPTY_EXPANDED_MODULES_MAP,
  recentFiles: [],
};
const EMPTY_PALETTES: readonly LocalPalette[] = [];
const EMPTY_COURSE_COLORS: Readonly<Record<string, string>> = {};

type StoreListener = () => void;

let deviceListeners: StoreListener[] = [];

function notifyDeviceListeners(): void {
  for (const listener of deviceListeners) {
    listener();
  }
}

export function subscribeDevicePreferences(listener: StoreListener): () => void {
  deviceListeners = [...deviceListeners, listener];
  const onStorage = () => {
    listener();
  };
  window.addEventListener("storage", onStorage);
  const unsubscribeInstallState = subscribeInstalledWebApp(listener);
  return () => {
    deviceListeners = deviceListeners.filter((item) => item !== listener);
    window.removeEventListener("storage", onStorage);
    unsubscribeInstallState();
  };
}

export function toExpandedModulesPayload(map: ExpandedModulesMap): Record<string, number[]> {
  const payload: Record<string, number[]> = {};
  for (const [courseKey, modules] of Object.entries(map)) {
    const ids = Object.keys(modules)
      .map(Number)
      .filter((id) => Number.isFinite(id))
      .sort((a, b) => a - b);
    if (ids.length > 0) {
      payload[courseKey] = ids;
    }
  }
  return payload;
}

export function fromExpandedModulesPayload(payload: unknown): ExpandedModulesMap {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return EMPTY_EXPANDED_MODULES_MAP;
  }
  const result: Record<string, Readonly<Record<number, true>>> = {};
  for (const [courseKey, moduleIds] of Object.entries(payload)) {
    const courseId = Number(courseKey);
    if (courseKey.trim() === "" || !Number.isFinite(courseId) || !Array.isArray(moduleIds)) {
      continue;
    }
    const expandedForCourse: Record<number, true> = {};
    for (const id of moduleIds) {
      if (typeof id === "number" && Number.isFinite(id)) {
        expandedForCourse[id] = true;
      }
    }
    if (Object.keys(expandedForCourse).length > 0) {
      result[String(courseId)] = expandedForCourse;
    }
  }
  return Object.keys(result).length > 0 ? result : EMPTY_EXPANDED_MODULES_MAP;
}

function normalizeExpandedModulesMap(
  map: Record<string, Readonly<Record<number, true>>>,
): ExpandedModulesMap {
  const normalized: Record<string, Readonly<Record<number, true>>> = {};
  for (const [courseKey, expanded] of Object.entries(map)) {
    const ids = Object.keys(expanded)
      .map(Number)
      .filter(Number.isFinite)
      .sort((a, b) => a - b);

    if (ids.length > 0) {
      const cleanRecord: Record<number, true> = {};
      for (const id of ids) {
        cleanRecord[id] = true;
      }
      normalized[courseKey] = cleanRecord;
    }
  }
  return Object.keys(normalized).length > 0 ? normalized : EMPTY_EXPANDED_MODULES_MAP;
}

function parseSyncedPreferences(raw: string | null): SyncedPreferences {
  if (!raw) {
    return EMPTY_SYNCED_PREFERENCES;
  }
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return EMPTY_SYNCED_PREFERENCES;
  }
  const expandedModules = fromExpandedModulesPayload(
    (parsed as { expandedModules?: unknown }).expandedModules,
  );
  if (expandedModules === EMPTY_EXPANDED_MODULES_MAP) {
    return EMPTY_SYNCED_PREFERENCES;
  }
  return { expandedModules, recentFiles: [] };
}

function serializeSyncedPreferences(prefs: SyncedPreferences): string | null {
  const expandedModules = toExpandedModulesPayload(prefs.expandedModules);
  if (Object.keys(expandedModules).length === 0) {
    return null;
  }
  return JSON.stringify({ expandedModules });
}

const syncedPreferencesStore = createLocalStorageStore<SyncedPreferences>({
  key: SYNCED_PREFERENCES_STORAGE_KEY,
  fallback: EMPTY_SYNCED_PREFERENCES,
  parse: parseSyncedPreferences,
  serialize: serializeSyncedPreferences,
});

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

const courseColorsStore = createLocalStorageStore<Readonly<Record<string, string>>>({
  key: COURSE_COLORS_KEY,
  fallback: EMPTY_COURSE_COLORS,
  parse: (raw) => {
    if (!raw) {
      return EMPTY_COURSE_COLORS;
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return EMPTY_COURSE_COLORS;
    }
    const next: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === "string" && value.trim()) {
        next[key] = value.trim();
      }
    }
    return next;
  },
  serialize: (colors) => JSON.stringify(colors),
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
      assignmentNotificationsEnabled: Boolean(parsed.assignmentNotificationsEnabled),
      fileNotificationsEnabled: Boolean(parsed.fileNotificationsEnabled),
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

export function getStoredSyncedPreferences(): SyncedPreferences {
  return syncedPreferencesStore.getSnapshot();
}

export function setStoredSyncedPreferences(preferences: SyncedPreferences): void {
  const normalized = normalizeExpandedModulesMap(preferences.expandedModules);
  if (normalized === EMPTY_EXPANDED_MODULES_MAP) {
    syncedPreferencesStore.clear();
  } else {
    syncedPreferencesStore.set({ expandedModules: normalized, recentFiles: [] });
  }
}

export function clearStoredSyncedPreferences(): void {
  syncedPreferencesStore.clear();
}

export function getExpandedModulesMap(): ExpandedModulesMap {
  return syncedPreferencesStore.getSnapshot().expandedModules;
}

export function setExpandedModulesMap(nextMap: ExpandedModulesMap): void {
  setStoredSyncedPreferences({ expandedModules: nextMap, recentFiles: [] });
}

export function getExpandedModulesForCourse(courseId: number): Readonly<Record<number, true>> {
  if (!Number.isFinite(courseId)) {
    return EMPTY_EXPANDED_MODULES;
  }
  return (
    syncedPreferencesStore.getSnapshot().expandedModules[String(courseId)] ?? EMPTY_EXPANDED_MODULES
  );
}

export function useExpandedModules(courseId: number): Readonly<Record<number, true>> {
  const synced = syncedPreferencesStore.useStoreValue();
  if (!Number.isFinite(courseId)) {
    return EMPTY_EXPANDED_MODULES;
  }
  return synced.expandedModules[String(courseId)] ?? EMPTY_EXPANDED_MODULES;
}

export function toggleExpandedModuleInStore(courseId: number, moduleId: number): void {
  if (!Number.isFinite(courseId) || !Number.isFinite(moduleId)) {
    return;
  }

  const currentMap = getExpandedModulesMap();
  const courseKey = String(courseId);
  const currentCourseModules = currentMap[courseKey] ?? EMPTY_EXPANDED_MODULES;
  const nextCourseModules: Record<number, true> = { ...currentCourseModules };

  if (nextCourseModules[moduleId]) {
    delete nextCourseModules[moduleId];
  } else {
    nextCourseModules[moduleId] = true;
  }

  const nextMap: Record<string, Readonly<Record<number, true>>> = { ...currentMap };
  if (Object.keys(nextCourseModules).length === 0) {
    delete nextMap[courseKey];
  } else {
    nextMap[courseKey] = nextCourseModules;
  }

  setExpandedModulesMap(nextMap);
}

export function reconcileExpandedModulesInStore(
  courseId: number,
  validModuleIds: readonly number[],
): void {
  if (!Number.isFinite(courseId)) {
    return;
  }

  const currentMap = getExpandedModulesMap();
  const courseKey = String(courseId);
  const currentCourseModules = currentMap[courseKey];
  if (!currentCourseModules) {
    return;
  }

  const validSet = new Set(validModuleIds);
  const currentIds = Object.keys(currentCourseModules).map(Number);
  if (currentIds.every((id) => validSet.has(id))) {
    return;
  }

  const pruned: Record<number, true> = {};
  for (const id of currentIds) {
    if (validSet.has(id)) {
      pruned[id] = true;
    }
  }

  const nextMap: Record<string, Readonly<Record<number, true>>> = { ...currentMap };
  if (Object.keys(pruned).length === 0) {
    delete nextMap[courseKey];
  } else {
    nextMap[courseKey] = pruned;
  }

  setExpandedModulesMap(nextMap);
}

export function clearExpandedModulesForCourseInStore(courseId: number): void {
  if (!Number.isFinite(courseId)) {
    return;
  }

  const currentMap = getExpandedModulesMap();
  const courseKey = String(courseId);
  if (!(courseKey in currentMap)) {
    return;
  }

  const nextMap: Record<string, Readonly<Record<number, true>>> = { ...currentMap };
  delete nextMap[courseKey];
  setExpandedModulesMap(nextMap);
}

export function pruneExpandedModulesForCoursesInStore(
  accessibleCourseIds: readonly number[],
): void {
  const currentMap = getExpandedModulesMap();
  const courseKeys = Object.keys(currentMap);
  if (courseKeys.length === 0) {
    return;
  }

  const accessibleSet = new Set(accessibleCourseIds);
  if (courseKeys.every((key) => accessibleSet.has(Number(key)))) {
    return;
  }

  const nextMap: Record<string, Readonly<Record<number, true>>> = {};
  for (const key of courseKeys) {
    const entry = currentMap[key];
    if (entry && accessibleSet.has(Number(key))) {
      nextMap[key] = entry;
    }
  }

  setExpandedModulesMap(nextMap);
}

// Clear synced preferences automatically on PAT logout.
let hadPat = typeof localStorage !== "undefined" && getStoredPat() !== null;

if (typeof window !== "undefined") {
  subscribePat(() => {
    const hasPat = getStoredPat() !== null;
    if (hadPat && !hasPat) {
      clearStoredSyncedPreferences();
      clearRecentFiles();
    }
    hadPat = hasPat;
  });
}

// --- Device-local preferences ---

export function getStoredTheme(): ThemePreference {
  const value = localStorage.getItem(THEME_STORAGE_KEY);
  if (value === "light" || value === "dark" || value === "system") {
    return value;
  }
  return "system";
}

export function setStoredTheme(preference: ThemePreference): void {
  localStorage.setItem(THEME_STORAGE_KEY, preference);
  notifyDeviceListeners();
}

export function getStoredCoursesView(): CoursesViewMode {
  const value = localStorage.getItem(COURSES_VIEW_STORAGE_KEY);
  if (value === "blocks" || value === "tabs" || value === "list") {
    return value;
  }
  return "tabs";
}

export function setStoredCoursesView(viewMode: CoursesViewMode): void {
  localStorage.setItem(COURSES_VIEW_STORAGE_KEY, viewMode);
  notifyDeviceListeners();
}

export function getStoredDefaultStartTab(): DefaultStartTab {
  const value = localStorage.getItem(DEFAULT_START_TAB_STORAGE_KEY);
  if (
    value === "courses" ||
    value === "schedule" ||
    value === "calendar" ||
    value === "chat"
  ) {
    return value;
  }
  return "courses";
}

export function setStoredDefaultStartTab(tab: DefaultStartTab): void {
  localStorage.setItem(DEFAULT_START_TAB_STORAGE_KEY, tab);
  notifyDeviceListeners();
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
  notifyDeviceListeners();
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
  notifyDeviceListeners();
}

export function getStoredOfflineSyncOnCellular(): boolean {
  return localStorage.getItem(OFFLINE_SYNC_ON_CELLULAR_KEY) === "true";
}

export function setStoredOfflineSyncOnCellular(enabled: boolean): void {
  localStorage.setItem(OFFLINE_SYNC_ON_CELLULAR_KEY, enabled ? "true" : "false");
  notifyDeviceListeners();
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
  notifyDeviceListeners();
}

export function getStoredCustomPalettes(): readonly LocalPalette[] {
  return customPalettesStore.getSnapshot();
}

export function setStoredCustomPalettes(palettes: readonly LocalPalette[]): void {
  customPalettesStore.set([...palettes]);
}

export function getStoredCourseColors(): Readonly<Record<string, string>> {
  return courseColorsStore.getSnapshot();
}

export function setStoredCourseColors(colors: Readonly<Record<string, string>>): void {
  courseColorsStore.set({ ...colors });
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
  notifyDeviceListeners();
}

export function getStoredDevicePreferences(): DevicePreferences {
  return {
    theme: getStoredTheme(),
    coursesView: getStoredCoursesView(),
    defaultStartTab: getStoredDefaultStartTab(),
    autoDownloadLimitMb: getStoredAutoDownloadLimitMb(),
    offlineSyncEnabled: getStoredOfflineSyncEnabled(),
    offlineSyncOnCellular: getStoredOfflineSyncOnCellular(),
    activePaletteId: getStoredActivePaletteId(),
    customPalettes: getStoredCustomPalettes(),
    courseColors: getStoredCourseColors(),
    serverSyncEnabled: getStoredServerSyncEnabled(),
  };
}

export function saveStoredDevicePreferences(patch: Partial<DevicePreferences>): DevicePreferences {
  if (patch.theme !== undefined) setStoredTheme(patch.theme);
  if (patch.coursesView !== undefined) setStoredCoursesView(patch.coursesView);
  if (patch.defaultStartTab !== undefined) setStoredDefaultStartTab(patch.defaultStartTab);
  if (patch.autoDownloadLimitMb !== undefined) {
    setStoredAutoDownloadLimitMb(patch.autoDownloadLimitMb);
  }
  if (patch.offlineSyncEnabled !== undefined) {
    setStoredOfflineSyncEnabled(patch.offlineSyncEnabled);
  }
  if (patch.offlineSyncOnCellular !== undefined) {
    setStoredOfflineSyncOnCellular(patch.offlineSyncOnCellular);
  }
  if (patch.activePaletteId !== undefined) setStoredActivePaletteId(patch.activePaletteId);
  if (patch.customPalettes !== undefined) setStoredCustomPalettes(patch.customPalettes);
  if (patch.courseColors !== undefined) setStoredCourseColors(patch.courseColors);
  if (patch.serverSyncEnabled !== undefined) setStoredServerSyncEnabled(patch.serverSyncEnabled);
  return getStoredDevicePreferences();
}

export function useThemePreference(): ThemePreference {
  return useSyncExternalStore(subscribeDevicePreferences, getStoredTheme, () => "system");
}

export function useCoursesViewPreference(): CoursesViewMode {
  return useSyncExternalStore(subscribeDevicePreferences, getStoredCoursesView, () => "tabs");
}

export function useDefaultStartTabPreference(): DefaultStartTab {
  return useSyncExternalStore(
    subscribeDevicePreferences,
    getStoredDefaultStartTab,
    () => "courses",
  );
}

export function useAutoDownloadLimitMb(): number {
  return useSyncExternalStore(
    subscribeDevicePreferences,
    getStoredAutoDownloadLimitMb,
    () => DEFAULT_AUTO_DOWNLOAD_LIMIT_MB,
  );
}

export function useOfflineSyncEnabled(): boolean {
  return useSyncExternalStore(subscribeDevicePreferences, getStoredOfflineSyncEnabled, () => false);
}

export function useOfflineSyncOnCellular(): boolean {
  return useSyncExternalStore(
    subscribeDevicePreferences,
    getStoredOfflineSyncOnCellular,
    () => false,
  );
}

export function useActivePaletteId(): string | null {
  return useSyncExternalStore(subscribeDevicePreferences, getStoredActivePaletteId, () => null);
}

export function useCustomPalettes(): readonly LocalPalette[] {
  return customPalettesStore.useStoreValue();
}

export function useCourseColorsPreference(): Readonly<Record<string, string>> {
  return courseColorsStore.useStoreValue();
}

export function useServerSyncEnabled(): boolean {
  return useSyncExternalStore(subscribeDevicePreferences, getStoredServerSyncEnabled, () => false);
}

// --- Push preferences ---

export function getStoredPushPreferences(): PushPreferences {
  return pushPreferencesStore.getSnapshot();
}

export function setStoredPushPreferences(preferences: PushPreferences): void {
  pushPreferencesStore.set(preferences);
}

export function usePushPreferences(): PushPreferences {
  return pushPreferencesStore.useStoreValue();
}
