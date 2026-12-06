import { describe, expect, it, vi } from "vitest";
import { createWorkerHandler, type WorkerEnv } from "../index.ts";

const TEST_ENV: WorkerEnv = {
  ALLOWED_ORIGINS: "https://modulo-7-5-web.danielcm.workers.dev",
  GOOGLE_CLOUD_PROJECT_ID: "gcp-project-123",
};

describe("Gemini Notebook API proxy worker routes", () => {
  it("returns 503 when GOOGLE_CLOUD_PROJECT_ID is not configured", async () => {
    const handler = createWorkerHandler();
    const res = await handler.fetch(
      new Request("https://worker.example.com/notebook/notebooks", {
        method: "POST",
        headers: {
          Authorization: "Bearer token-123",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ display_name: "Mi cuaderno" }),
      }),
      {},
    );
    expect(res.status).toBe(503);
  });

  it("returns 401 when Authorization Bearer token is missing", async () => {
    const handler = createWorkerHandler();
    const res = await handler.fetch(
      new Request("https://worker.example.com/notebook/notebooks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ display_name: "Mi cuaderno" }),
      }),
      TEST_ENV,
    );
    expect(res.status).toBe(401);
  });

  it("proxies notebook creation with x-goog-user-project header", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const targetUrl =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      expect(targetUrl).toBe("https://notebook.googleapis.com/v1/notebooks");
      const headers = new Headers(init?.headers);
      expect(headers.get("Authorization")).toBe("Bearer ya29.test-token");
      expect(headers.get("x-goog-user-project")).toBe("gcp-project-123");
      return Response.json({
        name: "notebooks/550e8400-e29b-41d4-a716-446655440000",
        displayName: "Cuaderno - Ingeniería",
        createTime: "2026-12-06T12:00:00Z",
      });
    });

    const handler = createWorkerHandler({ fetchImpl: fetchMock });
    const res = await handler.fetch(
      new Request("https://worker.example.com/notebook/notebooks", {
        method: "POST",
        headers: {
          Authorization: "Bearer ya29.test-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ display_name: "Cuaderno - Ingeniería" }),
      }),
      TEST_ENV,
    );

    expect(res.status).toBe(200);
    const data = (await res.json()) as { name: string; displayName: string };
    expect(data.name).toBe("notebooks/550e8400-e29b-41d4-a716-446655440000");
  });

  it("proxies binary upload and text source creation", async () => {
    const calledUrls: string[] = [];
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const targetUrl =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      calledUrls.push(targetUrl);
      const headers = new Headers(init?.headers);
      expect(headers.get("x-goog-user-project")).toBe("gcp-project-123");
      return Response.json({ name: "notebooks/nb-1/sources/src-1", state: "PROCESSING" });
    });

    const handler = createWorkerHandler({ fetchImpl: fetchMock });

    const uploadRes = await handler.fetch(
      new Request(
        "https://worker.example.com/notebook/notebooks/nb-1/sources/upload?displayName=Guia.pdf",
        {
          method: "POST",
          headers: {
            Authorization: "Bearer ya29.test-token",
            "Content-Type": "application/pdf",
          },
          body: new Uint8Array([1, 2, 3]),
        },
      ),
      TEST_ENV,
    );
    expect(uploadRes.status).toBe(200);

    const textRes = await handler.fetch(
      new Request("https://worker.example.com/notebook/notebooks/nb-1/sources", {
        method: "POST",
        headers: {
          Authorization: "Bearer ya29.test-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          displayName: "Resumen.txt",
          textContent: { content: "Contenido" },
        }),
      }),
      TEST_ENV,
    );
    expect(textRes.status).toBe(200);

    expect(calledUrls).toEqual([
      "https://notebook.googleapis.com/upload/v1/notebooks/nb-1/sources:upload?uploadType=media&source.displayName=Guia.pdf",
      "https://notebook.googleapis.com/v1/notebooks/nb-1/sources",
    ]);
  });

  it("maps 403 and 404 upstream errors to friendly Spanish messages", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json(
          { error: { code: 403, message: "Request had insufficient authentication scopes." } },
          { status: 403 },
        ),
      )
      .mockResolvedValueOnce(
        Response.json(
          { error: { code: 404, message: "Account not found for user." } },
          { status: 404 },
        ),
      );

    const handler = createWorkerHandler({ fetchImpl: fetchMock });

    const res403 = await handler.fetch(
      new Request("https://worker.example.com/notebook/notebooks", {
        method: "POST",
        headers: { Authorization: "Bearer ya29.old", "Content-Type": "application/json" },
        body: JSON.stringify({ display_name: "Test" }),
      }),
      TEST_ENV,
    );
    expect(res403.status).toBe(403);
    const body403 = (await res403.json()) as { error: string };
    expect(body403.error).toMatch(/permisos|Servicios de Google/i);

    const res404 = await handler.fetch(
      new Request("https://worker.example.com/notebook/notebooks", {
        method: "POST",
        headers: { Authorization: "Bearer ya29.new", "Content-Type": "application/json" },
        body: JSON.stringify({ display_name: "Test" }),
      }),
      TEST_ENV,
    );
    expect(res404.status).toBe(404);
    const body404 = (await res404.json()) as { error: string };
    expect(body404.error).toMatch(/notebooklm\.google\.com/i);
  });

  it("includes WORKSPACE_ACCOUNT_NOT_SUPPORTED code on 403 workspace errors", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      Response.json(
        {
          error: {
            code: 403,
            message: "Workspace accounts are not supported.",
            status: "PERMISSION_DENIED",
            details: [{ reason: "WORKSPACE_ACCOUNT_NOT_SUPPORTED" }],
          },
        },
        { status: 403 },
      ),
    );

    const handler = createWorkerHandler({ fetchImpl: fetchMock });
    const res = await handler.fetch(
      new Request("https://worker.example.com/notebook/notebooks", {
        method: "POST",
        headers: { Authorization: "Bearer ya29.ucab", "Content-Type": "application/json" },
        body: JSON.stringify({ display_name: "Test" }),
      }),
      TEST_ENV,
    );

    expect(res.status).toBe(403);
    const body = (await res.json()) as { error: string; code?: string };
    expect(body.code).toBe("WORKSPACE_ACCOUNT_NOT_SUPPORTED");
    expect(body.error).toMatch(/Workspace/i);
  });
});
