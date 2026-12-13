import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { mswServer } from "../../../test/msw.ts";
import { setStoredPat } from "../../auth/canvasSession.ts";
import { clearStoredSyncedPreferences, setStoredServerSyncEnabled } from "../preferencesStore.ts";
import { localPreferencesRepository } from "./localPreferencesRepository.ts";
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
    });
    expect(savedSynced).toEqual({
      synced: true,
      preferences: {
        expandedModules: { "101": { 12: true, 15: true } },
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
      preferences: { expandedModules: {} },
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
          state: { expandedModules: { "303": [7, 9] } },
        }),
      ),
    );

    const saved = await remotePreferencesRepository.saveSyncedPreferences({
      expandedModules: { "101": { 20: true, 10: true } },
    });
    expect(remotePayload).toEqual({ expandedModules: { "101": [10, 20] } });
    expect(saved).toEqual({
      synced: true,
      preferences: { expandedModules: { "101": { 10: true, 20: true } } },
    });

    const loaded = await remotePreferencesRepository.getSyncedPreferences();
    expect(loaded).toEqual({
      synced: true,
      preferences: { expandedModules: { "303": { 7: true, 9: true } } },
    });
  });
});
