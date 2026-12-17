import type { PushPreferences } from "@modulo7/shared";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { mswServer } from "../../../test/msw.ts";
import { setStoredPat } from "../../auth/canvasSession.ts";
import {
  clearStoredSyncedPreferences,
  DEFAULT_PUSH_PREFERENCES,
  setStoredServerSyncEnabled,
} from "./preferencesStore.ts";
import { localPreferencesRepository } from "./localPreferencesRepository.ts";
import type { PreferencesRepository } from "./preferencesRepository.ts";
import { remotePreferencesRepository } from "./remotePreferencesRepository.ts";

describe("preferencesRepository", () => {
  beforeEach(() => {
    localStorage.clear();
    clearStoredSyncedPreferences();
    setStoredPat("test-pat-token");
  });

  it("reads and writes synced and device preferences locally", async () => {
    setStoredServerSyncEnabled(true);

    const savedSynced = await localPreferencesRepository.saveSyncedPreferences({
      expandedModules: { "101": { 12: true, 15: true } },
      recentFiles: [
        {
          fileId: 50,
          courseId: 101,
          displayName: "Syllabus.pdf",
          openedAt: "2026-04-01T10:00:00.000Z",
        },
      ],
    });
    expect(savedSynced).toEqual({
      synced: true,
      preferences: {
        expandedModules: { "101": { 12: true, 15: true } },
        recentFiles: [
          {
            fileId: 50,
            courseId: 101,
            displayName: "Syllabus.pdf",
            openedAt: "2026-04-01T10:00:00.000Z",
          },
        ],
      },
    });

    const loadedSynced = await localPreferencesRepository.getSyncedPreferences();
    expect(loadedSynced).toEqual(savedSynced);

    const updatedDevice = localPreferencesRepository.saveDevicePreferences({
      theme: "dark",
      autoDownloadLimitMb: 25,
      offlineSyncOnCellular: true,
    });
    expect(updatedDevice).toMatchObject({
      theme: "dark",
      autoDownloadLimitMb: 25,
      offlineSyncOnCellular: true,
      serverSyncEnabled: true,
    });

    localPreferencesRepository.clearSyncedPreferences();
    expect(await localPreferencesRepository.getSyncedPreferences()).toEqual({
      synced: true,
      preferences: { expandedModules: {}, recentFiles: [] },
    });
    expect(localPreferencesRepository.getDevicePreferences()).toMatchObject({
      theme: "dark",
      autoDownloadLimitMb: 25,
    });
  });

  it("serializes only synced preferences through remotePreferencesRepository", async () => {
    let remotePayload: unknown = null;

    mswServer.use(
      http.put("*/global-state", async ({ request }) => {
        const body = (await request.json()) as { state?: unknown };
        remotePayload = body.state;
        return HttpResponse.json({
          ok: true,
          synced: true,
          state: body.state,
        });
      }),
      http.get("*/global-state", () =>
        HttpResponse.json({
          ok: true,
          synced: true,
          state: {
            expandedModules: { "303": [7, 9] },
            recentFiles: [
              {
                fileId: 88,
                courseId: 303,
                displayName: "Apuntes.pdf",
                openedAt: "2026-04-05T12:00:00.000Z",
              },
            ],
          },
        }),
      ),
    );

    const saved = await remotePreferencesRepository.saveSyncedPreferences({
      expandedModules: { "101": { 20: true, 10: true } },
      recentFiles: [
        {
          fileId: 10,
          courseId: 101,
          displayName: "Guia.pdf",
          openedAt: "2026-04-04T12:00:00.000Z",
        },
      ],
    });
    expect(remotePayload).toEqual({
      expandedModules: { "101": [10, 20] },
      recentFiles: [
        {
          fileId: 10,
          courseId: 101,
          displayName: "Guia.pdf",
          openedAt: "2026-04-04T12:00:00.000Z",
        },
      ],
    });
    expect(saved).toEqual({
      synced: true,
      preferences: {
        expandedModules: { "101": { 10: true, 20: true } },
        recentFiles: [
          {
            fileId: 10,
            courseId: 101,
            displayName: "Guia.pdf",
            openedAt: "2026-04-04T12:00:00.000Z",
          },
        ],
      },
    });

    const loaded = await remotePreferencesRepository.getSyncedPreferences();
    expect(loaded).toEqual({
      synced: true,
      preferences: {
        expandedModules: { "303": { 7: true, 9: true } },
        recentFiles: [
          {
            fileId: 88,
            courseId: 303,
            displayName: "Apuntes.pdf",
            openedAt: "2026-04-05T12:00:00.000Z",
          },
        ],
      },
    });
  });
});

function setupRemotePushWorkerMock() {
  let preferences: PushPreferences = { ...DEFAULT_PUSH_PREFERENCES };

  mswServer.use(
    http.get("*/push/preferences", () =>
      HttpResponse.json({
        ok: true,
        enabled: true,
        subscribed: false,
        feedToken: preferences.calendarFeedEnabled ? "feed-token-123" : null,
        preferences,
      }),
    ),
    http.patch("*/push/preferences", async ({ request }) => {
      const incoming = (await request.json()) as PushPreferences;
      preferences = { ...incoming };
      return HttpResponse.json({
        ok: true,
        enabled: true,
        subscribed: false,
        feedToken: preferences.calendarFeedEnabled ? "feed-token-123" : null,
        preferences,
      });
    }),
  );
}

describe.each<{ name: string; repo: PreferencesRepository }>([
  {
    name: "localPreferencesRepository",
    repo: localPreferencesRepository,
  },
  {
    name: "remotePreferencesRepository",
    repo: remotePreferencesRepository,
  },
])("$name push preferences contract", ({ repo }) => {
  beforeEach(() => {
    localStorage.clear();
    setStoredPat("test-token");
    setupRemotePushWorkerMock();
  });

  it("reads default push preferences and persists updated push preferences", async () => {
    const initial = await repo.getPushPreferences();
    expect(initial.preferences).toEqual(DEFAULT_PUSH_PREFERENCES);

    const updatedPreferences: PushPreferences = {
      gradeNotificationsEnabled: true,
      remindersEnabled: true,
      reminderWindowsHours: [72, 24],
      calendarFeedEnabled: true,
      messageNotificationsEnabled: true,
    };

    const saved = await repo.savePushPreferences(updatedPreferences);
    expect(saved.preferences).toEqual(updatedPreferences);

    const reloaded = await repo.getPushPreferences();
    expect(reloaded.preferences).toEqual(updatedPreferences);
  });
});
