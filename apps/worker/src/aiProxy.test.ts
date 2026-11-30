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

describe("worker stateless AI pass-through proxy (/ai/proxy)", () => {
  const env: WorkerEnv = {
    ALLOWED_ORIGINS: "http://localhost:5173",
  };

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("forwards stateless POST /ai/proxy to an allowed provider endpoint and returns upstream JSON", async () => {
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

    const fetchImpl = vi.fn<typeof fetch>(async () =>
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
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          provider: "anthropic",
          targetUrl: "https://api.anthropic.com/v1/messages",
          headers: {
            "x-api-key": "sk-ant-byok-secret-123",
            "anthropic-version": "2023-06-01",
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

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const call = fetchImpl.mock.calls[0];
    if (!call) {
      throw Error("Expected upstream fetch call");
    }
    const [upstreamInput, upstreamInit] = call;
    expect(extractRequestUrl(upstreamInput)).toBe("https://api.anthropic.com/v1/messages");
    const upstreamHeaders = extractRequestHeaders(upstreamInput, upstreamInit);
    expect(upstreamHeaders.get("x-api-key")).toBe("sk-ant-byok-secret-123");
    expect(upstreamHeaders.get("anthropic-version")).toBe("2023-06-01");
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

  it("blocks SSRF targetUrl values (non-HTTPS, localhost, private IP, malformed)", async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const worker = createWorkerHandler({ fetchImpl });

    const blockedUrls = [
      "http://api.openai.com/v1/chat/completions",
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

    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("never persists API keys in WorkerStore and never leaks secrets in errors or logs", async () => {
    const secretApiKey = "sk-byok-super-secret-99999";
    const store = createInMemoryWorkerStore();
    const upsertSpy = vi.spyOn(store, "upsertUser");
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const fetchImpl = vi.fn<typeof fetch>(async () =>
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
    expect(upsertSpy).not.toHaveBeenCalled();
    expect(store.snapshot().users).toHaveLength(0);

    const allLogs = [...logSpy.mock.calls, ...warnSpy.mock.calls, ...errorSpy.mock.calls]
      .flat()
      .map(String)
      .join("\n");
    expect(allLogs).not.toContain(secretApiKey);
  });
});
