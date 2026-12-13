import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mswServer } from "../../test/msw.ts";
import { setStoredPat } from "../auth/canvasSession.ts";
import {
  getStoredServerSyncEnabled,
  setStoredServerSyncEnabled,
} from "../storage/preferences.ts";
import { getExpandedModulesMap, setExpandedModulesMap } from "./globalState.ts";
import {
  clearCourseExpandedModules,
  pruneCoursesExpandedModules,
  reconcileCourseExpandedModules,
  syncGlobalStateWithWorker,
  toggleCourseExpandedModule,
} from "./globalStateService.ts";

describe("globalStateService", () => {
  let remoteState: { expandedModules?: Record<string, number[]> } = { expandedModules: {} };
  let remoteSynced = true;
  let putCalls = 0;

  beforeEach(() => {
    localStorage.clear();
    setStoredPat("test-token");
    remoteState = { expandedModules: {} };
    remoteSynced = true;
    putCalls = 0;
    Object.defineProperty(window.navigator, "onLine", {
      configurable: true,
      value: true,
    });

    mswServer.use(
      http.get("*/global-state", () =>
        HttpResponse.json({
          ok: true,
          synced: remoteSynced,
          state: remoteState,
        }),
      ),
      http.put("*/global-state", async ({ request }) => {
        putCalls += 1;
        const body = (await request.json()) as {
          state?: { expandedModules?: Record<string, number[]> };
        };
        remoteState = body.state ?? { expandedModules: {} };
        return HttpResponse.json({
          ok: true,
          synced: true,
          state: remoteState,
        });
      }),
    );
  });

  it("does not push to remote when server sync is disabled", async () => {
    setStoredServerSyncEnabled(false);

    await toggleCourseExpandedModule(101, 10, "test-token");

    expect(getExpandedModulesMap()).toEqual({ "101": { 10: true } });
    expect(putCalls).toBe(0);
  });

  it("pushes toggle, reconcile, prune, and clear to remote when server sync is enabled", async () => {
    setStoredServerSyncEnabled(true);

    await toggleCourseExpandedModule(101, 10, "test-token");
    await toggleCourseExpandedModule(101, 20, "test-token");
    await toggleCourseExpandedModule(202, 30, "test-token");
    expect(remoteState).toEqual({ expandedModules: { "101": [10, 20], "202": [30] } });

    await reconcileCourseExpandedModules(101, [10], "test-token");
    expect(remoteState).toEqual({ expandedModules: { "101": [10], "202": [30] } });

    await pruneCoursesExpandedModules([101], "test-token");
    expect(remoteState).toEqual({ expandedModules: { "101": [10] } });

    await clearCourseExpandedModules(101, "test-token");
    expect(remoteState).toEqual({ expandedModules: {} });
    expect(getExpandedModulesMap()).toEqual({});
  });

  it("queues offline changes and flushes them on syncGlobalStateWithWorker", async () => {
    setStoredServerSyncEnabled(true);
    Object.defineProperty(window.navigator, "onLine", {
      configurable: true,
      value: false,
    });

    await toggleCourseExpandedModule(101, 55, "test-token");
    expect(getExpandedModulesMap()).toEqual({ "101": { 55: true } });
    expect(putCalls).toBe(0);

    Object.defineProperty(window.navigator, "onLine", {
      configurable: true,
      value: true,
    });

    const synced = await syncGlobalStateWithWorker("test-token");
    expect(putCalls).toBe(1);
    expect(remoteState).toEqual({ expandedModules: { "101": [55] } });
    expect(synced).toEqual({ expandedModules: { "101": { 55: true } } });
  });

  it("hydrates local storage from remote when synced and keeps local when not synced", async () => {
    setExpandedModulesMap({ "101": { 1: true } });
    remoteSynced = false;
    remoteState = { expandedModules: { "999": [9] } };

    const notSyncedResult = await syncGlobalStateWithWorker("test-token");
    expect(notSyncedResult).toEqual({ expandedModules: { "101": { 1: true } } });
    expect(getStoredServerSyncEnabled()).toBe(false);

    remoteSynced = true;
    const syncedResult = await syncGlobalStateWithWorker("test-token");
    expect(syncedResult).toEqual({ expandedModules: { "999": { 9: true } } });
    expect(getExpandedModulesMap()).toEqual({ "999": { 9: true } });
    expect(getStoredServerSyncEnabled()).toBe(true);
  });

  it("falls back to local storage if remote fetch fails", async () => {
    setExpandedModulesMap({ "101": { 7: true } });
    mswServer.use(
      http.get("*/global-state", () =>
        HttpResponse.json({ error: "Server error" }, { status: 500 }),
      ),
    );
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await syncGlobalStateWithWorker("test-token");
    expect(result).toEqual({ expandedModules: { "101": { 7: true } } });
    consoleSpy.mockRestore();
  });
});
