import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { mswServer } from "../../../test/msw.ts";
import { getStoredFeedToken, setStoredPat } from "../../auth/canvasSession.ts";
import {
  clearCourseExpandedModules,
  getLocalPushPreferences,
  getSyncedPreferencesPayload,
  pruneCoursesExpandedModules,
  reconcileCourseExpandedModules,
  recordRecentFilePreference,
  resetLocalPushPreferences,
  saveLocalPushPreferences,
  saveRemotePushPreferences,
  syncPreferencesWithWorker,
  syncPushPreferencesFromWorker,
  toggleCourseExpandedModule,
  updateDevicePreferences,
} from "./preferencesService.ts";
import {
  getRecentFiles,
  recordRecentFile,
  type RecentFileEntry,
} from "../../domain/recentFilesStore.ts";
import {
  clearStoredSyncedPreferences,
  DEFAULT_PUSH_PREFERENCES,
  getExpandedModulesMap,
  getStoredDevicePreferences,
  getStoredPushPreferences,
  getStoredServerSyncEnabled,
  setExpandedModulesMap,
  setStoredServerSyncEnabled,
} from "./preferencesStore.ts";

describe("preferencesService", () => {
  let remoteState: { expandedModules?: Record<string, number[]>; recentFiles?: RecentFileEntry[] } =
    {
      expandedModules: {},
      recentFiles: [],
    };
  let putCalls = 0;

  beforeEach(() => {
    localStorage.clear();
    clearStoredSyncedPreferences();
    setStoredPat("test-pat-token");
    setStoredServerSyncEnabled(true);
    remoteState = { expandedModules: {}, recentFiles: [] };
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
          state?: { expandedModules?: Record<string, number[]>; recentFiles?: RecentFileEntry[] };
        };
        remoteState = body.state ?? { expandedModules: {}, recentFiles: [] };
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

    expect(remoteState).toEqual({
      expandedModules: { "101": [10, 20], "202": [30] },
      recentFiles: [],
    });
    expect(getSyncedPreferencesPayload()).toEqual({
      expandedModules: { "101": [10, 20], "202": [30] },
      recentFiles: [],
    });

    await reconcileCourseExpandedModules(101, [10]);
    expect(remoteState).toEqual({ expandedModules: { "101": [10], "202": [30] }, recentFiles: [] });

    await pruneCoursesExpandedModules([101]);
    expect(remoteState).toEqual({ expandedModules: { "101": [10] }, recentFiles: [] });

    await clearCourseExpandedModules(101);
    expect(remoteState).toEqual({ expandedModules: {}, recentFiles: [] });

    await recordRecentFilePreference({
      fileId: 77,
      courseId: 101,
      displayName: "Clase1.pdf",
      courseName: "Calculo",
      openedAt: "2026-04-10T10:00:00.000Z",
    });
    expect(remoteState).toEqual({
      expandedModules: {},
      recentFiles: [
        {
          fileId: 77,
          courseId: 101,
          displayName: "Clase1.pdf",
          courseName: "Calculo",
          openedAt: "2026-04-10T10:00:00.000Z",
        },
      ],
    });
  });

  it("queues pending sync on push failure and flushes on next worker sync", async () => {
    mswServer.use(
      http.put("*/global-state", () =>
        HttpResponse.json({ error: "Worker down" }, { status: 500 }),
      ),
    );

    await toggleCourseExpandedModule(101, 55);
    expect(remoteState).toEqual({ expandedModules: {}, recentFiles: [] });
    expect(localStorage.getItem("modulo7:preferences-pending-sync")).toBe("1");

    mswServer.use(
      http.put("*/global-state", async ({ request }) => {
        const body = (await request.json()) as {
          state?: { expandedModules?: Record<string, number[]>; recentFiles?: RecentFileEntry[] };
        };
        remoteState = body.state ?? { expandedModules: {}, recentFiles: [] };
        return HttpResponse.json({
          ok: true,
          synced: true,
          state: remoteState,
        });
      }),
    );

    const synced = await syncPreferencesWithWorker("test-pat-token");
    expect(remoteState).toEqual({ expandedModules: { "101": [55] }, recentFiles: [] });
    expect(synced).toEqual({ expandedModules: { "101": { 55: true } }, recentFiles: [] });
  });

  it("merges local and remote recent files by most recent openedAt on worker sync", async () => {
    recordRecentFile({
      fileId: 1,
      courseId: 101,
      displayName: "LocalNewer.pdf",
      openedAt: "2026-04-12T10:00:00.000Z",
    });
    remoteState = {
      expandedModules: { "999": [9] },
      recentFiles: [
        {
          fileId: 1,
          courseId: 101,
          displayName: "LocalOlder.pdf",
          openedAt: "2026-04-10T10:00:00.000Z",
        },
        {
          fileId: 2,
          courseId: 202,
          displayName: "RemoteNewest.pdf",
          openedAt: "2026-04-13T10:00:00.000Z",
        },
      ],
    };

    const synced = await syncPreferencesWithWorker("test-pat-token");
    expect(synced.recentFiles).toEqual([
      {
        fileId: 2,
        courseId: 202,
        displayName: "RemoteNewest.pdf",
        openedAt: "2026-04-13T10:00:00.000Z",
      },
      {
        fileId: 1,
        courseId: 101,
        displayName: "LocalNewer.pdf",
        openedAt: "2026-04-12T10:00:00.000Z",
      },
    ]);
    expect(getRecentFiles()).toEqual(synced.recentFiles);
    expect(remoteState.recentFiles).toEqual(synced.recentFiles);
  });

  it("overwrites only synced preferences from worker while preserving device preferences", async () => {
    updateDevicePreferences({ theme: "dark", autoDownloadLimitMb: 25 });
    setExpandedModulesMap({ "101": { 1: true } });
    remoteState = { expandedModules: { "999": [9] }, recentFiles: [] };

    const synced = await syncPreferencesWithWorker("test-pat-token");
    expect(synced).toEqual({ expandedModules: { "999": { 9: true } }, recentFiles: [] });
    expect(getExpandedModulesMap()).toEqual({ "999": { 9: true } });
    expect(getStoredDevicePreferences()).toMatchObject({
      theme: "dark",
      autoDownloadLimitMb: 25,
    });
  });

  it("syncs, saves, and resets push preferences through the unified service", async () => {
    mswServer.use(
      http.get("*/push/preferences", () =>
        HttpResponse.json({
          ok: true,
          enabled: true,
          subscribed: true,
          feedToken: "feed-abc",
          preferences: {
            ...DEFAULT_PUSH_PREFERENCES,
            gradeNotificationsEnabled: true,
            calendarFeedEnabled: true,
          },
        }),
      ),
      http.patch("*/push/preferences", async ({ request }) => {
        const body = await request.json();
        return HttpResponse.json({
          ok: true,
          enabled: true,
          subscribed: true,
          feedToken: null,
          preferences: body,
        });
      }),
    );

    setStoredServerSyncEnabled(false);
    const snapshot = await syncPushPreferencesFromWorker();
    expect(snapshot.enabled).toBe(true);
    expect(snapshot.subscribed).toBe(true);
    expect(getStoredServerSyncEnabled()).toBe(true);
    expect(getStoredFeedToken()).toBe("feed-abc");
    expect(getStoredPushPreferences()).toMatchObject({
      gradeNotificationsEnabled: true,
      calendarFeedEnabled: true,
    });

    await saveRemotePushPreferences({
      ...DEFAULT_PUSH_PREFERENCES,
      remindersEnabled: true,
      calendarFeedEnabled: false,
    });
    expect(getStoredFeedToken()).toBeNull();

    await saveLocalPushPreferences({
      ...DEFAULT_PUSH_PREFERENCES,
      messageNotificationsEnabled: true,
    });
    expect((await getLocalPushPreferences()).preferences.messageNotificationsEnabled).toBe(true);

    await resetLocalPushPreferences();
    expect(getStoredPushPreferences()).toEqual(DEFAULT_PUSH_PREFERENCES);
  });
});
