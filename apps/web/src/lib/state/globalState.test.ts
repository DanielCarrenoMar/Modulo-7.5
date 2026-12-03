import { beforeEach, describe, expect, it } from "vitest";
import {
  EXPANDED_MODULES_STORAGE_KEY,
  clearAllExpandedModules,
  clearExpandedModulesForCourse,
  getExpandedModulesForCourse,
  pruneExpandedModulesForCourses,
  reconcileExpandedModules,
  toggleExpandedModule,
} from "./globalState.ts";

describe("globalState expanded modules store", () => {
  beforeEach(() => {
    clearAllExpandedModules();
  });

  it("toggles expanded modules per course, persists to localStorage, and removes key when empty", () => {
    expect(getExpandedModulesForCourse(101)).toEqual({});
    expect(localStorage.getItem(EXPANDED_MODULES_STORAGE_KEY)).toBeNull();

    toggleExpandedModule(101, 10);
    toggleExpandedModule(101, 20);
    toggleExpandedModule(202, 30);

    expect(getExpandedModulesForCourse(101)).toEqual({ 10: true, 20: true });
    expect(getExpandedModulesForCourse(202)).toEqual({ 30: true });
    expect(JSON.parse(localStorage.getItem(EXPANDED_MODULES_STORAGE_KEY) ?? "{}")).toEqual({
      "101": [10, 20],
      "202": [30],
    });

    toggleExpandedModule(101, 10);
    expect(getExpandedModulesForCourse(101)).toEqual({ 20: true });

    toggleExpandedModule(101, 20);
    toggleExpandedModule(202, 30);
    expect(getExpandedModulesForCourse(101)).toEqual({});
    expect(localStorage.getItem(EXPANDED_MODULES_STORAGE_KEY)).toBeNull();
  });

  it("reconciles when modules are added or removed from a course", () => {
    toggleExpandedModule(101, 10);
    toggleExpandedModule(101, 20);

    // Module 30 added, module 20 removed: 10 stays open, 20 is pruned, 30 defaults to closed
    reconcileExpandedModules(101, [10, 30]);

    expect(getExpandedModulesForCourse(101)).toEqual({ 10: true });
    expect(JSON.parse(localStorage.getItem(EXPANDED_MODULES_STORAGE_KEY) ?? "{}")).toEqual({
      "101": [10],
    });

    // All remaining open modules removed
    reconcileExpandedModules(101, [30, 40]);
    expect(getExpandedModulesForCourse(101)).toEqual({});
    expect(localStorage.getItem(EXPANDED_MODULES_STORAGE_KEY)).toBeNull();
  });

  it("clears a specific course, prunes inaccessible courses, and clears all on logout", () => {
    toggleExpandedModule(101, 1);
    toggleExpandedModule(102, 2);
    toggleExpandedModule(103, 3);

    clearExpandedModulesForCourse(102);
    expect(getExpandedModulesForCourse(102)).toEqual({});
    expect(getExpandedModulesForCourse(101)).toEqual({ 1: true });

    pruneExpandedModulesForCourses([101]);
    expect(getExpandedModulesForCourse(101)).toEqual({ 1: true });
    expect(getExpandedModulesForCourse(103)).toEqual({});

    clearAllExpandedModules();
    expect(getExpandedModulesForCourse(101)).toEqual({});
    expect(localStorage.getItem(EXPANDED_MODULES_STORAGE_KEY)).toBeNull();
  });

  it("recovers gracefully from corrupted or invalid localStorage data", () => {
    localStorage.setItem(EXPANDED_MODULES_STORAGE_KEY, "{not-valid-json");
    expect(getExpandedModulesForCourse(101)).toEqual({});

    localStorage.setItem(
      EXPANDED_MODULES_STORAGE_KEY,
      JSON.stringify({ "101": ["bad", null, 55], badCourse: [1] }),
    );
    expect(getExpandedModulesForCourse(101)).toEqual({ 55: true });
  });
});
