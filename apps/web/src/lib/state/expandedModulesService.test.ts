import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mswServer } from "../../test/msw.ts";
import { setStoredPat } from "../auth/canvasSession.ts";
import {
  getStoredServerSyncEnabled,
  setStoredServerSyncEnabled,
} from "../storage/preferences.ts";
import {
  clearCourseExpandedModules,
  pruneCoursesExpandedModules,
  reconcileCourseExpandedModules,
  syncExpandedModulesWithWorker,
  toggleCourseExpandedModule,
} from "./expandedModulesService.ts";
import { getExpandedModulesMap, setExpandedModulesMap } from "./globalState.ts";

describe("expandedModulesService", () => {
  let remoteModules: Record<string, number[]> = {};
  let remoteSynced = true;
  let putCalls = 0;

  beforeEach(() => {
    localStorage.clear();
    setStoredPat("test-token");
    remoteModules = {};
    remoteSynced = true;
    putCalls = 0;
    Object.defineProperty(window.navigator, "onLine", {
      configurable: true,
      value: true,
    });

    mswServer.use(
      http.get("*/courses/expanded-modules", () =>
        HttpResponse.json({
          ok: true,
          synced: remoteSynced,
          expandedModules: remoteModules,
        }),
      ),
      http.put("*/courses/expanded-modules", async ({ request }) => {
        putCalls += 1;
        const body = (await request.json()) as { expandedModules?: Record<string, number[]> };
        remoteModules = body.expandedModules ?? {};
        return HttpResponse.json({
          ok: true,
          synced: true,
          expandedModules: remoteModules,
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
    expect(remoteModules).toEqual({ "101": [10, 20], "202": [30] });

    await reconcileCourseExpandedModules(101, [10], "test-token");
    expect(remoteModules).toEqual({ "101": [10], "202": [30] });

    await pruneCoursesExpandedModules([101], "test-token");
    expect(remoteModules).toEqual({ "101": [10] });

    await clearCourseExpandedModules(101, "test-token");
    expect(remoteModules).toEqual({});
    expect(getExpandedModulesMap()).toEqual({});
  });

  it("queues offline changes and flushes them on syncExpandedModulesWithWorker", async () => {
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

    const synced = await syncExpandedModulesWithWorker("test-token");
    expect(putCalls).toBe(1);
    expect(remoteModules).toEqual({ "101": [55] });
    expect(synced).toEqual({ "101": { 55: true } });
  });

  it("hydrates local storage from remote when synced and keeps local when not synced", async () => {
    setExpandedModulesMap({ "101": { 1: true } });
    remoteSynced = false;
    remoteModules = { "999": [9] };

    const notSyncedResult = await syncExpandedModulesWithWorker("test-token");
    expect(notSyncedResult).toEqual({ "101": { 1: true } });
    expect(getStoredServerSyncEnabled()).toBe(false);

    remoteSynced = true;
    const syncedResult = await syncExpandedModulesWithWorker("test-token");
    expect(syncedResult).toEqual({ "999": { 9: true } });
    expect(getExpandedModulesMap()).toEqual({ "999": { 9: true } });
    expect(getStoredServerSyncEnabled()).toBe(true);
  });

  it("falls back to local storage if remote fetch fails", async () => {
    setExpandedModulesMap({ "101": { 7: true } });
    mswServer.use(
      http.get("*/courses/expanded-modules", () =>
        HttpResponse.json({ error: "Server error" }, { status: 500 }),
      ),
    );
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await syncExpandedModulesWithWorker("test-token");
    expect(result).toEqual({ "101": { 7: true } });
    consoleSpy.mockRestore();
  });
});
