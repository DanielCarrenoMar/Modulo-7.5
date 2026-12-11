import { type CustomCalendarEvent, type WebPushSubscriptionPayload } from "@modulo7/shared";
import {
  fixtureAssignmentsByCourse,
  fixtureCourses,
  fixtureProfile,
  fixtureUserColors,
} from "@modulo7/shared/fixtures";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createWorkerHandler, type WebPushDispatchMessage, type WorkerEnv } from "../index.ts";
import { createRequest, createResponse } from "../test/http.ts";
import { createInMemoryWorkerStore } from "../test/mockStore.ts";

const TEST_PAT = "7042~ucabPushSecretToken987654";

const SAMPLE_SUBSCRIPTION: WebPushSubscriptionPayload = {
  endpoint: "https://push.example.test/subscriptions/sub-1",
  keys: {
    p256dh:
      "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM",
    auth: "tBHItJI5svbpez7KI4CCXg",
  },
};

function createCanvasFetchMock() {
  return vi.fn<typeof fetch>(async (input) => {
    const rawUrl = typeof input === "string" ? input : "url" in input ? input.url : input.href;
    const url = URL.parse(rawUrl);

    if (url?.pathname === "/api/v1/users/self/profile") {
      return createResponse(JSON.stringify(fixtureProfile), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    if (url?.pathname === "/api/v1/users/self/favorites/courses") {
      return createResponse(JSON.stringify(fixtureCourses.filter((course) => course.is_favorite)), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    if (url?.pathname === "/api/v1/users/self/colors") {
      return createResponse(JSON.stringify(fixtureUserColors), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    const assignmentsMatch = url?.pathname.match(/^\/api\/v1\/courses\/(\d+)\/assignments$/);
    if (assignmentsMatch) {
      const courseId = Number(assignmentsMatch[1]);
      return createResponse(JSON.stringify(fixtureAssignmentsByCourse[courseId] ?? []), {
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

describe("Push & calendar feed worker: push subscriptions, D1 encryption/deletion, dynamic .ics feed, and cron trigger", () => {
  const baseEnv: WorkerEnv = {
    ALLOWED_ORIGINS: "http://localhost:5173",
    VAPID_PUBLIC_KEY: "BTestPublicKey",
    VAPID_PRIVATE_KEY: "TestPrivateKey",
    VAPID_SUBJECT: "mailto:soporte@modulo7.ucab.edu.ve",
  };

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("registers user by userId without storing PAT on POST /push/subscribe and deletes user on DELETE /server-sync", async () => {
    const store = createInMemoryWorkerStore();
    const fetchImpl = createCanvasFetchMock();
    const worker = createWorkerHandler({
      fetchImpl,
      store,
      now: () => Date.parse("2026-11-26T12:00:00Z"),
    });

    const subscribeResponse = await worker.fetch(
      createRequest("https://worker.test/push/subscribe", {
        method: "POST",
        headers: {
          Origin: "http://localhost:5173",
          Authorization: `Bearer ${TEST_PAT}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          subscription: SAMPLE_SUBSCRIPTION,
          preferences: {
            gradeNotificationsEnabled: true,
            remindersEnabled: false,
            reminderWindowsHours: [],
            calendarFeedEnabled: true,
          },
        }),
      }),
      baseEnv,
    );

    expect(subscribeResponse.status).toBe(200);
    const subscribeBody = (await subscribeResponse.json()) as {
      ok: boolean;
      feedToken?: string | null;
    };
    expect(subscribeBody.ok).toBe(true);
    expect(typeof subscribeBody.feedToken).toBe("string");
    expect((subscribeBody.feedToken ?? "").length).toBeGreaterThanOrEqual(16);

    // Verify user is registered via public /server-sync seam
    const syncAfterSubscribe = await worker.fetch(
      createRequest("https://worker.test/server-sync", {
        method: "GET",
        headers: {
          Origin: "http://localhost:5173",
          Authorization: `Bearer ${TEST_PAT}`,
        },
      }),
      baseEnv,
    );
    expect(((await syncAfterSubscribe.json()) as { enabled: boolean }).enabled).toBe(true);

    // Disabling notifications and feed via PATCH keeps user record; DELETE /server-sync deletes user
    const disablePrefsResponse = await worker.fetch(
      createRequest("https://worker.test/push/preferences", {
        method: "PATCH",
        headers: {
          Origin: "http://localhost:5173",
          Authorization: `Bearer ${TEST_PAT}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          gradeNotificationsEnabled: false,
          remindersEnabled: false,
          reminderWindowsHours: [],
          calendarFeedEnabled: false,
        }),
      }),
      baseEnv,
    );

    expect(disablePrefsResponse.status).toBe(200);

    const syncAfterPatch = await worker.fetch(
      createRequest("https://worker.test/server-sync", {
        method: "GET",
        headers: {
          Origin: "http://localhost:5173",
          Authorization: `Bearer ${TEST_PAT}`,
        },
      }),
      baseEnv,
    );
    expect(((await syncAfterPatch.json()) as { enabled: boolean }).enabled).toBe(true);

    const disableServerSyncResponse = await worker.fetch(
      createRequest("https://worker.test/server-sync", {
        method: "DELETE",
        headers: {
          Origin: "http://localhost:5173",
          Authorization: `Bearer ${TEST_PAT}`,
        },
      }),
      baseEnv,
    );

    expect(disableServerSyncResponse.status).toBe(200);

    const syncAfterDelete = await worker.fetch(
      createRequest("https://worker.test/server-sync", {
        method: "GET",
        headers: {
          Origin: "http://localhost:5173",
          Authorization: `Bearer ${TEST_PAT}`,
        },
      }),
      baseEnv,
    );
    expect(((await syncAfterDelete.json()) as { enabled: boolean }).enabled).toBe(false);

    // Revoked feed token must return 404
    const feedAfterDisable = await worker.fetch(
      createRequest(`https://worker.test/calendar/${subscribeBody.feedToken}.ics`, {
        method: "GET",
      }),
      baseEnv,
    );
    expect(feedAfterDisable.status).toBe(404);
  });

  it("serves dynamic GET /calendar/:feedToken.ics with custom events, RFC 7986 COLOR, weightPercent, and 1-week cutoff", async () => {
    const store = createInMemoryWorkerStore();
    const nowMs = Date.parse("2026-11-26T12:00:00Z");
    const fetchImpl = createCanvasFetchMock();

    const worker = createWorkerHandler({
      fetchImpl,
      store,
      now: () => nowMs,
    });

    // 1. Enable calendar feed (opt-in)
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
            reminderWindowsHours: [],
            calendarFeedEnabled: true,
          },
        }),
      }),
      baseEnv,
    );
    expect(subscribeRes.status).toBe(200);
    const { feedToken } = (await subscribeRes.json()) as { feedToken: string };

    // 2. Sync local custom events (one valid with weightPercent, one older than 1 week) and course colors
    const customEvents: CustomCalendarEvent[] = [
      {
        id: "custom-proyecto-final",
        courseId: 101,
        courseName: "Ingeniería de Software II",
        title: "Proyecto Final (Plan IA)",
        date: "2027-01-15T23:59:00Z",
        weightPercent: 35,
        description: "Extraído del plan de evaluación",
      },
      {
        id: "custom-entrega-2",
        courseId: 102,
        courseName: "Sistemas Distribuidos",
        title: "Laboratorio Raft",
        date: "2026-12-08T23:59:00Z",
        weightPercent: 20,
      },
      {
        id: "custom-old-quiz",
        courseId: 102,
        courseName: "Sistemas Distribuidos",
        title: "Quiz IA vencido hace 9 días",
        date: "2026-11-17T12:00:00Z",
        weightPercent: 10,
      },
    ];

    const syncRes = await worker.fetch(
      createRequest("https://worker.test/calendar/events", {
        method: "PUT",
        headers: {
          Origin: "http://localhost:5173",
          Authorization: `Bearer ${TEST_PAT}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          customEvents,
          courseColors: {
            101: "#2A7F62",
            102: "#C25E00",
          },
        }),
      }),
      baseEnv,
    );
    expect(syncRes.status).toBe(200);

    // 3. Fetch the public subscribable .ics feed (no Authorization header needed)
    const feedRes = await worker.fetch(
      createRequest(`https://worker.test/calendar/${feedToken}.ics`, {
        method: "GET",
      }),
      baseEnv,
    );

    expect(feedRes.status).toBe(200);
    expect(feedRes.headers.get("Content-Type")).toContain("text/calendar");

    const ics = await feedRes.text();
    expect(ics).toContain("BEGIN:VCALENDAR");
    expect(ics).toContain("NAME:Modulo 7.5\r\n");
    expect(ics).toContain("X-WR-CALNAME:Modulo 7.5\r\n");
    expect(ics).toContain("END:VCALENDAR");
    // Includes synced custom events with weightPercent
    expect(ics).toContain("Proyecto Final (Plan IA)");
    expect(ics).toContain("35%");
    expect(ics).toContain("Laboratorio Raft");
    // Includes RFC 7986 COLOR mapped from Módulo 7 course colors
    expect(ics).toContain("COLOR:seagreen");
    expect(ics).toContain("COLOR:chocolate");
    // Excludes custom events older than 1 week
    expect(ics).not.toContain("Quiz IA vencido hace 9 días");
    // Never leaks PAT
    expect(ics).not.toContain(TEST_PAT);
  });

  it("cron trigger dispatches idempotent opt-in due reminders for custom events without storing or leaking PAT", async () => {
    const store = createInMemoryWorkerStore();
    const fetchImpl = createCanvasFetchMock();
    const dispatchedMessages: WebPushDispatchMessage[] = [];
    const sendWebPush = vi.fn<(message: WebPushDispatchMessage) => Promise<void>>(
      async (message) => {
        dispatchedMessages.push(message);
      },
    );
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    // 2026-12-04T22:00:00Z is ~6 hours before 2026-12-05T03:59:00Z
    const nowMs = Date.parse("2026-12-04T22:00:00Z");

    const worker = createWorkerHandler({
      fetchImpl,
      store,
      sendWebPush,
      now: () => nowMs,
    });

    await worker.fetch(
      createRequest("https://worker.test/push/subscribe", {
        method: "POST",
        headers: {
          Origin: "http://localhost:5173",
          Authorization: `Bearer ${TEST_PAT}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          subscription: SAMPLE_SUBSCRIPTION,
          preferences: {
            gradeNotificationsEnabled: false,
            remindersEnabled: true,
            reminderWindowsHours: [6],
            calendarFeedEnabled: false,
          },
          customEvents: [
            {
              id: "reminder-1",
              courseId: 101,
              courseName: "Ingeniería de Software II",
              title: "Entrega 1: Documento de Requisitos",
              date: "2026-12-05T03:59:00Z",
              weightPercent: 15,
            },
          ],
        }),
      }),
      baseEnv,
    );

    const fakeController = {
      cron: "*/15 * * * *",
      scheduledTime: nowMs,
      noRetry: () => {},
    } as ScheduledController;

    // First cron run: sends 6h reminder for custom event
    await worker.scheduled(fakeController, baseEnv);

    const reminderMessages = dispatchedMessages.filter(
      (msg) => msg.payload.kind === "due_reminder",
    );

    expect(reminderMessages).toHaveLength(1);
    expect(reminderMessages[0]?.payload.body).toContain("Entrega 1: Documento de Requisitos");

    // Second cron run with same data must be idempotent (0 new notifications)
    await worker.scheduled(fakeController, baseEnv);
    expect(dispatchedMessages).toHaveLength(1);

    // Ensure PAT never leaked into push payloads or console output
    const serializedMessages = JSON.stringify(dispatchedMessages);
    expect(serializedMessages).not.toContain(TEST_PAT);
    const allLogs = [...logSpy.mock.calls.flat(), ...errorSpy.mock.calls.flat()].join(" ");
    expect(allLogs).not.toContain(TEST_PAT);
  });

  it("sends Modulo7-PWA/1.0 User-Agent and distinguishes Canvas 401 from upstream 403/network errors", async () => {
    const store = createInMemoryWorkerStore();
    const observedHeaders: Headers[] = [];
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockImplementationOnce(async (_input, init) => {
        observedHeaders.push(new Headers(init?.headers));
        return createResponse(JSON.stringify({ errors: [{ message: "Invalid access token" }] }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        });
      })
      .mockImplementationOnce(async (_input, init) => {
        observedHeaders.push(new Headers(init?.headers));
        return createResponse("Forbidden", { status: 403 });
      })
      .mockImplementationOnce(async (_input, init) => {
        observedHeaders.push(new Headers(init?.headers));
        throw new Error("Upstream connection reset");
      });

    const worker = createWorkerHandler({ fetchImpl, store });
    const makePatchRequest = () =>
      createRequest("https://worker.test/push/preferences", {
        method: "PATCH",
        headers: {
          Origin: "http://localhost:5173",
          Authorization: `Bearer ${TEST_PAT}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          gradeNotificationsEnabled: true,
          remindersEnabled: true,
          reminderWindowsHours: [24],
          calendarFeedEnabled: false,
        }),
      });

    const unauthorizedRes = await worker.fetch(makePatchRequest(), baseEnv);
    expect(unauthorizedRes.status).toBe(401);
    expect(await unauthorizedRes.json()).toEqual({ error: "Invalid Canvas token" });

    const forbiddenRes = await worker.fetch(makePatchRequest(), baseEnv);
    expect(forbiddenRes.status).toBe(502);
    expect(await forbiddenRes.json()).toEqual({
      error: "Upstream Canvas request failed",
      upstreamStatus: 403,
    });

    const networkErrorRes = await worker.fetch(makePatchRequest(), baseEnv);
    expect(networkErrorRes.status).toBe(502);
    expect(await networkErrorRes.json()).toEqual({
      error: "Upstream Canvas request failed",
    });

    for (const headers of observedHeaders) {
      expect(headers.get("User-Agent")).toBe("Modulo7-PWA/1.0");
      expect(headers.get("Authorization")).toBe(`Bearer ${TEST_PAT}`);
      expect(headers.get("Accept")).toBe("application/json");
    }
  });

  it("returns stored preferences and feedToken on GET /push/preferences and defaults when user is absent", async () => {
    const store = createInMemoryWorkerStore();
    const fetchImpl = createCanvasFetchMock();
    const worker = createWorkerHandler({ fetchImpl, store });

    const initialRes = await worker.fetch(
      createRequest("https://worker.test/push/preferences", {
        method: "GET",
        headers: {
          Origin: "http://localhost:5173",
          Authorization: `Bearer ${TEST_PAT}`,
        },
      }),
      baseEnv,
    );
    expect(initialRes.status).toBe(200);
    expect(await initialRes.json()).toEqual({
      ok: true,
      enabled: false,
      subscribed: false,
      feedToken: null,
      preferences: {
        gradeNotificationsEnabled: false,
        remindersEnabled: false,
        reminderWindowsHours: [168, 72, 24],
        calendarFeedEnabled: false,
        messageNotificationsEnabled: false,
      },
    });

    const subRes = await worker.fetch(
      createRequest("https://worker.test/push/subscribe", {
        method: "POST",
        headers: {
          Origin: "http://localhost:5173",
          Authorization: `Bearer ${TEST_PAT}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          subscription: SAMPLE_SUBSCRIPTION,
          preferences: {
            gradeNotificationsEnabled: true,
            remindersEnabled: false,
            reminderWindowsHours: [6],
            calendarFeedEnabled: true,
          },
        }),
      }),
      baseEnv,
    );
    const { feedToken } = (await subRes.json()) as { feedToken: string };

    const syncedRes = await worker.fetch(
      createRequest("https://worker.test/push/preferences", {
        method: "GET",
        headers: {
          Origin: "http://localhost:5173",
          Authorization: `Bearer ${TEST_PAT}`,
        },
      }),
      baseEnv,
    );
    expect(syncedRes.status).toBe(200);
    expect(await syncedRes.json()).toEqual({
      ok: true,
      enabled: true,
      subscribed: true,
      feedToken,
      preferences: {
        gradeNotificationsEnabled: true,
        remindersEnabled: false,
        reminderWindowsHours: [6],
        calendarFeedEnabled: true,
        messageNotificationsEnabled: false,
      },
    });
  });

  it("supports GET /server-sync, GET /calendar/events, and merges deletedEventUids without overwriting on PUT /calendar/events", async () => {
    const store = createInMemoryWorkerStore();
    const fetchImpl = createCanvasFetchMock();
    const worker = createWorkerHandler({
      fetchImpl,
      store,
      now: () => Date.parse("2026-11-26T12:00:00Z"),
    });

    const beforeStatus = await worker.fetch(
      createRequest("https://worker.test/server-sync", {
        method: "GET",
        headers: {
          Origin: "http://localhost:5173",
          Authorization: `Bearer ${TEST_PAT}`,
        },
      }),
      baseEnv,
    );
    expect(beforeStatus.status).toBe(200);
    expect(await beforeStatus.json()).toMatchObject({
      ok: true,
      enabled: false,
      stats: {
        deletedEventUidsCount: 0,
        customEventsCount: 0,
        gradeStatesCount: 0,
        sentRemindersCount: 0,
      },
    });

    const beforeEvents = await worker.fetch(
      createRequest("https://worker.test/calendar/events", {
        method: "GET",
        headers: {
          Origin: "http://localhost:5173",
          Authorization: `Bearer ${TEST_PAT}`,
        },
      }),
      baseEnv,
    );
    expect(beforeEvents.status).toBe(200);
    expect(await beforeEvents.json()).toEqual({
      ok: true,
      synced: false,
      deletedEventUids: [],
      customEvents: [],
      lastSeenActivityAt: null,
    });

    const initialCustomEvent: CustomCalendarEvent = {
      id: "custom-remote-1",
      courseId: 101,
      courseName: "Ingeniería de Software II",
      title: "Parcial I (IA)",
      date: "2026-12-01T18:00:00Z",
      weightPercent: 20,
    };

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
            reminderWindowsHours: [168, 72, 24],
            calendarFeedEnabled: false,
          },
          deletedEventUids: ["assignment-101@modulo7.ucab.edu.ve"],
          customEvents: [initialCustomEvent],
        }),
      }),
      baseEnv,
    );

    const incomingCustomEvent: CustomCalendarEvent = {
      id: "custom-local-2",
      courseId: 102,
      courseName: "Sistemas Distribuidos",
      title: "Quiz II (IA)",
      date: "2026-12-02T18:00:00Z",
      weightPercent: 15,
    };

    const mergeRes = await worker.fetch(
      createRequest("https://worker.test/calendar/events", {
        method: "PUT",
        headers: {
          Origin: "http://localhost:5173",
          Authorization: `Bearer ${TEST_PAT}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          deletedEventUids: ["assignment-202@modulo7.ucab.edu.ve"],
          customEvents: [incomingCustomEvent],
        }),
      }),
      baseEnv,
    );
    expect(mergeRes.status).toBe(200);
    const expectedInitial = {
      ...initialCustomEvent,
      updatedAt: "2026-11-26T12:00:00.000Z",
      deletedAt: null,
    };
    const expectedIncoming = {
      ...incomingCustomEvent,
      updatedAt: "2026-11-26T12:00:00.000Z",
      deletedAt: null,
    };
    expect(await mergeRes.json()).toEqual({
      ok: true,
      deletedEventUids: [
        "assignment-101@modulo7.ucab.edu.ve",
        "assignment-202@modulo7.ucab.edu.ve",
      ],
      customEvents: [expectedInitial, expectedIncoming],
    });

    const emptyPutRes = await worker.fetch(
      createRequest("https://worker.test/calendar/events", {
        method: "PUT",
        headers: {
          Origin: "http://localhost:5173",
          Authorization: `Bearer ${TEST_PAT}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          customEvents: [],
        }),
      }),
      baseEnv,
    );
    expect(emptyPutRes.status).toBe(200);
    expect(await emptyPutRes.json()).toEqual({
      ok: true,
      deletedEventUids: [
        "assignment-101@modulo7.ucab.edu.ve",
        "assignment-202@modulo7.ucab.edu.ve",
      ],
      customEvents: [expectedInitial, expectedIncoming],
    });

    const afterEvents = await worker.fetch(
      createRequest("https://worker.test/calendar/events", {
        method: "GET",
        headers: {
          Origin: "http://localhost:5173",
          Authorization: `Bearer ${TEST_PAT}`,
        },
      }),
      baseEnv,
    );
    expect(afterEvents.status).toBe(200);
    expect(await afterEvents.json()).toEqual({
      ok: true,
      synced: true,
      deletedEventUids: [
        "assignment-101@modulo7.ucab.edu.ve",
        "assignment-202@modulo7.ucab.edu.ve",
      ],
      customEvents: [expectedInitial, expectedIncoming],
      lastSeenActivityAt: null,
    });

    const afterStatus = await worker.fetch(
      createRequest("https://worker.test/server-sync", {
        method: "GET",
        headers: {
          Origin: "http://localhost:5173",
          Authorization: `Bearer ${TEST_PAT}`,
        },
      }),
      baseEnv,
    );
    expect(afterStatus.status).toBe(200);
    expect(await afterStatus.json()).toMatchObject({
      ok: true,
      enabled: true,
      stats: {
        deletedEventUidsCount: 2,
        customEventsCount: 2,
      },
    });
  });

  it("supports HEAD /calendar/:feedToken.ics and GET /calendar/:feedToken.ics without Canvas upstream dependency", async () => {
    const store = createInMemoryWorkerStore();
    const worker = createWorkerHandler({
      fetchImpl: createCanvasFetchMock(),
      store,
      now: () => Date.parse("2026-11-26T12:00:00Z"),
    });

    const subscribeResponse = await worker.fetch(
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
            reminderWindowsHours: [],
            calendarFeedEnabled: true,
          },
        }),
      }),
      baseEnv,
    );
    const { feedToken } = (await subscribeResponse.json()) as { feedToken: string };

    const headResponse = await worker.fetch(
      createRequest(`https://worker.test/calendar/${feedToken}.ics`, { method: "HEAD" }),
      baseEnv,
    );
    expect(headResponse.status).toBe(200);
    expect(headResponse.headers.get("Content-Type")).toBe("text/calendar; charset=utf-8");
    expect(headResponse.headers.get("Cache-Control")).toBe("private, max-age=300");
    expect(await headResponse.text()).toBe("");

    const getResponse = await worker.fetch(
      createRequest(`https://worker.test/calendar/${feedToken}.ics`, { method: "GET" }),
      baseEnv,
    );
    expect(getResponse.status).toBe(200);
  });

  it("removes custom event items from customEvents on DELETE without adding custom UIDs to deletedEventUids", async () => {
    const store = createInMemoryWorkerStore();
    const worker = createWorkerHandler({
      fetchImpl: createCanvasFetchMock(),
      store,
      now: () => Date.parse("2026-11-26T12:00:00Z"),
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
            reminderWindowsHours: [],
            calendarFeedEnabled: true,
          },
          customEvents: [
            {
              id: "custom-keep-1",
              courseId: 101,
              courseName: "Ingeniería de Software II",
              title: "Evaluación IA Conservada",
              date: "2027-01-20T23:59:00Z",
              weightPercent: 20,
            },
            {
              id: "custom-delete-2",
              courseId: 101,
              courseName: "Ingeniería de Software II",
              title: "Evaluación IA Eliminable",
              date: "2027-01-25T23:59:00Z",
              weightPercent: 15,
            },
          ],
          deletedEventUids: [
            "assignment-9002@modulo7.ucab.edu.ve",
            "custom-event-custom-legacy@modulo7.ucab.edu.ve",
          ],
        }),
      }),
      baseEnv,
    );
    expect(subscribeRes.status).toBe(200);
    const { feedToken } = (await subscribeRes.json()) as { feedToken: string };

    // Deleting a custom event removes it from customEvents and never stores its UID in deletedEventUids
    const deleteCustomRes = await worker.fetch(
      createRequest(
        "https://worker.test/calendar/events/custom-event-custom-delete-2%40modulo7.ucab.edu.ve",
        {
          method: "DELETE",
          headers: {
            Origin: "http://localhost:5173",
            Authorization: `Bearer ${TEST_PAT}`,
          },
        },
      ),
      baseEnv,
    );
    expect(deleteCustomRes.status).toBe(200);

    const eventsRes = await worker.fetch(
      createRequest("https://worker.test/calendar/events", {
        method: "GET",
        headers: {
          Origin: "http://localhost:5173",
          Authorization: `Bearer ${TEST_PAT}`,
        },
      }),
      baseEnv,
    );
    expect(eventsRes.status).toBe(200);
    const eventsPayload = (await eventsRes.json()) as {
      deletedEventUids: string[];
      customEvents: CustomCalendarEvent[];
    };

    expect(eventsPayload.customEvents.filter((item) => !item.deletedAt).map((item) => item.id)).toEqual([
      "custom-keep-1",
    ]);
    const tombstone = eventsPayload.customEvents.find((item) => item.id === "custom-delete-2");
    expect(tombstone?.deletedAt).toBe("2026-11-26T12:00:00.000Z");
    expect(eventsPayload.deletedEventUids).toEqual(["assignment-9002@modulo7.ucab.edu.ve"]);

    // Verify ICS feed reflects the removal of the custom event and keeps the other custom event
    const feedRes = await worker.fetch(
      createRequest(`https://worker.test/calendar/${feedToken}.ics`, { method: "GET" }),
      baseEnv,
    );
    const ics = await feedRes.text();
    expect(ics).toContain("Evaluación IA Conservada");
    expect(ics).not.toContain("Evaluación IA Eliminable");
    expect(ics).not.toContain("Parcial 1 (Supervisado)");
  });

  it("keeps the newer custom event by updatedAt/deletedAt on PUT /calendar/events", async () => {
    const store = createInMemoryWorkerStore();
    let currentNow = Date.parse("2026-11-26T12:00:00Z");
    const worker = createWorkerHandler({
      fetchImpl: createCanvasFetchMock(),
      store,
      now: () => currentNow,
    });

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
            reminderWindowsHours: [],
            calendarFeedEnabled: false,
          },
          customEvents: [
            {
              id: "custom-lww-1",
              title: "Versión 2 (Más nueva)",
              date: "2026-12-10",
              weightPercent: 25,
              updatedAt: "2026-11-26T15:00:00.000Z",
            },
          ],
        }),
      }),
      baseEnv,
    );

    // Older PUT must not overwrite newer stored version
    const stalePutRes = await worker.fetch(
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
              id: "custom-lww-1",
              title: "Versión 1 (Vieja)",
              date: "2026-12-09",
              weightPercent: 10,
              updatedAt: "2026-11-26T10:00:00.000Z",
            },
          ],
        }),
      }),
      baseEnv,
    );
    expect(stalePutRes.status).toBe(200);
    const stalePayload = (await stalePutRes.json()) as { customEvents: CustomCalendarEvent[] };
    expect(stalePayload.customEvents[0]?.title).toBe("Versión 2 (Más nueva)");

    // Newer PUT overwrites older stored version
    currentNow = Date.parse("2026-11-26T16:00:00Z");
    const newerPutRes = await worker.fetch(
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
              id: "custom-lww-1",
              title: "Versión 3 (Actualizada)",
              date: "2026-12-12",
              weightPercent: 30,
              updatedAt: "2026-11-26T16:00:00.000Z",
            },
          ],
        }),
      }),
      baseEnv,
    );
    expect(newerPutRes.status).toBe(200);
    const newerPayload = (await newerPutRes.json()) as { customEvents: CustomCalendarEvent[] };
    expect(newerPayload.customEvents[0]?.title).toBe("Versión 3 (Actualizada)");
  });
});
