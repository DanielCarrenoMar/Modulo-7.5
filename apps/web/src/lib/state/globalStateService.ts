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
} from "./globalState.ts";
import type { GlobalState } from "./repository/globalStateRepository.ts";
import { localGlobalStateRepository } from "./repository/localGlobalStateRepository.ts";
import { remoteGlobalStateRepository } from "./repository/remoteGlobalStateRepository.ts";

const PENDING_GLOBAL_STATE_SYNC_KEY = "modulo7:global-state-pending-sync";
const inFlightSyncByToken = new Map<string, Promise<GlobalState>>();

function hasPendingSync(): boolean {
  if (typeof localStorage === "undefined") {
    return false;
  }
  return localStorage.getItem(PENDING_GLOBAL_STATE_SYNC_KEY) === "1";
}

function setPendingSync(pending: boolean): void {
  if (typeof localStorage === "undefined") {
    return;
  }
  if (pending) {
    localStorage.setItem(PENDING_GLOBAL_STATE_SYNC_KEY, "1");
  } else {
    localStorage.removeItem(PENDING_GLOBAL_STATE_SYNC_KEY);
  }
}

async function pushGlobalStateIfEnabled(token?: string): Promise<void> {
  const activeToken = (token ?? getStoredPat() ?? "").trim();
  if (!activeToken || !getStoredServerSyncEnabled()) {
    return;
  }
  if (!getNavigatorOnline()) {
    setPendingSync(true);
    return;
  }
  try {
    const local = await localGlobalStateRepository.getState();
    await remoteGlobalStateRepository.saveState(local.state);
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
  await pushGlobalStateIfEnabled(token);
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
    await pushGlobalStateIfEnabled(token);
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
    await pushGlobalStateIfEnabled(token);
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
    await pushGlobalStateIfEnabled(token);
  }
}

async function runSyncGlobalStateWithWorker(token: string): Promise<GlobalState> {
  const local = await localGlobalStateRepository.getState();
  if (!token || !getNavigatorOnline()) {
    return local.state;
  }

  try {
    if (hasPendingSync() && getStoredServerSyncEnabled()) {
      const pushed = await remoteGlobalStateRepository.saveState(local.state);
      setPendingSync(false);
      await localGlobalStateRepository.saveState(pushed.state);
      return pushed.state;
    }

    const remote = await remoteGlobalStateRepository.getState();
    if (!remote.synced) {
      return local.state;
    }

    setStoredServerSyncEnabled(true);
    setPendingSync(false);
    await localGlobalStateRepository.saveState(remote.state);
    return remote.state;
  } catch {
    return local.state;
  }
}

export function syncGlobalStateWithWorker(token: string): Promise<GlobalState> {
  const normalizedToken = token.trim();
  const existing = inFlightSyncByToken.get(normalizedToken);
  if (existing) {
    return existing;
  }

  const syncPromise = runSyncGlobalStateWithWorker(normalizedToken).finally(() => {
    inFlightSyncByToken.delete(normalizedToken);
  });
  inFlightSyncByToken.set(normalizedToken, syncPromise);
  return syncPromise;
}
