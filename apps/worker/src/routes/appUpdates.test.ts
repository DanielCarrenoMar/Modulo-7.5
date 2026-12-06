import { describe, expect, it } from "vitest";
import { createWorkerHandler } from "../index.ts";
import { createInMemoryWorkerStore } from "../test/mockStore.ts";

describe("GET /app-updates", () => {
  it("returns 503 when D1 store is not configured", async () => {
    const handler = createWorkerHandler();
    const response = await handler.fetch(new Request("https://worker.example/app-updates"), {});

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "D1 store not configured" });
  });

  it("returns updates ordered by publishedAt descending and respects limit", async () => {
    const store = createInMemoryWorkerStore();
    store.setAppUpdates([
      {
        id: 1,
        title: "Versión 1.0",
        contentMarkdown: "- Primer cambio",
        publishedAt: "2026-11-20T10:00:00.000Z",
        createdAt: "2026-11-20T10:00:00.000Z",
      },
      {
        id: 2,
        title: "Versión 1.2",
        contentMarkdown: "**Nuevo** soporte Markdown",
        publishedAt: "2026-12-06T12:00:00.000Z",
        createdAt: "2026-12-06T12:00:00.000Z",
      },
      {
        id: 3,
        title: "Versión 1.1",
        contentMarkdown: "Mejoras de calendario",
        publishedAt: "2026-12-01T08:00:00.000Z",
        createdAt: "2026-12-01T08:00:00.000Z",
      },
    ]);

    const handler = createWorkerHandler({ store });
    const response = await handler.fetch(
      new Request("https://worker.example/app-updates?limit=2"),
      {},
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as { updates: Array<{ id: number; title: string }> };
    expect(body.updates.map((item) => item.id)).toEqual([2, 3]);
  });

  it("applies CORS headers when a route handler throws an unexpected error", async () => {
    const store = createInMemoryWorkerStore();
    store.listAppUpdates = async () => {
      throw new Error("D1_ERROR: no such table: app_updates");
    };

    const handler = createWorkerHandler({ store });
    const response = await handler.fetch(
      new Request("https://worker.example/app-updates", {
        headers: { Origin: "https://dev-modulo-7-5-web.danielcm.workers.dev" },
      }),
      {
        ALLOWED_ORIGINS: "https://dev-modulo-7-5-web.danielcm.workers.dev",
      },
    );

    expect(response.status).toBe(500);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(
      "https://dev-modulo-7-5-web.danielcm.workers.dev",
    );
    expect(await response.json()).toEqual({ error: "Internal Server Error" });
  });
});
