import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { setStoredPat } from "../../../lib/auth/canvasSession.ts";
import { mswServer } from "../../../test/msw.ts";
import type { ActivityRepository } from "./activityRepository.ts";
import { localActivityRepository } from "./localActivityRepository.ts";
import { remoteActivityRepository } from "./remoteActivityRepository.ts";

function setupRemoteActivityWorkerMock() {
  let lastSeenActivityAt: string | null = null;

  mswServer.use(
    http.get("*/calendar/events", () =>
      HttpResponse.json({
        ok: true,
        synced: true,
        customEvents: [],
        deletedEventUids: [],
        lastSeenActivityAt,
      }),
    ),
    http.put("*/activity/last-seen", async ({ request }) => {
      const body = (await request.json()) as { lastSeenActivityAt: string };
      lastSeenActivityAt = body.lastSeenActivityAt;
      return HttpResponse.json({
        ok: true,
        lastSeenActivityAt,
      });
    }),
  );
}

describe.each<{ name: string; repo: ActivityRepository }>([
  {
    name: "localActivityRepository",
    repo: localActivityRepository,
  },
  {
    name: "remoteActivityRepository",
    repo: remoteActivityRepository,
  },
])("$name contract", ({ repo }) => {
  beforeEach(() => {
    localStorage.clear();
    setStoredPat("test-token");
    setupRemoteActivityWorkerMock();
  });

  it("reads null initially and persists lastSeenActivityAt", async () => {
    expect(await repo.getLastSeenActivityAt()).toBeNull();

    const timestamp = "2026-12-12T15:00:00.000Z";
    const saved = await repo.saveLastSeenActivityAt(timestamp);
    expect(saved).toBe(timestamp);
    expect(await repo.getLastSeenActivityAt()).toBe(timestamp);
  });
});
