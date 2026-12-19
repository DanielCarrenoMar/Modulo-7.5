import { afterEach, describe, expect, it, vi } from "vitest";
import { createWorkerHandler, type WorkerEnv } from "./index.ts";
import { createHeaders, createRequest, createResponse } from "./test/http.ts";
import { createInMemoryWorkerStore } from "./test/mockStore.ts";

const TEST_CANVAS_PAT = "7042~validCanvasPatForAiProxy";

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

function createCanvasProfileAwareFetch(
  upstreamHandler: (url: string, init?: RequestInit) => Promise<Response>,
) {
  return vi.fn<typeof fetch>(async (input, init) => {
    const rawUrl = extractRequestUrl(input);
    const parsed = URL.parse(rawUrl);
    if (parsed?.pathname === "/api/v1/users/self/profile") {
      return createResponse(JSON.stringify({ id: 40123 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    return upstreamHandler(rawUrl, init);
  });
}

describe("worker stateless AI pass-through proxy (/ai/proxy)", () => {
  const env: WorkerEnv = {
    ALLOWED_ORIGINS: "http://localhost:5173",
  };

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("rejects unauthenticated requests with 401", async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const worker = createWorkerHandler({ fetchImpl });

    const response = await worker.fetch(
      createRequest("https://worker.test/ai/proxy", {
        method: "POST",
        headers: {
          Origin: "http://localhost:5173",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          provider: "anthropic",
          targetUrl: "https://api.anthropic.com/v1/messages",
          headers: { "x-api-key": "sk-ant" },
          body: { model: "claude-3-5-sonnet-latest", messages: [] },
        }),
      }),
      env,
    );

    expect(response.status).toBe(401);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("forwards authenticated POST /ai/proxy to an allowlisted AI provider and filters headers", async () => {
    const upstreamPayload = {
      choices: [
        {
          message: {
            content: JSON.stringify([
              { title: "Parcial 1", date: "2026-05-12", weightPercent: 25 },
            ]),
          },
        },
      ],
    };

    const fetchImpl = createCanvasProfileAwareFetch(async () =>
      createResponse(JSON.stringify(upstreamPayload), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const worker = createWorkerHandler({ fetchImpl });
    const response = await worker.fetch(
      createRequest("https://worker.test/ai/proxy", {
        method: "POST",
        headers: {
          Origin: "http://localhost:5173",
          Authorization: `Bearer ${TEST_CANVAS_PAT}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          provider: "anthropic",
          targetUrl: "https://api.anthropic.com/v1/messages",
          headers: {
            "x-api-key": "sk-ant-byok-secret-123",
            "anthropic-version": "2023-06-01",
            cookie: "session=should-be-dropped",
            "x-forwarded-for": "1.2.3.4",
          },
          body: {
            model: "claude-3-5-sonnet-latest",
            max_tokens: 1024,
            messages: [{ role: "user", content: "Extrae evaluaciones" }],
          },
        }),
      }),
      env,
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("http://localhost:5173");
    expect(await response.json()).toEqual(upstreamPayload);

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const call = fetchImpl.mock.calls[1];
    if (!call) {
      throw Error("Expected upstream fetch call");
    }
    const [upstreamInput, upstreamInit] = call;
    expect(extractRequestUrl(upstreamInput)).toBe("https://api.anthropic.com/v1/messages");
    const upstreamHeaders = extractRequestHeaders(upstreamInput, upstreamInit);
    expect(upstreamHeaders.get("x-api-key")).toBe("sk-ant-byok-secret-123");
    expect(upstreamHeaders.get("anthropic-version")).toBe("2023-06-01");
    expect(upstreamHeaders.get("cookie")).toBeNull();
    expect(upstreamHeaders.get("x-forwarded-for")).toBeNull();
  });

  it("rejects non-POST methods on /ai/proxy with 405", async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const worker = createWorkerHandler({ fetchImpl });

    const response = await worker.fetch(
      createRequest("https://worker.test/ai/proxy", {
        method: "GET",
        headers: { Origin: "http://localhost:5173" },
      }),
      env,
    );

    expect(response.status).toBe(405);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("rejects disallowed Origin and non-JSON Content-Type", async () => {
    const fetchImpl = createCanvasProfileAwareFetch(async () =>
      createResponse("{}", { status: 200 }),
    );
    const worker = createWorkerHandler({ fetchImpl });

    const badOriginRes = await worker.fetch(
      createRequest("https://worker.test/ai/proxy", {
        method: "POST",
        headers: {
          Origin: "https://evil.example",
          Authorization: `Bearer ${TEST_CANVAS_PAT}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          provider: "openai",
          targetUrl: "https://api.openai.com/v1/chat/completions",
          body: {},
        }),
      }),
      env,
    );
    expect(badOriginRes.status).toBe(403);

    const badContentTypeRes = await worker.fetch(
      createRequest("https://worker.test/ai/proxy", {
        method: "POST",
        headers: {
          Origin: "http://localhost:5173",
          Authorization: `Bearer ${TEST_CANVAS_PAT}`,
          "Content-Type": "text/plain",
        },
        body: JSON.stringify({
          provider: "openai",
          targetUrl: "https://api.openai.com/v1/chat/completions",
          body: {},
        }),
      }),
      env,
    );
    expect(badContentTypeRes.status).toBe(415);
  });

  it("blocks non-allowlisted targetUrl values (non-HTTPS, custom ports, arbitrary hosts, localhost, private IP, malformed)", async () => {
    const fetchImpl = createCanvasProfileAwareFetch(async () =>
      createResponse("{}", { status: 200 }),
    );
    const worker = createWorkerHandler({ fetchImpl });

    const blockedUrls = [
      "http://api.openai.com/v1/chat/completions",
      "https://api.openai.com:8443/v1/chat/completions",
      "https://evil.example.com/v1/chat/completions",
      "https://modulo7.ucab.edu.ve/api/v1/courses",
      "https://localhost:8080/v1/chat/completions",
      "https://127.0.0.1/v1/chat/completions",
      "https://169.254.169.254/latest/meta-data/",
      "not-a-valid-url",
    ];

    for (const targetUrl of blockedUrls) {
      const response = await worker.fetch(
        createRequest("https://worker.test/ai/proxy", {
          method: "POST",
          headers: {
            Origin: "http://localhost:5173",
            Authorization: `Bearer ${TEST_CANVAS_PAT}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            provider: "openai_compatible",
            targetUrl,
            headers: { Authorization: "Bearer sk-custom-secret" },
            body: { model: "local-model", messages: [] },
          }),
        }),
        env,
      );

      expect([400, 403]).toContain(response.status);
    }

    // Only /api/v1/users/self/profile auth checks should have hit fetchImpl
    const nonProfileCalls = fetchImpl.mock.calls.filter(
      (call) => !extractRequestUrl(call[0]).includes("/api/v1/users/self/profile"),
    );
    expect(nonProfileCalls).toHaveLength(0);
  });

  it("never leaks secrets in errors or logs", async () => {
    const secretApiKey = "sk-byok-super-secret-99999";
    const store = createInMemoryWorkerStore();
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const fetchImpl = createCanvasProfileAwareFetch(async () =>
      createResponse(
        JSON.stringify({
          error: `Upstream rejected Bearer ${secretApiKey}`,
        }),
        {
          status: 401,
          headers: {
            "Content-Type": "application/json",
            "x-api-key": secretApiKey,
          },
        },
      ),
    );

    const worker = createWorkerHandler({ fetchImpl, store });
    const response = await worker.fetch(
      createRequest("https://worker.test/ai/proxy", {
        method: "POST",
        headers: {
          Origin: "http://localhost:5173",
          Authorization: `Bearer ${TEST_CANVAS_PAT}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          provider: "openai",
          targetUrl: "https://api.openai.com/v1/chat/completions",
          headers: {
            Authorization: `Bearer ${secretApiKey}`,
          },
          body: { model: "gpt-4o-mini", messages: [] },
        }),
      }),
      env,
    );

    const responseText = await response.text();
    expect(response.status).toBe(401);
    expect(responseText).not.toContain(secretApiKey);
    expect(response.headers.get("x-api-key")).toBeNull();

    const allLogs = [...logSpy.mock.calls, ...warnSpy.mock.calls, ...errorSpy.mock.calls]
      .flat()
      .map(String)
      .join("\n");
    expect(allLogs).not.toContain(secretApiKey);
  });
});
