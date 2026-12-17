import { fixtureProfile } from "@modulo7/shared/fixtures";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createWorkerHandler, type WorkerEnv } from "./index.ts";
import { createRequest, createResponse } from "./test/http.ts";
import { createInMemoryWorkerStore } from "./test/mockStore.ts";

const TEST_PAT = "7042~ucabExternalIntegrationToken";
const ONE_HOUR_MS = 60 * 60 * 1000;

function createProfileFetchMock() {
  return vi.fn<typeof fetch>(async () =>
    createResponse(JSON.stringify(fixtureProfile), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }),
  );
}

describe("S6: Canvas proxy for Canvas Conversations", () => {
  it("forwards POST /canvas/api/v1/conversations, add_message, and PUT read status through worker proxy", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        createResponse(JSON.stringify([{ id: 501, subject: "Consulta", last_message: "Hola" }]), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        createResponse(JSON.stringify({ id: 501, last_message: "Mensaje nuevo" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        createResponse(JSON.stringify({ id: 501, workflow_state: "read" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
    const worker = createWorkerHandler({ fetchImpl });
    const env: WorkerEnv = { ALLOWED_ORIGINS: "http://localhost:5173" };

    const createConvRes = await worker.fetch(
      createRequest("https://worker.test/canvas/api/v1/conversations", {
        method: "POST",
        headers: {
          Origin: "http://localhost:5173",
          Authorization: `Bearer ${TEST_PAT}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ recipients: ["2001"], body: "Hola!" }),
      }),
      env,
    );
    expect(createConvRes.status).toBe(200);

    const addMsgRes = await worker.fetch(
      createRequest("https://worker.test/canvas/api/v1/conversations/501/add_message", {
        method: "POST",
        headers: {
          Origin: "http://localhost:5173",
          Authorization: `Bearer ${TEST_PAT}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ body: "Mensaje nuevo" }),
      }),
      env,
    );
    expect(addMsgRes.status).toBe(200);

    const markReadRes = await worker.fetch(
      createRequest("https://worker.test/canvas/api/v1/conversations/501", {
        method: "PUT",
        headers: {
          Origin: "http://localhost:5173",
          Authorization: `Bearer ${TEST_PAT}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ conversation: { workflow_state: "read" } }),
      }),
      env,
    );
    expect(markReadRes.status).toBe(200);
  });
});

describe("S3, S4, S5: opt-in persistence, 24h last_seen_at throttle, last_seen_activity_at, and customEvents", () => {
  const baseEnv: WorkerEnv = {
    ALLOWED_ORIGINS: "http://localhost:5173",
  };

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("enforces strict opt-in: does not create a D1 record when user has not opted in", async () => {
    const store = createInMemoryWorkerStore();
    const fetchImpl = createProfileFetchMock();
    const worker = createWorkerHandler({
      fetchImpl,
      store,
      now: () => Date.parse("2026-12-01T12:00:00Z"),
    });

    const statusRes = await worker.fetch(
      createRequest("https://worker.test/server-sync", {
        method: "GET",
        headers: {
          Origin: "http://localhost:5173",
          Authorization: `Bearer ${TEST_PAT}`,
        },
      }),
      baseEnv,
    );
    expect(statusRes.status).toBe(200);
    const statusBody = (await statusRes.json()) as Record<string, unknown>;
    expect(statusBody.enabled).toBe(false);

    const activityRes = await worker.fetch(
      createRequest("https://worker.test/activity/last-seen", {
        method: "PUT",
        headers: {
          Origin: "http://localhost:5173",
          Authorization: `Bearer ${TEST_PAT}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ lastSeenActivityAt: "2026-12-01T12:00:00.000Z" }),
      }),
      baseEnv,
    );
    expect(activityRes.status).toBe(404);
  });

  it("registers user by user_id, throttles last_seen_at to >=24h, and updates last_seen_activity_at independently", async () => {
    const store = createInMemoryWorkerStore();
    const fetchImpl = createProfileFetchMock();
    let currentNowMs = Date.parse("2026-12-01T12:00:00.000Z");

    const worker = createWorkerHandler({
      fetchImpl,
      store,
      now: () => currentNowMs,
    });

    const subscribeRes = await worker.fetch(
      createRequest("https://worker.test/push/subscribe", {
        method: "POST",
        headers: {
          Origin: "http://localhost:5173",
          Authorization: `Bearer ${TEST_PAT}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          subscription: null,
          preferences: {
            gradeNotificationsEnabled: false,
            remindersEnabled: false,
            reminderWindowsHours: [24],
            calendarFeedEnabled: false,
          },
          customEvents: [
            {
              id: "custom-1",
              courseId: 101,
              courseName: "Ingeniería de Software II",
              title: "Exposición",
              date: "2026-12-10",
              weightPercent: 15,
              description: "Llevar diapositivas",
            },
          ],
        }),
      }),
      baseEnv,
    );

    expect(subscribeRes.status).toBe(200);
    const subscribeBody = (await subscribeRes.json()) as Record<string, unknown>;
    expect(subscribeBody.ok).toBe(true);
    expect(subscribeBody.customEvents).toHaveLength(1);
    expect("aiEvaluations" in subscribeBody).toBe(false);

    // 12 hours later (< 24h): last_seen_at must NOT update, but last_seen_activity_at MUST update immediately
    currentNowMs += 12 * ONE_HOUR_MS;
    const activityUpdateRes = await worker.fetch(
      createRequest("https://worker.test/activity/last-seen", {
        method: "PUT",
        headers: {
          Origin: "http://localhost:5173",
          Authorization: `Bearer ${TEST_PAT}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ lastSeenActivityAt: "2026-12-02T00:00:00.000Z" }),
      }),
      baseEnv,
    );
    expect(activityUpdateRes.status).toBe(200);

    // 11h59m later (23h59m total): still < 24h, last_seen_at remains unchanged
    currentNowMs += 11 * ONE_HOUR_MS + 59 * 60 * 1000;
    const syncBefore24h = await worker.fetch(
      createRequest("https://worker.test/calendar/events", {
        method: "PUT",
        headers: {
          Origin: "http://localhost:5173",
          Authorization: `Bearer ${TEST_PAT}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          customEvents: [
            {
              id: "custom-2",
              courseId: 102,
              courseName: "Sistemas Distribuidos",
              title: "Taller 2",
              date: "2026-12-14",
              weightPercent: 10,
            },
          ],
        }),
      }),
      baseEnv,
    );
    expect(syncBefore24h.status).toBe(200);
    const syncBefore24hBody = (await syncBefore24h.json()) as Record<string, unknown>;
    expect("aiEvaluations" in syncBefore24hBody).toBe(false);
    expect(syncBefore24hBody.customEvents).toHaveLength(2);

    const statusBefore24h = await worker.fetch(
      createRequest("https://worker.test/server-sync", {
        method: "GET",
        headers: {
          Origin: "http://localhost:5173",
          Authorization: `Bearer ${TEST_PAT}`,
        },
      }),
      baseEnv,
    );
    const statusBefore24hBody = (await statusBefore24h.json()) as {
      lastSeenAt?: string | null;
      lastSeenActivityAt?: string | null;
    };
    expect(statusBefore24hBody.lastSeenAt).toBe("2026-12-01T12:00:00.000Z");
    expect(statusBefore24hBody.lastSeenActivityAt).toBe("2026-12-02T00:00:00.000Z");

    // 2 minutes later (24h01m total >= 24h): last_seen_at MUST update
    currentNowMs += 2 * 60 * 1000;
    const statusAfter24h = await worker.fetch(
      createRequest("https://worker.test/server-sync", {
        method: "GET",
        headers: {
          Origin: "http://localhost:5173",
          Authorization: `Bearer ${TEST_PAT}`,
        },
      }),
      baseEnv,
    );
    expect(statusAfter24h.status).toBe(200);
    const statusBody = (await statusAfter24h.json()) as {
      enabled: boolean;
      lastSeenAt?: string | null;
      lastSeenActivityAt?: string | null;
      stats?: Record<string, unknown>;
    };
    expect(statusBody.enabled).toBe(true);
    expect(statusBody.lastSeenAt).toBe("2026-12-02T12:01:00.000Z");
    expect(statusBody.lastSeenActivityAt).toBe("2026-12-02T00:00:00.000Z");
    expect(statusBody.stats?.customEventsCount).toBe(2);
    expect("aiEvaluationsCount" in (statusBody.stats ?? {})).toBe(false);
  });

  it("reads and updates global state per user when server sync is enabled", async () => {
    const store = createInMemoryWorkerStore();
    const fetchImpl = createProfileFetchMock();
    const worker = createWorkerHandler({
      fetchImpl,
      store,
      now: () => Date.parse("2026-12-01T12:00:00.000Z"),
    });

    const initialGet = await worker.fetch(
      createRequest("https://worker.test/global-state", {
        method: "GET",
        headers: {
          Origin: "http://localhost:5173",
          Authorization: `Bearer ${TEST_PAT}`,
        },
      }),
      baseEnv,
    );
    expect(initialGet.status).toBe(200);
    expect(await initialGet.json()).toEqual({
      ok: true,
      synced: false,
      state: { expandedModules: {}, recentFiles: [] },
    });

    const unsubscribedPut = await worker.fetch(
      createRequest("https://worker.test/global-state", {
        method: "PUT",
        headers: {
          Origin: "http://localhost:5173",
          Authorization: `Bearer ${TEST_PAT}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ state: { expandedModules: { "101": [1, 2] } } }),
      }),
      baseEnv,
    );
    expect(unsubscribedPut.status).toBe(404);

    await worker.fetch(
      createRequest("https://worker.test/push/subscribe", {
        method: "POST",
        headers: {
          Origin: "http://localhost:5173",
          Authorization: `Bearer ${TEST_PAT}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          subscription: null,
          preferences: {
            gradeNotificationsEnabled: false,
            remindersEnabled: false,
            reminderWindowsHours: [24],
            calendarFeedEnabled: false,
          },
          globalState: { expandedModules: { "101": [10, 10], bad: [1], "102": [] } },
        }),
      }),
      baseEnv,
    );

    const invalidPut = await worker.fetch(
      createRequest("https://worker.test/global-state", {
        method: "PUT",
        headers: {
          Origin: "http://localhost:5173",
          Authorization: `Bearer ${TEST_PAT}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ state: { expandedModules: [1, 2] } }),
      }),
      baseEnv,
    );
    expect(invalidPut.status).toBe(400);

    const validPut = await worker.fetch(
      createRequest("https://worker.test/global-state", {
        method: "PUT",
        headers: {
          Origin: "http://localhost:5173",
          Authorization: `Bearer ${TEST_PAT}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          state: {
            expandedModules: { "101": [10, 20, 10], "202": [5], invalid: [1] },
            recentFiles: [
              {
                fileId: 11,
                courseId: 101,
                displayName: "Guia.pdf",
                openedAt: "2026-04-01T10:00:00.000Z",
              },
              {
                fileId: 11,
                courseId: 101,
                displayName: "Guia.pdf",
                openedAt: "2026-04-02T10:00:00.000Z",
              },
              {
                fileId: 22,
                courseId: 202,
                displayName: "Resumen.pdf",
                courseName: "Algebra",
                openedAt: "2026-04-03T10:00:00.000Z",
              },
            ],
          },
        }),
      }),
      baseEnv,
    );
    expect(validPut.status).toBe(200);
    expect(await validPut.json()).toEqual({
      ok: true,
      synced: true,
      state: {
        expandedModules: { "101": [10, 20], "202": [5] },
        recentFiles: [
          {
            fileId: 22,
            courseId: 202,
            displayName: "Resumen.pdf",
            courseName: "Algebra",
            openedAt: "2026-04-03T10:00:00.000Z",
          },
          {
            fileId: 11,
            courseId: 101,
            displayName: "Guia.pdf",
            openedAt: "2026-04-02T10:00:00.000Z",
          },
        ],
      },
    });

    const syncedGet = await worker.fetch(
      createRequest("https://worker.test/global-state", {
        method: "GET",
        headers: {
          Origin: "http://localhost:5173",
          Authorization: `Bearer ${TEST_PAT}`,
        },
      }),
      baseEnv,
    );
    expect(syncedGet.status).toBe(200);
    expect(await syncedGet.json()).toEqual({
      ok: true,
      synced: true,
      state: {
        expandedModules: { "101": [10, 20], "202": [5] },
        recentFiles: [
          {
            fileId: 22,
            courseId: 202,
            displayName: "Resumen.pdf",
            courseName: "Algebra",
            openedAt: "2026-04-03T10:00:00.000Z",
          },
          {
            fileId: 11,
            courseId: 101,
            displayName: "Guia.pdf",
            openedAt: "2026-04-02T10:00:00.000Z",
          },
        ],
      },
    });
  });
});
