import type { PushPreferences } from "@modulo7/shared";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { setStoredPat } from "../../../lib/auth/canvasSession.ts";
import { DEFAULT_PUSH_PREFERENCES } from "../../../lib/storage/preferences.ts";
import { mswServer } from "../../../test/msw.ts";
import { localPushPreferencesRepository } from "./localPushPreferencesRepository.ts";
import type { PushPreferencesRepository } from "./pushPreferencesRepository.ts";
import { remotePushPreferencesRepository } from "./remotePushPreferencesRepository.ts";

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

describe.each<{ name: string; repo: PushPreferencesRepository }>([
  {
    name: "localPushPreferencesRepository",
    repo: localPushPreferencesRepository,
  },
  {
    name: "remotePushPreferencesRepository",
    repo: remotePushPreferencesRepository,
  },
])("$name contract", ({ repo }) => {
  beforeEach(() => {
    localStorage.clear();
    setStoredPat("test-token");
    setupRemotePushWorkerMock();
  });

  it("reads default preferences and persists updated preferences", async () => {
    const initial = await repo.getPreferences();
    expect(initial.preferences).toEqual(DEFAULT_PUSH_PREFERENCES);

    const updatedPreferences: PushPreferences = {
      gradeNotificationsEnabled: true,
      remindersEnabled: true,
      reminderWindowsHours: [72, 24],
      calendarFeedEnabled: true,
      messageNotificationsEnabled: true,
    };

    const saved = await repo.savePreferences(updatedPreferences);
    expect(saved.preferences).toEqual(updatedPreferences);

    const reloaded = await repo.getPreferences();
    expect(reloaded.preferences).toEqual(updatedPreferences);
  });
});
