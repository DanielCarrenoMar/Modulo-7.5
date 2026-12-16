import { parseCanvasLinkHeader } from "@modulo7/shared";
import { fixtureCourses } from "@modulo7/shared/fixtures";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createWorkerHandler, type WorkerEnv } from "./index.ts";
import { createHeaders, createRequest, createResponse } from "./test/http.ts";
import { createInMemoryWorkerStore } from "./test/mockStore.ts";

function extractRequestUrl(input: Parameters<typeof fetch>[0] | undefined): string {
  if (!input) {
    return "";
  }
  if (typeof input === "string") {
    return input;
  }
  if ("url" in input) {
    return input.url;
  }
  return input.href;
}

function extractRequestMethod(
  input: Parameters<typeof fetch>[0] | undefined,
  init: Parameters<typeof fetch>[1] | undefined,
): string | undefined {
  if (init?.method) {
    return init.method;
  }
  if (input && typeof input !== "string" && "method" in input) {
    return input.method;
  }
  return undefined;
}

function extractRequestHeaders(
  input: Parameters<typeof fetch>[0] | undefined,
  init: Parameters<typeof fetch>[1] | undefined,
): Headers {
  if (init?.headers) {
    return createHeaders(init.headers);
  }
  if (input && typeof input !== "string" && "headers" in input) {
    return createHeaders(input.headers);
  }
  return createHeaders();
}

describe("worker Canvas API proxy and write-method allowlist", () => {
  const env: WorkerEnv = {
    ALLOWED_ORIGINS: "http://localhost:5173",
  };

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("forwards GET /canvas/api/v1/* with query params, Authorization header, and Link header", async () => {
    const linkHeader = [
      '<https://modulo7.ucab.edu.ve/api/v1/courses?page=1&per_page=50>; rel="current"',
      '<https://modulo7.ucab.edu.ve/api/v1/courses?page=2&per_page=50>; rel="next"',
    ].join(", ");

    const fetchImpl = vi.fn<typeof fetch>(async () =>
      createResponse(JSON.stringify(fixtureCourses), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          Link: linkHeader,
        },
      }),
    );

    const worker = createWorkerHandler({ fetchImpl });
    const response = await worker.fetch(
      createRequest(
        "https://worker.test/canvas/api/v1/courses?enrollment_state=active&include[]=term&include[]=favorites",
        {
          method: "GET",
          headers: {
            Origin: "http://localhost:5173",
            Authorization: "Bearer pat-ucab-secret-123",
          },
        },
      ),
      env,
    );

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const call = fetchImpl.mock.calls[0];
    if (!call) {
      throw Error("Expected fetchImpl call");
    }
    const [upstreamInput, upstreamInit] = call;
    const upstreamUrl = URL.parse(extractRequestUrl(upstreamInput));
    expect(upstreamUrl?.origin).toBe("https://modulo7.ucab.edu.ve");
    expect(upstreamUrl?.pathname).toBe("/api/v1/courses");
    expect(upstreamUrl?.searchParams.get("enrollment_state")).toBe("active");
    expect(upstreamUrl?.searchParams.getAll("include[]")).toEqual(["term", "favorites"]);

    const upstreamHeaders = extractRequestHeaders(upstreamInput, upstreamInit);
    expect(upstreamHeaders.get("Authorization")).toBe("Bearer pat-ucab-secret-123");
    expect(upstreamHeaders.get("User-Agent")).toBe("Modulo7-PWA/1.0");

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual(fixtureCourses);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("http://localhost:5173");
    expect(response.headers.get("Access-Control-Expose-Headers")).toContain("Link");

    const parsedLinks = parseCanvasLinkHeader(response.headers.get("Link"));
    expect(parsedLinks.current).toContain("page=1&per_page=50");
    expect(parsedLinks.next).toContain("page=2&per_page=50");
  });

  it("respects custom CANVAS_ORIGIN and preserves upstream error statuses with CORS headers", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      createResponse(JSON.stringify({ errors: [{ message: "Invalid access token." }] }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const worker = createWorkerHandler({ fetchImpl });
    const response = await worker.fetch(
      createRequest("https://worker.test/canvas/api/v1/users/self/profile", {
        headers: {
          Origin: "http://localhost:5173",
          Authorization: "Bearer bad-token-xyz",
        },
      }),
      {
        ALLOWED_ORIGINS: "http://localhost:5173",
        CANVAS_ORIGIN: "https://canvas-staging.ucab.edu.ve",
      },
    );

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const upstreamInput = fetchImpl.mock.calls[0]?.[0];
    const upstreamUrl = URL.parse(extractRequestUrl(upstreamInput));
    expect(upstreamUrl?.origin).toBe("https://canvas-staging.ucab.edu.ve");
    expect(upstreamUrl?.pathname).toBe("/api/v1/users/self/profile");

    expect(response.status).toBe(401);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("http://localhost:5173");
    const bodyText = await response.text();
    expect(bodyText).not.toContain("bad-token-xyz");
  });

  it("allows POST and DELETE only on numeric favorite course endpoints", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      createResponse(JSON.stringify({ id: 101, is_favorite: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const worker = createWorkerHandler({ fetchImpl });

    for (const method of ["POST", "DELETE"] as const) {
      const response = await worker.fetch(
        createRequest("https://worker.test/canvas/api/v1/users/self/favorites/courses/101", {
          method,
          headers: {
            Origin: "http://localhost:5173",
            Authorization: "Bearer pat-fav-token",
          },
        }),
        env,
      );

      expect(response.status).toBe(200);
      expect(response.headers.get("Access-Control-Allow-Origin")).toBe("http://localhost:5173");
    }

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const firstCall = fetchImpl.mock.calls[0];
    const secondCall = fetchImpl.mock.calls[1];
    expect(extractRequestMethod(firstCall?.[0], firstCall?.[1])).toBe("POST");
    expect(extractRequestMethod(secondCall?.[0], secondCall?.[1])).toBe("DELETE");
  });

  it("returns 405 without calling upstream for non-numeric favorite IDs, PUT/PATCH, or other write paths", async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const worker = createWorkerHandler({ fetchImpl });

    const disallowedRequests: Array<{ method: string; path: string }> = [
      { method: "POST", path: "/canvas/api/v1/users/self/favorites/courses/abc" },
      { method: "DELETE", path: "/canvas/api/v1/users/self/favorites/courses/-5" },
      { method: "POST", path: "/canvas/api/v1/users/self/favorites/courses/12.3" },
      { method: "POST", path: "/canvas/api/v1/users/self/favorites/courses/101/extra" },
      {
        method: "DELETE",
        path: "/canvas/api/v1/users/self/favorites/courses/101/../../assignments",
      },
      { method: "PUT", path: "/canvas/api/v1/users/self/favorites/courses/101" },
      { method: "PATCH", path: "/canvas/api/v1/users/self/favorites/courses/101" },
      { method: "POST", path: "/canvas/api/v1/courses/101/assignments" },
      { method: "POST", path: "/canvas/api/v1/courses/101/assignments/9001/submissions/999/files" },
      { method: "PUT", path: "/canvas/api/v1/courses/101/discussion_topics" },
      { method: "PUT", path: "/canvas/api/v1/users/self/colors/course_abc" },
      { method: "POST", path: "/canvas/api/v1/users/self/colors/course_4098" },
      { method: "DELETE", path: "/canvas/api/v1/users/self/colors/course_4098" },
      { method: "PATCH", path: "/canvas/api/v1/courses/101" },
      { method: "DELETE", path: "/canvas/api/v1/courses/101/files/8001" },
    ];

    for (const item of disallowedRequests) {
      const response = await worker.fetch(
        createRequest(`https://worker.test${item.path}`, {
          method: item.method,
          headers: {
            Origin: "http://localhost:5173",
            Authorization: "Bearer pat-token",
          },
        }),
        env,
      );

      expect(response.status).toBe(405);
      expect(response.headers.get("Access-Control-Allow-Origin")).toBe("http://localhost:5173");
    }

    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("never leaks Authorization tokens in error responses or console logs when upstream fails", async () => {
    const secretToken = "pat-super-secret-leak-check-999";
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const fetchImpl = vi.fn<typeof fetch>(async () => {
      throw Error(`Upstream failure with Bearer ${secretToken}`);
    });

    const worker = createWorkerHandler({ fetchImpl });
    const response = await worker.fetch(
      createRequest("https://worker.test/canvas/api/v1/courses", {
        headers: {
          Origin: "http://localhost:5173",
          Authorization: `Bearer ${secretToken}`,
        },
      }),
      env,
    );

    expect(response.status).toBeGreaterThanOrEqual(500);
    const bodyText = await response.text();
    expect(bodyText).not.toContain(secretToken);

    const allLogged = [
      ...logSpy.mock.calls.flat(),
      ...warnSpy.mock.calls.flat(),
      ...errorSpy.mock.calls.flat(),
    ]
      .map((entry) => String(entry))
      .join(" ");
    expect(allLogged).not.toContain(secretToken);
  });

  it.each([
    {
      label: "course users",
      path: "/canvas/api/v1/courses/101/users",
      upstreamBody: [
        { id: 1001, name: "Ana App" },
        { id: 1002, name: "Luis Canvas" },
      ],
      upstreamHeaders: {
        "Content-Type": "application/json",
        Link: '<https://modulo7.ucab.edu.ve/api/v1/courses/101/users?page=2>; rel="next"',
      },
      expectedBody: [
        { id: 1001, name: "Ana App", registered_in_app: true },
        { id: 1002, name: "Luis Canvas", registered_in_app: false },
      ],
      expectedLinkFragment: "page=2",
    },
    {
      label: "chat recipients",
      path: "/canvas/api/v1/search/recipients",
      upstreamBody: [
        { id: 1001, name: "Ana App", type: "user" },
        { id: "1003", name: "Pedro Outside", type: "user" },
        { id: "course_101", name: "Cálculo I", type: "context" },
      ],
      upstreamHeaders: { "Content-Type": "application/json" },
      expectedBody: [
        { id: 1001, name: "Ana App", type: "user", registered_in_app: true },
        { id: "1003", name: "Pedro Outside", type: "user", registered_in_app: false },
        { id: "course_101", name: "Cálculo I", type: "context" },
      ],
      expectedLinkFragment: null,
    },
    {
      label: "conversations list",
      path: "/canvas/api/v1/conversations",
      upstreamBody: [
        {
          id: 501,
          subject: "Duda",
          workflow_state: "read",
          participants: [
            { id: 1001, name: "Ana App" },
            { id: 1002, name: "Luis Canvas" },
          ],
        },
      ],
      upstreamHeaders: { "Content-Type": "application/json" },
      expectedBody: [
        {
          id: 501,
          subject: "Duda",
          workflow_state: "read",
          participants: [
            { id: 1001, name: "Ana App", registered_in_app: true },
            { id: 1002, name: "Luis Canvas", registered_in_app: false },
          ],
        },
      ],
      expectedLinkFragment: null,
    },
    {
      label: "conversation detail",
      path: "/canvas/api/v1/conversations/501",
      upstreamBody: {
        id: 501,
        workflow_state: "read",
        participants: [{ id: 1001, name: "Ana App" }],
      },
      upstreamHeaders: { "Content-Type": "application/json" },
      expectedBody: {
        id: 501,
        workflow_state: "read",
        participants: [{ id: 1001, name: "Ana App", registered_in_app: true }],
      },
      expectedLinkFragment: null,
    },
    {
      label: "user profile",
      path: "/canvas/api/v1/users/self/profile",
      upstreamBody: { id: 1001, name: "Ana App" },
      upstreamHeaders: { "Content-Type": "application/json" },
      expectedBody: {
        id: 1001,
        name: "Ana App",
        registered_in_app: true,
      },
      expectedLinkFragment: null,
    },
  ])(
    "enriches $label with registered_in_app from D1",
    async ({ path, upstreamBody, upstreamHeaders, expectedBody, expectedLinkFragment }) => {
      const store = createInMemoryWorkerStore();
      await store.upsertUser({
        userId: "1001",
        subscription: null,
        preferences: {
          gradeNotificationsEnabled: false,
          remindersEnabled: false,
          reminderWindowsHours: [168, 72, 24],
          calendarFeedEnabled: false,
        },
        feedToken: null,
        courseColors: {},
        customEvents: [],
        deletedEventUids: [],
        lastSeenAt: null,
        lastSeenActivityAt: null,
        updatedAt: "2026-01-01T00:00:00.000Z",
      });

      const fetchImpl = vi.fn<typeof fetch>(async () =>
        createResponse(JSON.stringify(upstreamBody), {
          status: 200,
          headers: upstreamHeaders as Record<string, string>,
        }),
      );

      const worker = createWorkerHandler({ fetchImpl, store });
      const res = await worker.fetch(
        createRequest(`https://worker.test${path}`, {
          headers: {
            Origin: "http://localhost:5173",
            Authorization: "Bearer pat-123",
          },
        }),
        env,
      );

      expect(res.status).toBe(200);
      const linkHeader = res.headers.get("Link");
      expect(
        expectedLinkFragment === null
          ? linkHeader === null
          : (linkHeader?.includes(expectedLinkFragment) ?? false),
      ).toBe(true);
      await expect(res.json()).resolves.toEqual(expectedBody);
    },
  );

  it("defaults registered_in_app to false when D1 store is not configured", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      createResponse(JSON.stringify([{ id: 1001, name: "Ana App" }]), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const worker = createWorkerHandler({ fetchImpl });
    const response = await worker.fetch(
      createRequest("https://worker.test/canvas/api/v1/courses/101/users", {
        headers: {
          Origin: "http://localhost:5173",
          Authorization: "Bearer pat-123",
        },
      }),
      env,
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual([
      { id: 1001, name: "Ana App", registered_in_app: false },
    ]);
  });

  it("dispatches chat_message push notifications to subscribed recipients on POST add_message", async () => {
    const store = createInMemoryWorkerStore();
    await store.upsertUser({
      userId: "2002",
      subscription: {
        endpoint: "https://push.example/2002",
        keys: { p256dh: "key-2002", auth: "auth-2002" },
      },
      preferences: {
        gradeNotificationsEnabled: false,
        remindersEnabled: false,
        reminderWindowsHours: [24],
        calendarFeedEnabled: false,
        messageNotificationsEnabled: true,
      },
      feedToken: null,
      courseColors: {},
      customEvents: [],
      deletedEventUids: [],
      lastSeenAt: null,
      lastSeenActivityAt: null,
      updatedAt: "2026-12-06T00:00:00Z",
    });
    await store.upsertUser({
      userId: "2003",
      subscription: {
        endpoint: "https://push.example/2003",
        keys: { p256dh: "key-2003", auth: "auth-2003" },
      },
      preferences: {
        gradeNotificationsEnabled: false,
        remindersEnabled: false,
        reminderWindowsHours: [24],
        calendarFeedEnabled: false,
        messageNotificationsEnabled: false,
      },
      feedToken: null,
      courseColors: {},
      customEvents: [],
      deletedEventUids: [],
      lastSeenAt: null,
      lastSeenActivityAt: null,
      updatedAt: "2026-12-06T00:00:00Z",
    });

    const sendWebPush = vi.fn<
      (msg: { subscription: unknown; payload: { body: string } }) => Promise<void>
    >(async () => {});
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      createResponse(
        JSON.stringify({
          id: 888,
          workflow_state: "read",
          participants: [
            { id: 2001, name: "Carlos Remitente" },
            { id: 2002, name: "Ana Receptora" },
            { id: 2003, name: "Luis Silenciado" },
          ],
          messages: [
            {
              id: 999,
              created_at: "2026-12-06T12:00:00Z",
              body: "Hola Ana, ¿revisaste el proyecto?",
              author_id: 2001,
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const worker = createWorkerHandler({ fetchImpl, store, sendWebPush });
    const response = await worker.fetch(
      createRequest("https://worker.test/canvas/api/v1/conversations/888/add_message", {
        method: "POST",
        headers: {
          Origin: "http://localhost:5173",
          Authorization: "Bearer pat-2001",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ body: "Hola Ana, ¿revisaste el proyecto?" }),
      }),
      env,
    );

    expect(response.status).toBe(200);
    expect(sendWebPush).toHaveBeenCalledTimes(1);
    expect(sendWebPush).toHaveBeenCalledWith({
      subscription: {
        endpoint: "https://push.example/2002",
        keys: { p256dh: "key-2002", auth: "auth-2002" },
      },
      payload: {
        kind: "chat_message",
        title: "Nuevo mensaje de Carlos Remitente",
        body: "Hola Ana, ¿revisaste el proyecto?",
        tag: "chat-conversation-888",
        url: "/chat/888",
        data: { conversationId: 888 },
      },
    });
  });

  it("forwards Retry-After, X-Rate-Limit-Remaining, and X-Request-Cost from Canvas", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      createResponse(JSON.stringify({ errors: [{ message: "Rate limit exceeded" }] }), {
        status: 429,
        headers: {
          "Content-Type": "application/json",
          "Retry-After": "2",
          "X-Rate-Limit-Remaining": "0",
          "X-Request-Cost": "1.5",
        },
      }),
    );

    const worker = createWorkerHandler({ fetchImpl });
    const response = await worker.fetch(
      createRequest("https://worker.test/canvas/api/v1/courses/3625/files", {
        method: "GET",
        headers: {
          Origin: "http://localhost:5173",
          Authorization: "Bearer pat-ucab-secret-123",
        },
      }),
      env,
    );

    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("2");
    expect(response.headers.get("X-Rate-Limit-Remaining")).toBe("0");
    expect(response.headers.get("X-Request-Cost")).toBe("1.5");
  });

  it("allows POST /canvas/api/v1/users/self/files for conversation attachment preflight and strips reply blocks from push preview", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith("/users/self/files")) {
        return createResponse(
          JSON.stringify({
            upload_url: "https://instructure-uploads.s3.amazonaws.com/upload",
            upload_params: { key: "conv/file" },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return createResponse(
        JSON.stringify({
          id: 889,
          participants: [
            { id: 1001, name: "Remitente" },
            { id: 2002, name: "Receptor" },
          ],
          messages: [
            {
              id: 1,
              created_at: "2026-12-10T10:00:00Z",
              author_id: 1001,
              body: '---M7-REPLY-START---\n{"version":1,"messageId":9,"authorName":"Receptor","preview":"Prev"}\n---M7-REPLY-END---\nRespuesta limpia',
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });
    const sendWebPush = vi.fn<
      (msg: { subscription: unknown; payload: { body: string } }) => Promise<void>
    >(async () => {});
    const store = createInMemoryWorkerStore();
    await store.upsertUser({
      userId: "2002",
      subscription: {
        endpoint: "https://push.example/sub",
        keys: { p256dh: "k", auth: "a" },
      },
      preferences: {
        messageNotificationsEnabled: true,
        gradeNotificationsEnabled: false,
        remindersEnabled: false,
        reminderWindowsHours: [24],
        calendarFeedEnabled: false,
      },
      feedToken: null,
      courseColors: {},
      customEvents: [],
      deletedEventUids: [],
      lastSeenAt: null,
      lastSeenActivityAt: null,
      updatedAt: "2026-12-10T00:00:00Z",
    });

    const worker = createWorkerHandler({ fetchImpl, store, sendWebPush });
    const preflightRes = await worker.fetch(
      createRequest("https://worker.test/canvas/api/v1/users/self/files", {
        method: "POST",
        headers: {
          Origin: "http://localhost:5173",
          Authorization: "Bearer pat-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ name: "doc.pdf", size: 1234, content_type: "application/pdf" }),
      }),
      env,
    );
    expect(preflightRes.status).toBe(200);

    const msgRes = await worker.fetch(
      createRequest("https://worker.test/canvas/api/v1/conversations/889/add_message", {
        method: "POST",
        headers: {
          Origin: "http://localhost:5173",
          Authorization: "Bearer pat-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ body: "ignored" }),
      }),
      env,
    );
    expect(msgRes.status).toBe(200);
    expect(sendWebPush).toHaveBeenCalledTimes(1);
    expect(sendWebPush.mock.calls[0]?.[0]?.payload.body).toBe("Respuesta limpia");
  });

  it("allows PUT /canvas/api/v1/users/self/colors/:assetString and forwards to Canvas", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      createResponse(JSON.stringify({ hexcode: "#112233" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const worker = createWorkerHandler({ fetchImpl });
    const response = await worker.fetch(
      createRequest("https://worker.test/canvas/api/v1/users/self/colors/course_4098", {
        method: "PUT",
        headers: {
          Origin: "http://localhost:5173",
          Authorization: "Bearer pat-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ hexcode: "#112233" }),
      }),
      env,
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ hexcode: "#112233" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const call = fetchImpl.mock.calls[0];
    expect(extractRequestMethod(call?.[0], call?.[1])).toBe("PUT");
    const upstreamUrl = URL.parse(extractRequestUrl(call?.[0]));
    expect(upstreamUrl?.pathname).toBe("/api/v1/users/self/colors/course_4098");
  });
});
