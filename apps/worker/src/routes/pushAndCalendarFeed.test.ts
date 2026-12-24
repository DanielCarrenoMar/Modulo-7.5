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
  endpoint: "https://fcm.googleapis.com/fcm/send/sub-1",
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
        assignmentNotificationsEnabled: false,
        fileNotificationsEnabled: false,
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
        assignmentNotificationsEnabled: false,
        fileNotificationsEnabled: false,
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

    expect(
      eventsPayload.customEvents.filter((item) => !item.deletedAt).map((item) => item.id),
    ).toEqual(["custom-keep-1"]);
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

  it("clears all custom events and deleted canvas event UIDs on DELETE /calendar/events without deleting the user", async () => {
    const store = createInMemoryWorkerStore();
    const worker = createWorkerHandler({
      fetchImpl: createCanvasFetchMock(),
      store,
      now: () => Date.parse("2026-11-26T12:00:00Z"),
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
            calendarFeedEnabled: true,
          },
          customEvents: [
            {
              id: "custom-wipe-1",
              title: "Parcial a borrar",
              date: "2026-12-12",
              weightPercent: 30,
              updatedAt: "2026-11-26T12:00:00.000Z",
            },
          ],
          deletedEventUids: ["assignment-9002@modulo7.ucab.edu.ve"],
        }),
      }),
      baseEnv,
    );

    const wipeRes = await worker.fetch(
      createRequest("https://worker.test/calendar/events", {
        method: "DELETE",
        headers: {
          Origin: "http://localhost:5173",
          Authorization: `Bearer ${TEST_PAT}`,
        },
      }),
      baseEnv,
    );
    expect(wipeRes.status).toBe(200);
    expect(await wipeRes.json()).toEqual({ ok: true, deleted: true });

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
    expect(await eventsRes.json()).toMatchObject({
      ok: true,
      synced: true,
      customEvents: [],
      deletedEventUids: [],
    });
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

  it("monitors favorite courses in scheduled cron for grades and grouped file updates, and cleans up on disable/401/410", async () => {
    const store = createInMemoryWorkerStore();
    const sentPushes: WebPushDispatchMessage[] = [];
    const tokenKey = btoa("0123456789abcdef0123456789abcdef");
    const envWithKey: WorkerEnv = {
      ...baseEnv,
      TOKEN_ENCRYPTION_KEY: tokenKey,
    };

    let currentNow = Date.parse("2026-12-16T12:00:00Z");
    let assignmentsFor101: Array<Record<string, unknown>> = [];
    let filesFor101: Array<Record<string, unknown>> = [
      {
        id: 500,
        folder_id: 1,
        display_name: "Programa.pdf",
        filename: "Programa.pdf",
        "content-type": "application/pdf",
        url: "https://modulo7.ucab.edu.ve/files/500/download",
        size: 1000,
        updated_at: "2026-12-01T10:00:00Z",
      },
    ];
    let canvasAuthValid = true;
    let pushStatusToThrow: number | null = null;

    const fetchImpl: typeof fetch = async (input) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (!canvasAuthValid) {
        return new Response("Unauthorized", { status: 401 });
      }
      if (url.endsWith("/api/v1/users/self/profile")) {
        return new Response(JSON.stringify({ id: 40123 }), { status: 200 });
      }
      if (url.includes("/api/v1/users/self/favorites/courses")) {
        return new Response(
          JSON.stringify([
            { id: 101, name: "Cálculo II", course_code: "MAT-201", workflow_state: "available" },
            { id: 102, name: "Física I", course_code: "FIS-101", workflow_state: "available" },
          ]),
          { status: 200 },
        );
      }
      if (url.includes("/api/v1/courses/101/assignments")) {
        return new Response(JSON.stringify(assignmentsFor101), { status: 200 });
      }
      if (url.includes("/api/v1/courses/102/assignments")) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (url.includes("/api/v1/courses/101/files")) {
        return new Response(JSON.stringify(filesFor101), { status: 200 });
      }
      if (url.includes("/api/v1/courses/102/files")) {
        return new Response("Forbidden", { status: 403 });
      }
      return new Response("Not Found", { status: 404 });
    };

    const sendWebPush = async (msg: WebPushDispatchMessage) => {
      if (pushStatusToThrow !== null) {
        const { WebPushDeliveryError } = await import("../services/webPush.ts");
        throw new WebPushDeliveryError(pushStatusToThrow);
      }
      sentPushes.push(msg);
    };

    const worker = createWorkerHandler({
      fetchImpl,
      store,
      sendWebPush,
      now: () => currentNow,
    });

    // 1. Subscribe with both grade and file notifications enabled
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
            fileNotificationsEnabled: true,
            remindersEnabled: false,
            reminderWindowsHours: [],
            calendarFeedEnabled: false,
          },
        }),
      }),
      envWithKey,
    );
    expect(subRes.status).toBe(200);
    const savedUser = await store.getUserById("40123");
    expect(savedUser?.encryptedCanvasToken).toMatch(/^v2:/);

    // 2. First cron run -> seeds grades (even when empty) and files without sending pushes
    await worker.scheduled({} as ScheduledController, envWithKey);
    expect(sentPushes).toHaveLength(0);
    const seededUser = await store.getUserById("40123");
    expect(seededUser?.gradesSeededAt).toBe("2026-12-16T12:00:00.000Z");
    expect(seededUser?.filesSeededAt).toBe("2026-12-16T12:00:00.000Z");

    // 3. Second cron run -> 1 new grade + 2 file updates in course 101 (grouped)
    currentNow = Date.parse("2026-12-16T12:15:00Z");
    assignmentsFor101 = [
      {
        id: 701,
        course_id: 101,
        name: "Parcial 1",
        points_possible: 20,
        submission: {
          id: 99,
          assignment_id: 701,
          score: 18,
          grade: "18",
          graded_at: "2026-12-16T12:10:00Z",
          submitted_at: "2026-12-15T12:00:00Z",
          workflow_state: "graded",
        },
      },
    ];
    filesFor101 = [
      {
        id: 500,
        folder_id: 1,
        display_name: "Programa.pdf",
        filename: "Programa.pdf",
        "content-type": "application/pdf",
        url: "https://modulo7.ucab.edu.ve/files/500/download",
        size: 1500,
        updated_at: "2026-12-16T12:10:00Z",
      },
      {
        id: 501,
        folder_id: 1,
        display_name: "Guía 2.pdf",
        filename: "Guía 2.pdf",
        "content-type": "application/pdf",
        url: "https://modulo7.ucab.edu.ve/files/501/download",
        size: 2048,
        updated_at: "2026-12-16T12:12:00Z",
      },
    ];

    await worker.scheduled({} as ScheduledController, envWithKey);
    expect(sentPushes).toHaveLength(2);
    expect(sentPushes[0]?.payload).toMatchObject({
      kind: "grade_update",
      title: "Calificación: Cálculo II",
      url: "/courses/101",
    });
    expect(sentPushes[1]?.payload).toMatchObject({
      kind: "file_update",
      title: "Archivos en Cálculo II",
      body: "1 archivo nuevo y 1 actualizado",
      url: "/courses/101",
    });

    // 4. Disabling both flags clears encryptedCanvasToken and states
    const patchRes = await worker.fetch(
      createRequest("https://worker.test/push/preferences", {
        method: "PATCH",
        headers: {
          Origin: "http://localhost:5173",
          Authorization: `Bearer ${TEST_PAT}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          gradeNotificationsEnabled: false,
          fileNotificationsEnabled: false,
        }),
      }),
      envWithKey,
    );
    expect(patchRes.status).toBe(200);
    const clearedUser = await store.getUserById("40123");
    expect(clearedUser?.encryptedCanvasToken).toBeNull();
    expect(clearedUser?.gradesSeededAt).toBeNull();
    expect(clearedUser?.filesSeededAt).toBeNull();
    expect(await store.getGradeStates("40123")).toHaveLength(0);
    expect(await store.getFileStates("40123")).toHaveLength(0);

    // 5. Re-enable, then 410 WebPush clears subscription, and 401 Canvas clears token
    await worker.fetch(
      createRequest("https://worker.test/push/preferences", {
        method: "PATCH",
        headers: {
          Origin: "http://localhost:5173",
          Authorization: `Bearer ${TEST_PAT}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          gradeNotificationsEnabled: true,
        }),
      }),
      envWithKey,
    );
    // Seed
    await worker.scheduled({} as ScheduledController, envWithKey);
    // Trigger 410 on next grade update
    assignmentsFor101 = [
      ...assignmentsFor101,
      {
        id: 702,
        course_id: 101,
        name: "Parcial 2",
        points_possible: 20,
        submission: {
          id: 100,
          assignment_id: 702,
          score: 19,
          grade: "19",
          graded_at: "2026-12-16T12:20:00Z",
          submitted_at: "2026-12-16T12:00:00Z",
          workflow_state: "graded",
        },
      },
    ];
    pushStatusToThrow = 410;
    await worker.scheduled({} as ScheduledController, envWithKey);
    expect((await store.getUserById("40123"))?.subscription).toBeNull();

    // Restore subscription, trigger 401 from Canvas
    pushStatusToThrow = null;
    const u = (await store.getUserById("40123"))!;
    await store.upsertUser({
      ...u,
      subscription: {
        endpoint: "https://push.example.test/sub-monitor",
        keys: { p256dh: "key", auth: "auth" },
      },
    });
    canvasAuthValid = false;
    await worker.scheduled({} as ScheduledController, envWithKey);
    expect((await store.getUserById("40123"))?.encryptedCanvasToken).toBeNull();
  });

  it("monitors favorite courses in scheduled cron for new and updated assignments, and cleans up on disable", async () => {
    const store = createInMemoryWorkerStore();
    const sentPushes: WebPushDispatchMessage[] = [];
    const encryptionKey = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";

    let canvasAssignments: Array<Record<string, unknown>> = [
      {
        id: 801,
        course_id: 101,
        name: "Taller 1",
        due_at: "2026-12-20T23:59:00Z",
        points_possible: 20,
        updated_at: "2026-12-16T10:00:00Z",
        published: true,
      },
    ];

    const tokenKey = btoa("0123456789abcdef0123456789abcdef");
    const envWithKey: WorkerEnv = {
      ...baseEnv,
      TOKEN_ENCRYPTION_KEY: tokenKey,
    };
    const currentNow = Date.parse("2026-12-16T12:00:00Z");

    const worker = createWorkerHandler({
      store,
      now: () => currentNow,
      sendWebPush: async (message) => {
        sentPushes.push(message);
      },
      fetchImpl: async (input) => {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        if (url.endsWith("/api/v1/users/self/profile")) {
          return new Response(JSON.stringify({ id: 40123, name: "Estudiante" }), { status: 200 });
        }
        if (url.includes("/api/v1/users/self/favorites/courses")) {
          return new Response(
            JSON.stringify([{ id: 101, name: "Cálculo II", workflow_state: "available" }]),
            { status: 200 },
          );
        }
        if (url.includes("/api/v1/courses/101/assignments")) {
          return new Response(JSON.stringify(canvasAssignments), { status: 200 });
        }
        return new Response("Not found", { status: 404 });
      },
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
            assignmentNotificationsEnabled: true,
            fileNotificationsEnabled: false,
            remindersEnabled: false,
            reminderWindowsHours: [24],
            calendarFeedEnabled: false,
          },
        }),
      }),
      envWithKey,
    );

    // 1. Initial cron seeds assignment_states without sending push
    await worker.scheduled({} as ScheduledController, envWithKey);
    expect(sentPushes).toHaveLength(0);
    const seededUser = await store.getUserById("40123");
    expect(seededUser?.assignmentsSeededAt).toBe("2026-12-16T12:00:00.000Z");
    expect(await store.getAssignmentStates("40123")).toHaveLength(1);

    // 2. New assignment appears on second cron -> sends push
    canvasAssignments = [
      ...canvasAssignments,
      {
        id: 802,
        course_id: 101,
        name: "Proyecto Final",
        due_at: "2026-12-28T23:59:00Z",
        points_possible: 30,
        updated_at: "2026-12-16T12:05:00Z",
        published: true,
      },
    ];
    await worker.scheduled({} as ScheduledController, envWithKey);
    expect(sentPushes).toHaveLength(1);
    expect(sentPushes[0]?.payload).toMatchObject({
      kind: "assignment_update",
      title: "Nueva tarea: Cálculo II",
      body: "Proyecto Final",
      url: "/courses/101/assignments/802",
    });

    // 3. Disabling clears token and assignment states
    const patchRes = await worker.fetch(
      createRequest("https://worker.test/push/preferences", {
        method: "PATCH",
        headers: {
          Origin: "http://localhost:5173",
          Authorization: `Bearer ${TEST_PAT}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          assignmentNotificationsEnabled: false,
        }),
      }),
      envWithKey,
    );
    expect(patchRes.status).toBe(200);
    const clearedUser = await store.getUserById("40123");
    expect(clearedUser?.encryptedCanvasToken).toBeNull();
    expect(clearedUser?.assignmentsSeededAt).toBeNull();
    expect(await store.getAssignmentStates("40123")).toHaveLength(0);
  });
});
