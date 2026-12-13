import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { mswServer } from "../../test/msw.ts";
import { setStoredPat } from "../auth/canvasSession.ts";
import {
  clearCourseExpandedModules,
  getSyncedPreferencesPayload,
  pruneCoursesExpandedModules,
  reconcileCourseExpandedModules,
  syncPreferencesWithWorker,
  toggleCourseExpandedModule,
  updateDevicePreferences,
} from "./preferencesService.ts";
import {
  clearStoredSyncedPreferences,
  getExpandedModulesMap,
  getStoredDevicePreferences,
  setExpandedModulesMap,
  setStoredServerSyncEnabled,
} from "./preferencesStore.ts";

describe("preferencesService", () => {
  let remoteState: { expandedModules?: Record<string, number[]> } = { expandedModules: {} };
  let putCalls = 0;

  beforeEach(() => {
    localStorage.clear();
    clearStoredSyncedPreferences();
    setStoredPat("test-pat-token");
    setStoredServerSyncEnabled(true);
    remoteState = { expandedModules: {} };
    putCalls = 0;

    mswServer.use(
      http.get("*/global-state", () =>
        HttpResponse.json({
          ok: true,
          synced: true,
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

  it("never pushes device-local preferences to the server", () => {
    const updated = updateDevicePreferences({
      theme: "dark",
      coursesView: "list",
      offlineSyncEnabled: true,
      autoDownloadLimitMb: 42,
    });

    expect(updated).toMatchObject({
      theme: "dark",
      coursesView: "list",
      offlineSyncEnabled: true,
      autoDownloadLimitMb: 42,
    });
    expect(putCalls).toBe(0);
    expect(localStorage.getItem("modulo7:preferences-pending-sync")).toBeNull();
  });

  it("pushes synced preferences mutations when server sync is enabled", async () => {
    await toggleCourseExpandedModule(101, 10);
    await toggleCourseExpandedModule(101, 20);
    await toggleCourseExpandedModule(202, 30);

    expect(remoteState).toEqual({ expandedModules: { "101": [10, 20], "202": [30] } });
    expect(getSyncedPreferencesPayload()).toEqual({
      expandedModules: { "101": [10, 20], "202": [30] },
    });

    await reconcileCourseExpandedModules(101, [10]);
    expect(remoteState).toEqual({ expandedModules: { "101": [10], "202": [30] } });

    await pruneCoursesExpandedModules([101]);
    expect(remoteState).toEqual({ expandedModules: { "101": [10] } });

    await clearCourseExpandedModules(101);
    expect(remoteState).toEqual({ expandedModules: {} });
  });

  it("queues pending sync on push failure and flushes on next worker sync", async () => {
    mswServer.use(
      http.put("*/global-state", () =>
        HttpResponse.json({ error: "Worker down" }, { status: 500 }),
      ),
    );

    await toggleCourseExpandedModule(101, 55);
    expect(remoteState).toEqual({ expandedModules: {} });
    expect(localStorage.getItem("modulo7:preferences-pending-sync")).toBe("1");

    mswServer.use(
      http.put("*/global-state", async ({ request }) => {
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

    const synced = await syncPreferencesWithWorker("test-pat-token");
    expect(remoteState).toEqual({ expandedModules: { "101": [55] } });
    expect(synced).toEqual({ expandedModules: { "101": { 55: true } } });
  });

  it("overwrites only synced preferences from worker while preserving device preferences", async () => {
    updateDevicePreferences({ theme: "dark", autoDownloadLimitMb: 25 });
    setExpandedModulesMap({ "101": { 1: true } });
    remoteState = { expandedModules: { "999": [9] } };

    const synced = await syncPreferencesWithWorker("test-pat-token");
    expect(synced).toEqual({ expandedModules: { "999": { 9: true } } });
    expect(getExpandedModulesMap()).toEqual({ "999": { 9: true } });
    expect(getStoredDevicePreferences()).toMatchObject({
      theme: "dark",
      autoDownloadLimitMb: 25,
    });
  });
});
