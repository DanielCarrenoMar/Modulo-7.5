import type { CustomCalendarEvent, WebPushSubscriptionPayload } from "@modulo7/shared";
import { describe, expect, it, vi } from "vitest";
import { createWorkerHandler, type WebPushDispatchMessage, type WorkerEnv } from "../index.ts";
import { createRequest } from "../test/http.ts";
import { createInMemoryWorkerStore } from "../test/mockStore.ts";

const CRON_SECRET = "super-secret-preview-cron-token-123456";

const SAMPLE_SUBSCRIPTION: WebPushSubscriptionPayload = {
  endpoint: "https://push.example.test/subscriptions/sub-cron-1",
  keys: {
    p256dh:
      "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM",
    auth: "tBHItJI5svbpez7KI4CCXg",
  },
};

describe("POST /internal/cron/trigger", () => {
  it("returns 404 when TOKEN_ENCRYPTION_KEY is not configured (fail-closed)", async () => {
    const store = createInMemoryWorkerStore();
    const worker = createWorkerHandler({ store });

    const resUnset = await worker.fetch(
      createRequest("https://worker.test/internal/cron/trigger", {
        method: "POST",
        headers: { Authorization: `Bearer ${CRON_SECRET}` },
      }),
      {},
    );
    expect(resUnset.status).toBe(404);

    const resBlank = await worker.fetch(
      createRequest("https://worker.test/internal/cron/trigger", {
        method: "POST",
        headers: { Authorization: `Bearer ${CRON_SECRET}` },
      }),
      { TOKEN_ENCRYPTION_KEY: "   " },
    );
    expect(resBlank.status).toBe(404);
  });

  it("returns 405 for non-POST methods", async () => {
    const store = createInMemoryWorkerStore();
    const worker = createWorkerHandler({ store });

    const res = await worker.fetch(
      createRequest("https://worker.test/internal/cron/trigger", {
        method: "GET",
        headers: { Authorization: `Bearer ${CRON_SECRET}` },
      }),
      { TOKEN_ENCRYPTION_KEY: CRON_SECRET },
    );
    expect(res.status).toBe(405);
  });

  it("returns 401 when Authorization header is missing or invalid", async () => {
    const store = createInMemoryWorkerStore();
    const worker = createWorkerHandler({ store });
    const env: WorkerEnv = { TOKEN_ENCRYPTION_KEY: CRON_SECRET };

    const resMissing = await worker.fetch(
      createRequest("https://worker.test/internal/cron/trigger", { method: "POST" }),
      env,
    );
    expect(resMissing.status).toBe(401);

    const resWrong = await worker.fetch(
      createRequest("https://worker.test/internal/cron/trigger", {
        method: "POST",
        headers: { Authorization: "Bearer wrong-secret" },
      }),
      env,
    );
    expect(resWrong.status).toBe(401);
  });

  it("returns 503 when D1 store is not configured", async () => {
    const worker = createWorkerHandler();

    const res = await worker.fetch(
      createRequest("https://worker.test/internal/cron/trigger", {
        method: "POST",
        headers: { Authorization: `Bearer ${CRON_SECRET}` },
      }),
      { TOKEN_ENCRYPTION_KEY: CRON_SECRET },
    );
    expect(res.status).toBe(503);
  });

  it("executes scheduled notifications when authorized with valid Bearer secret", async () => {
    const store = createInMemoryWorkerStore();
    const nowMs = Date.parse("2026-12-17T12:00:00.000Z");
    const sentMessages: WebPushDispatchMessage[] = [];
    const sendWebPush = vi.fn(async (msg: WebPushDispatchMessage) => {
      sentMessages.push(msg);
    });

    await store.upsertUser({
      userId: "42",
      feedToken: "feed-token-42",
      subscription: SAMPLE_SUBSCRIPTION,
      preferences: {
        gradeNotificationsEnabled: false,
        remindersEnabled: true,
        reminderWindowsHours: [6],
        calendarFeedEnabled: false,
      },
      courseColors: {},
      customEvents: [],
      deletedEventUids: [],
      encryptedCanvasToken: null,
      lastSeenAt: null,
      lastSeenActivityAt: null,
      updatedAt: new Date(nowMs).toISOString(),
    });

    const dueInThreeHours: CustomCalendarEvent = {
      id: "evt-1",
      courseId: 101,
      courseName: "Ingeniería de Software II",
      title: "Entrega de proyecto",
      date: new Date(nowMs + 3 * 60 * 60 * 1000).toISOString(),
      weightPercent: 15,
      updatedAt: new Date(nowMs).toISOString(),
      deletedAt: null,
    };
    await store.upsertCalendarEvents("42", [dueInThreeHours], new Date(nowMs).toISOString());

    const worker = createWorkerHandler({
      store,
      sendWebPush,
      now: () => nowMs,
    });

    const res = await worker.fetch(
      createRequest("https://worker.test/internal/cron/trigger", {
        method: "POST",
        headers: { Authorization: `Bearer ${CRON_SECRET}` },
      }),
      { TOKEN_ENCRYPTION_KEY: CRON_SECRET },
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; executedAt: string; durationMs: number };
    expect(body.ok).toBe(true);
    expect(body.executedAt).toBe("2026-12-17T12:00:00.000Z");
    expect(typeof body.durationMs).toBe("number");
    expect(sendWebPush).toHaveBeenCalledTimes(1);
    expect(sentMessages[0]?.payload.kind).toBe("due_reminder");
  });
});
