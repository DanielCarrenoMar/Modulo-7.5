import { fixtureProfile } from "@modulo7/shared/fixtures";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createD1WorkerStore, type StoredUserRecord } from "./db/repositories.ts";
import { createWorkerHandler, type WorkerEnv } from "./index.ts";
import { isCanvasProxyMethodAllowed } from "./security/methodPolicy.ts";
import { createRequest, createResponse } from "./test/http.ts";
import { createInMemoryWorkerStore } from "./test/mockStore.ts";

const TEST_PAT = "7042~ucabExternalIntegrationToken";
const ONE_HOUR_MS = 60 * 60 * 1000;

function createCanvasProfileFetchMock() {
  return vi.fn<typeof fetch>(async (input) => {
    const rawUrl = typeof input === "string" ? input : "url" in input ? input.url : input.href;
    const url = URL.parse(rawUrl);

    if (url?.pathname === "/api/v1/users/self/profile") {
      return createResponse(JSON.stringify(fixtureProfile), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    if (url?.pathname === "/api/v1/conversations") {
      return createResponse(
        JSON.stringify([{ id: 501, subject: "Consulta", last_message: "Hola" }]),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      );
    }

    if (url?.pathname === "/api/v1/conversations/501/add_message") {
      return createResponse(JSON.stringify({ id: 501, last_message: "Mensaje nuevo" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    if (url?.pathname === "/api/v1/conversations/501") {
      return createResponse(JSON.stringify({ id: 501, workflow_state: "read" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    return createResponse(JSON.stringify({ errors: [{ message: "Not found" }] }), {
      status: 404,
      headers: { "Content-Type": "application/json" },
    });
  });
}

describe("S6: Canvas proxy methodPolicy for Canvas Conversations", () => {
  it("allows GET/POST on conversations, POST on add_message, and PUT on conversation read state", () => {
    expect(isCanvasProxyMethodAllowed("GET", "/canvas/api/v1/conversations")).toBe(true);
    expect(isCanvasProxyMethodAllowed("POST", "/canvas/api/v1/conversations")).toBe(true);
    expect(isCanvasProxyMethodAllowed("POST", "/canvas/api/v1/conversations/501/add_message")).toBe(
      true,
    );
    expect(isCanvasProxyMethodAllowed("PUT", "/canvas/api/v1/conversations/501")).toBe(true);
    expect(isCanvasProxyMethodAllowed("GET", "/canvas/api/v1/search/recipients")).toBe(true);
  });

  it("rejects unauthorized methods and paths on conversations", () => {
    expect(isCanvasProxyMethodAllowed("DELETE", "/canvas/api/v1/conversations/501")).toBe(false);
    expect(isCanvasProxyMethodAllowed("PUT", "/canvas/api/v1/conversations")).toBe(false);
    expect(isCanvasProxyMethodAllowed("POST", "/canvas/api/v1/conversations/501/archive")).toBe(
      false,
    );
    expect(isCanvasProxyMethodAllowed("PUT", "/canvas/api/v1/courses/101")).toBe(false);
  });

  it("forwards POST /canvas/api/v1/conversations, add_message, and PUT read status through worker proxy", async () => {
    const fetchImpl = createCanvasProfileFetchMock();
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

describe("S3, S4, S5: D1 schema, user_id without encrypted_pat, 24h last_seen_at, last_seen_activity_at, and customEvents", () => {
  const baseEnv: WorkerEnv = {
    ALLOWED_ORIGINS: "http://localhost:5173",
  };

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("uses user_id, last_seen_at, last_seen_activity_at, custom_events_json in D1 repository queries without encrypted_pat or ai_evaluations_json", async () => {
    const preparedSqls: string[] = [];
    const mockDb = {
      prepare(sql: string) {
        preparedSqls.push(sql);
        return {
          bind() {
            return {
              async run() {
                return { success: true };
              },
              async first() {
                return null;
              },
              async all() {
                return { results: [] };
              },
            };
          },
          async all() {
            return { results: [] };
          },
        };
      },
      async batch() {
        return [];
      },
    } as unknown as D1Database;

    const d1Store = createD1WorkerStore(mockDb);
    await d1Store.upsertUser({
      userId: "1001",
      subscription: null,
      preferences: {
        gradeNotificationsEnabled: false,
        remindersEnabled: false,
        reminderWindowsHours: [24],
        calendarFeedEnabled: false,
      },
      feedToken: null,
      courseColors: {},
      customEvents: [],
      deletedEventUids: [],
      lastSeenAt: "2026-12-01T12:00:00.000Z",
      lastSeenActivityAt: null,
      updatedAt: "2026-12-01T12:00:00.000Z",
    } as unknown as StoredUserRecord);

    const upsertSql = preparedSqls.join("\n");
    expect(upsertSql).toContain("user_id");
    expect(upsertSql).toContain("last_seen_at");
    expect(upsertSql).toContain("last_seen_activity_at");
    expect(upsertSql).toContain("custom_events_json");

    expect(upsertSql).not.toContain("encrypted_pat");
    expect(upsertSql).not.toContain("ai_evaluations_json");
  });

  it("enforces strict opt-in: does not create a D1 record when user has not opted in", async () => {
    const store = createInMemoryWorkerStore();
    const fetchImpl = createCanvasProfileFetchMock();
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
    expect(store.snapshot().users).toHaveLength(0);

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
    expect(store.snapshot().users).toHaveLength(0);
  });

  it("registers user by user_id without encryptedPat, throttles last_seen_at to >=24h, and updates last_seen_activity_at independently", async () => {
    const store = createInMemoryWorkerStore();
    const fetchImpl = createCanvasProfileFetchMock();
    let currentNowMs = Date.parse("2026-12-01T12:00:00.000Z");

    const worker = createWorkerHandler({
      fetchImpl,
      store,
      now: () => currentNowMs,
    });

    // Opt-in without requiring ENCRYPTION_KEY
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

    const initialUser = store.snapshot().users[0] as unknown as Record<string, unknown>;
    expect(initialUser.userId).toBe(String(fixtureProfile.id));
    expect("encryptedPat" in initialUser).toBe(false);
    expect("aiEvaluations" in initialUser).toBe(false);
    expect(initialUser.lastSeenAt).toBe("2026-12-01T12:00:00.000Z");
    expect(initialUser.customEvents).toHaveLength(1);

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

    const after12hUser = store.snapshot().users[0] as unknown as Record<string, unknown>;
    expect(after12hUser.lastSeenAt).toBe("2026-12-01T12:00:00.000Z");
    expect(after12hUser.lastSeenActivityAt).toBe("2026-12-02T00:00:00.000Z");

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

    const after23h59mUser = store.snapshot().users[0] as unknown as Record<string, unknown>;
    expect(after23h59mUser.lastSeenAt).toBe("2026-12-01T12:00:00.000Z");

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
});
