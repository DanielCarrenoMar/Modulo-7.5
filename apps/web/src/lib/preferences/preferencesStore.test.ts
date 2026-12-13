import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setStoredPat } from "../auth/canvasSession.ts";
import {
  clearExpandedModulesForCourseInStore,
  clearStoredSyncedPreferences,
  getExpandedModulesForCourse,
  getExpandedModulesMap,
  getStoredDevicePreferences,
  pruneExpandedModulesForCoursesInStore,
  reconcileExpandedModulesInStore,
  saveStoredDevicePreferences,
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
});
