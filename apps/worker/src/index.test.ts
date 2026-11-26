import { describe, expect, it } from "vitest";
import worker from "./index.ts";

describe("@modulo7/worker foundations", () => {
  it("responds healthy on GET /health", async () => {
    const response = await worker.fetch(new Request("https://worker.test/health"), {
      ALLOWED_ORIGINS: "http://localhost:5173",
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      ok: true,
      service: "modulo7-worker",
    });
  });

  it("returns 404 for unknown routes", async () => {
    const response = await worker.fetch(new Request("https://worker.test/unknown"), {});
    expect(response.status).toBe(404);
  });
});
