import { getStoredPat } from "../auth/canvasSession.ts";
import { getNavigatorOnline } from "../pwa/connectivity.ts";
import {
  getStoredServerSyncEnabled,
  setStoredServerSyncEnabled,
} from "../storage/preferences.ts";
import {
  clearExpandedModulesForCourse,
  getExpandedModulesMap,
  pruneExpandedModulesForCourses,
  reconcileExpandedModules,
  toggleExpandedModule,
  type ExpandedModulesMap,
} from "./globalState.ts";
import { localExpandedModulesRepository } from "./repository/localExpandedModulesRepository.ts";
import { remoteExpandedModulesRepository } from "./repository/remoteExpandedModulesRepository.ts";

const PENDING_EXPANDED_MODULES_SYNC_KEY = "modulo7:expanded-modules-pending-sync";
const inFlightSyncByToken = new Map<string, Promise<ExpandedModulesMap>>();

function hasPendingSync(): boolean {
  if (typeof localStorage === "undefined") {
    return false;
  }
  return localStorage.getItem(PENDING_EXPANDED_MODULES_SYNC_KEY) === "1";
}

function setPendingSync(pending: boolean): void {
  if (typeof localStorage === "undefined") {
    return;
  }
  if (pending) {
    localStorage.setItem(PENDING_EXPANDED_MODULES_SYNC_KEY, "1");
  } else {
    localStorage.removeItem(PENDING_EXPANDED_MODULES_SYNC_KEY);
  }
}

async function pushExpandedModulesIfEnabled(token?: string): Promise<void> {
  const activeToken = (token ?? getStoredPat() ?? "").trim();
  if (!activeToken || !getStoredServerSyncEnabled()) {
    return;
  }
  if (!getNavigatorOnline()) {
    setPendingSync(true);
    return;
  }
  try {
    await remoteExpandedModulesRepository.saveExpandedModules(getExpandedModulesMap());
    setPendingSync(false);
  } catch {
    setPendingSync(true);
  }
}

export async function toggleCourseExpandedModule(
  courseId: number,
  moduleId: number,
  token?: string,
): Promise<void> {
  toggleExpandedModule(courseId, moduleId);
  await pushExpandedModulesIfEnabled(token);
}

export async function reconcileCourseExpandedModules(
  courseId: number,
  validModuleIds: readonly number[],
  token?: string,
): Promise<void> {
  const before = getExpandedModulesMap();
  reconcileExpandedModules(courseId, validModuleIds);
  const after = getExpandedModulesMap();
  if (before !== after) {
    await pushExpandedModulesIfEnabled(token);
  }
}

export async function clearCourseExpandedModules(
  courseId: number,
  token?: string,
): Promise<void> {
  const before = getExpandedModulesMap();
  clearExpandedModulesForCourse(courseId);
  const after = getExpandedModulesMap();
  if (before !== after) {
    await pushExpandedModulesIfEnabled(token);
  }
}

export async function pruneCoursesExpandedModules(
  accessibleCourseIds: readonly number[],
  token?: string,
): Promise<void> {
  const before = getExpandedModulesMap();
  pruneExpandedModulesForCourses(accessibleCourseIds);
  const after = getExpandedModulesMap();
  if (before !== after) {
    await pushExpandedModulesIfEnabled(token);
  }
}

async function runSyncExpandedModulesWithWorker(token: string): Promise<ExpandedModulesMap> {
  const local = await localExpandedModulesRepository.getExpandedModules();
  if (!token || !getNavigatorOnline()) {
    return local.expandedModules;
  }

  try {
    if (hasPendingSync() && getStoredServerSyncEnabled()) {
      const pushed = await remoteExpandedModulesRepository.saveExpandedModules(
        local.expandedModules,
      );
      setPendingSync(false);
      await localExpandedModulesRepository.saveExpandedModules(pushed.expandedModules);
      return pushed.expandedModules;
    }

    const remote = await remoteExpandedModulesRepository.getExpandedModules();
    if (!remote.synced) {
      return local.expandedModules;
    }

    setStoredServerSyncEnabled(true);
    setPendingSync(false);
    await localExpandedModulesRepository.saveExpandedModules(remote.expandedModules);
    return remote.expandedModules;
  } catch {
    return local.expandedModules;
  }
}

export function syncExpandedModulesWithWorker(token: string): Promise<ExpandedModulesMap> {
  const normalizedToken = token.trim();
  const existing = inFlightSyncByToken.get(normalizedToken);
  if (existing) {
    return existing;
  }

  const syncPromise = runSyncExpandedModulesWithWorker(normalizedToken).finally(() => {
    inFlightSyncByToken.delete(normalizedToken);
  });
  inFlightSyncByToken.set(normalizedToken, syncPromise);
  return syncPromise;
}
