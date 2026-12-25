import { beforeEach, describe, expect, it, vi } from "vitest";
import { createWorkerHandler } from "../index.ts";
import { resetFeedbackRateLimitForTests } from "./feedback.ts";

const USER_TOKEN = "valid-user-token";
const BASE_ENV = {
  GITHUB_FEEDBACK_TOKEN: "ghp_test_token",
  GITHUB_FEEDBACK_REPO: "DanielCarrenoMar/Modulo-7.5",
};

function createFetchMock(
  githubHandler: (url: string, init?: RequestInit) => Response | Promise<Response>,
): typeof fetch {
  return async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.includes("/api/v1/users/self/profile")) {
      return new Response(JSON.stringify({ id: 42 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (url.includes("api.github.com/repos/")) {
      return githubHandler(url, init);
    }
    return new Response("Not Found", { status: 404 });
  };
}

describe("feedback worker route", () => {
  beforeEach(() => {
    resetFeedbackRateLimitForTests();
  });

  it("returns 503 when GitHub feedback env vars are missing", async () => {
    const handler = createWorkerHandler({
      fetchImpl: createFetchMock(() => new Response("unused", { status: 500 })),
    });

    const res = await handler.fetch(
      new Request("https://worker.test/feedback", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${USER_TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ type: "idea", title: "Test", description: "Body" }),
      }),
      {},
    );

    expect(res.status).toBe(503);
  });

  it("validates type, title, and description", async () => {
    const handler = createWorkerHandler({
      fetchImpl: createFetchMock(() => new Response("unused", { status: 500 })),
    });

    const badType = await handler.fetch(
      new Request("https://worker.test/feedback", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${USER_TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ type: "invalid", title: "Test", description: "Body" }),
      }),
      BASE_ENV,
    );
    expect(badType.status).toBe(400);

    const emptyTitle = await handler.fetch(
      new Request("https://worker.test/feedback", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${USER_TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ type: "bug", title: "   ", description: "Body" }),
      }),
      BASE_ENV,
    );
    expect(emptyTitle.status).toBe(400);

    const emptyDesc = await handler.fetch(
      new Request("https://worker.test/feedback", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${USER_TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ type: "mejora", title: "Valid", description: "" }),
      }),
      BASE_ENV,
    );
    expect(emptyDesc.status).toBe(400);
  });

  it("returns 502 when GitHub API responds with an error", async () => {
    const handler = createWorkerHandler({
      fetchImpl: createFetchMock(
        () =>
          new Response(JSON.stringify({ message: "Bad credentials" }), {
            status: 401,
            headers: { "Content-Type": "application/json" },
          }),
      ),
    });

    const res = await handler.fetch(
      new Request("https://worker.test/feedback", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${USER_TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          type: "bug",
          title: "Algo falló",
          description: "Detalles del error",
        }),
      }),
      BASE_ENV,
    );

    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ upstreamStatus: 401 });
  });

  it("creates a GitHub issue with sanitized metadata and enforces rate limit", async () => {
    const capturedCalls: Array<{ url: string; body: Record<string, unknown> }> = [];
    const githubHandler = vi.fn<(url: string, init?: RequestInit) => Response>((url: string, init?: RequestInit) => {
      capturedCalls.push({
        url,
        body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>,
      });
      return new Response(
        JSON.stringify({
          number: 123,
          html_url: "https://github.com/DanielCarrenoMar/Modulo-7.5/issues/123",
          title: "[Idea] Modo estudio",
        }),
        {
          status: 201,
          headers: { "Content-Type": "application/json" },
        },
      );
    });

    let currentMs = 1_700_000_000_000;
    const handler = createWorkerHandler({
      fetchImpl: createFetchMock(githubHandler),
      now: () => currentMs,
    });

    const makeReq = () =>
      handler.fetch(
        new Request("https://worker.test/feedback", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${USER_TOKEN}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            type: "idea",
            title: "Modo estudio",
            description: "Agregar temporizador",
            metadata: { appVersion: "v1.0.0", platform: "desktop" },
          }),
        }),
        BASE_ENV,
      );

    const first = await makeReq();
    expect(first.status).toBe(201);
    expect(await first.json()).toEqual({
      ok: true,
      issue: {
        number: 123,
        url: "https://github.com/DanielCarrenoMar/Modulo-7.5/issues/123",
        title: "[Idea] Modo estudio",
      },
    });
    expect(capturedCalls[0]?.url).toBe(
      "https://api.github.com/repos/DanielCarrenoMar/Modulo-7.5/issues",
    );
    expect(capturedCalls[0]?.body.labels).toEqual(["idea"]);
    expect(String(capturedCalls[0]?.body.body)).toContain("v1.0.0");

    // 2nd and 3rd allowed
    expect((await makeReq()).status).toBe(201);
    expect((await makeReq()).status).toBe(201);
    // 4th within 10 minutes blocked
    expect((await makeReq()).status).toBe(429);

    // Allowed again after window passes
    currentMs += 10 * 60 * 1000 + 1;
    expect((await makeReq()).status).toBe(201);
  });
});
