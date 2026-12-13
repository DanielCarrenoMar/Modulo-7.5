import { getStoredPat, subscribePat } from "../auth/canvasSession.ts";
import { createLocalStorageStore } from "../storage/localStorageStore.ts";

export const EXPANDED_MODULES_STORAGE_KEY = "modulo7:expanded-modules-by-course";

export type ExpandedModulesMap = Readonly<Record<string, Readonly<Record<number, true>>>>;

const EMPTY_EXPANDED_MODULES: Readonly<Record<number, true>> = {};
const EMPTY_MAP: ExpandedModulesMap = {};

function parseExpandedModulesMap(raw: string | null): ExpandedModulesMap {
  if (!raw) {
    return EMPTY_MAP;
  }

  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return EMPTY_MAP;
  }

  const result: Record<string, Readonly<Record<number, true>>> = {};
  for (const [courseKey, moduleIds] of Object.entries(parsed)) {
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

  return Object.keys(result).length > 0 ? result : EMPTY_MAP;
}

function serializeExpandedModulesMap(map: ExpandedModulesMap): string | null {
  const serializable: Record<string, number[]> = {};

  for (const [courseKey, expanded] of Object.entries(map)) {
    const ids = Object.keys(expanded)
      .map(Number)
      .filter(Number.isFinite)
      .sort((a, b) => a - b);

    if (ids.length > 0) {
      serializable[courseKey] = ids;
    }
  }

  return Object.keys(serializable).length > 0 ? JSON.stringify(serializable) : null;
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

  return Object.keys(normalized).length > 0 ? normalized : EMPTY_MAP;
}

const expandedModulesStore = createLocalStorageStore<ExpandedModulesMap>({
  key: EXPANDED_MODULES_STORAGE_KEY,
  fallback: EMPTY_MAP,
  parse: parseExpandedModulesMap,
  serialize: serializeExpandedModulesMap,
});

function writeExpandedModulesMap(nextMap: Record<string, Readonly<Record<number, true>>>): void {
  const normalized = normalizeExpandedModulesMap(nextMap);
  if (normalized === EMPTY_MAP) {
    expandedModulesStore.clear();
  } else {
    expandedModulesStore.set(normalized);
  }
}

export function toExpandedModulesPayload(
  map: ExpandedModulesMap,
): Record<string, number[]> {
  const payload: Record<string, number[]> = {};
  for (const [courseKey, modules] of Object.entries(map)) {
    const ids = Object.keys(modules)
      .map(Number)
      .filter((id) => Number.isFinite(id));
    if (ids.length > 0) {
      payload[courseKey] = ids;
    }
  }
  return payload;
}

export function fromExpandedModulesPayload(payload: unknown): ExpandedModulesMap {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return EMPTY_MAP;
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
  return Object.keys(result).length > 0 ? result : EMPTY_MAP;
}

export function getExpandedModulesMap(): ExpandedModulesMap {
  return expandedModulesStore.getSnapshot();
}

export function setExpandedModulesMap(nextMap: ExpandedModulesMap): void {
  writeExpandedModulesMap(nextMap);
}

export function getExpandedModulesForCourse(courseId: number): Readonly<Record<number, true>> {
  if (!Number.isFinite(courseId)) {
    return EMPTY_EXPANDED_MODULES;
  }
  return expandedModulesStore.getSnapshot()[String(courseId)] ?? EMPTY_EXPANDED_MODULES;
}

export function useExpandedModules(courseId: number): Readonly<Record<number, true>> {
  const map = expandedModulesStore.useStoreValue();
  if (!Number.isFinite(courseId)) {
    return EMPTY_EXPANDED_MODULES;
  }
  return map[String(courseId)] ?? EMPTY_EXPANDED_MODULES;
}

export function toggleExpandedModule(courseId: number, moduleId: number): void {
  if (!Number.isFinite(courseId) || !Number.isFinite(moduleId)) {
    return;
  }

  const currentMap = expandedModulesStore.getSnapshot();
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

  writeExpandedModulesMap(nextMap);
}

export function reconcileExpandedModules(
  courseId: number,
  validModuleIds: readonly number[],
): void {
  if (!Number.isFinite(courseId)) {
    return;
  }

  const currentMap = expandedModulesStore.getSnapshot();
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

  writeExpandedModulesMap(nextMap);
}

export function clearExpandedModulesForCourse(courseId: number): void {
  if (!Number.isFinite(courseId)) {
    return;
  }

  const currentMap = expandedModulesStore.getSnapshot();
  const courseKey = String(courseId);
  if (!(courseKey in currentMap)) {
    return;
  }

  const nextMap: Record<string, Readonly<Record<number, true>>> = { ...currentMap };
  delete nextMap[courseKey];
  writeExpandedModulesMap(nextMap);
}

export function pruneExpandedModulesForCourses(accessibleCourseIds: readonly number[]): void {
  const currentMap = expandedModulesStore.getSnapshot();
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

  writeExpandedModulesMap(nextMap);
}

export function clearAllExpandedModules(): void {
  expandedModulesStore.clear();
}

let hadPat = typeof localStorage !== "undefined" && getStoredPat() !== null;

if (typeof window !== "undefined") {
  subscribePat(() => {
    const hasPat = getStoredPat() !== null;
    if (hadPat && !hasPat) {
      clearAllExpandedModules();
    }
    hadPat = hasPat;
  });
}
