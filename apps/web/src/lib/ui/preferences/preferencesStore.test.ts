import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setStoredPat } from "../../auth/canvasSession.ts";
import {
  clearExpandedModulesForCourseInStore,
  clearStoredSyncedPreferences,
  DEFAULT_PUSH_PREFERENCES,
  getExpandedModulesForCourse,
  getExpandedModulesMap,
  getStoredDevicePreferences,
  getStoredPushPreferences,
  pruneExpandedModulesForCoursesInStore,
  PUSH_PREFERENCES_KEY,
  reconcileExpandedModulesInStore,
  saveStoredDevicePreferences,
  setStoredPushPreferences,
  setStoredSyncedPreferences,
  SYNCED_PREFERENCES_STORAGE_KEY,
  toggleExpandedModuleInStore,
} from "./preferencesStore.ts";

describe("preferencesStore", () => {
  beforeEach(() => {
    localStorage.clear();
    clearStoredSyncedPreferences();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it("toggles, reconciles, clears, and prunes expanded modules", () => {
    toggleExpandedModuleInStore(101, 10);
    toggleExpandedModuleInStore(101, 20);
    toggleExpandedModuleInStore(202, 30);

    expect(getExpandedModulesForCourse(101)).toEqual({ 10: true, 20: true });
    expect(getExpandedModulesMap()).toEqual({
      "101": { 10: true, 20: true },
      "202": { 30: true },
    });

    reconcileExpandedModulesInStore(101, [20, 99]);
    expect(getExpandedModulesForCourse(101)).toEqual({ 20: true });

    pruneExpandedModulesForCoursesInStore([101]);
    expect(getExpandedModulesMap()).toEqual({ "101": { 20: true } });

    clearExpandedModulesForCourseInStore(101);
    expect(getExpandedModulesMap()).toEqual({});
    expect(localStorage.getItem(SYNCED_PREFERENCES_STORAGE_KEY)).toBeNull();
  });

  it("ignores invalid JSON or non-numeric entries in synced storage", () => {
    localStorage.setItem(SYNCED_PREFERENCES_STORAGE_KEY, "{bad-json");
    expect(getExpandedModulesMap()).toEqual({});

    setStoredSyncedPreferences({
      expandedModules: {
        "101": { 5: true, 2: true },
      },
      recentFiles: [],
    });
    expect(localStorage.getItem(SYNCED_PREFERENCES_STORAGE_KEY)).toBe(
      JSON.stringify({ expandedModules: { "101": [2, 5] } }),
    );
  });

  it("clears synced preferences on PAT logout while preserving device preferences", () => {
    setStoredPat("pat-initial");
    saveStoredDevicePreferences({ theme: "dark", offlineSyncEnabled: true });
    toggleExpandedModuleInStore(101, 42);

    expect(getExpandedModulesForCourse(101)).toEqual({ 42: true });

    setStoredPat(null);

    expect(getExpandedModulesMap()).toEqual({});
    expect(getStoredDevicePreferences()).toMatchObject({
      theme: "dark",
      offlineSyncEnabled: true,
    });
  });

  it("reads default push preferences, normalizes partial storage, and persists updates", () => {
    expect(getStoredPushPreferences()).toEqual(DEFAULT_PUSH_PREFERENCES);

    localStorage.setItem(
      PUSH_PREFERENCES_KEY,
      JSON.stringify({
        gradeNotificationsEnabled: true,
        reminderWindowsHours: [48, "invalid", 24],
      }),
    );

    expect(getStoredPushPreferences()).toEqual({
      gradeNotificationsEnabled: true,
      assignmentNotificationsEnabled: false,
      fileNotificationsEnabled: false,
      remindersEnabled: false,
      reminderWindowsHours: [48, 24],
      calendarFeedEnabled: false,
      messageNotificationsEnabled: false,
    });

    const next = {
      ...DEFAULT_PUSH_PREFERENCES,
      fileNotificationsEnabled: true,
      remindersEnabled: true,
      calendarFeedEnabled: true,
    };
    setStoredPushPreferences(next);
    expect(getStoredPushPreferences()).toEqual(next);
  });
});
