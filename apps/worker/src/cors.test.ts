import { describe, expect, it, vi } from "vitest";
import { createWorkerHandler, type WorkerEnv } from "./index.ts";
import { createRequest } from "./test/http.ts";

describe("worker CORS security policy", () => {
  const env: WorkerEnv = {
    ALLOWED_ORIGINS: "http://localhost:5173, https://modulo7.pages.dev",
  };

  it("sets strict CORS headers and exposes Link for allowed origins on /health", async () => {
    const worker = createWorkerHandler();
    const response = await worker.fetch(
      createRequest("https://worker.test/health", {
        headers: { Origin: "https://modulo7.pages.dev" },
      }),
      env,
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("https://modulo7.pages.dev");
    expect(response.headers.get("Vary")).toContain("Origin");
    const exposedHeaders = response.headers.get("Access-Control-Expose-Headers") ?? "";
    expect(exposedHeaders).toContain("Link");
    expect(exposedHeaders).toContain("Retry-After");
    expect(exposedHeaders).toContain("X-Rate-Limit-Remaining");
    expect(exposedHeaders).toContain("X-Request-Cost");
  });

  it("handles OPTIONS preflight requests for allowed origins without calling upstream fetch", async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const worker = createWorkerHandler({ fetchImpl });

    const response = await worker.fetch(
      createRequest("https://worker.test/canvas/api/v1/courses", {
        method: "OPTIONS",
        headers: {
          Origin: "http://localhost:5173",
          "Access-Control-Request-Method": "POST",
          "Access-Control-Request-Headers": "Authorization, Content-Type",
        },
      }),
      env,
    );

    expect([200, 204]).toContain(response.status);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("http://localhost:5173");
    const allowedMethods = response.headers.get("Access-Control-Allow-Methods") ?? "";
    expect(allowedMethods).toContain("GET");
    expect(allowedMethods).toContain("POST");
    expect(allowedMethods).toContain("DELETE");
    expect(allowedMethods).toContain("OPTIONS");
    expect(response.headers.get("Access-Control-Allow-Headers")).toContain("Authorization");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("rejects preflight and omits Access-Control-Allow-Origin for disallowed origins", async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const worker = createWorkerHandler({ fetchImpl });

    for (const evilOrigin of ["https://evil.example.com", "http://localhost:5173.evil.com"]) {
      const preflight = await worker.fetch(
        createRequest("https://worker.test/canvas/api/v1/courses", {
          method: "OPTIONS",
          headers: {
            Origin: evilOrigin,
            "Access-Control-Request-Method": "GET",
          },
        }),
        env,
      );

      expect([204, 403]).toContain(preflight.status);
      expect(preflight.headers.get("Access-Control-Allow-Origin")).toBeNull();

      const healthResponse = await worker.fetch(
        createRequest("https://worker.test/health", {
          headers: { Origin: evilOrigin },
        }),
        env,
      );
      expect(healthResponse.headers.get("Access-Control-Allow-Origin")).toBeNull();
    }

    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("never emits wildcard Access-Control-Allow-Origin even when Origin or ALLOWED_ORIGINS is absent", async () => {
    const worker = createWorkerHandler();

    const withoutOrigin = await worker.fetch(createRequest("https://worker.test/health"), env);
    expect(withoutOrigin.headers.get("Access-Control-Allow-Origin")).not.toBe("*");

    const withoutAllowlist = await worker.fetch(
      createRequest("https://worker.test/health", {
        headers: { Origin: "http://localhost:5173" },
      }),
      { ALLOWED_ORIGINS: "" },
    );
    expect(withoutAllowlist.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });

  it("allows matching preview subdomain wildcard origins while rejecting forged origins", async () => {
    const worker = createWorkerHandler();
    const previewEnv: WorkerEnv = {
      ALLOWED_ORIGINS: "http://localhost:5173, https://*-modulo-7-5-web.danielcm.workers.dev",
    };

    for (const validOrigin of [
      "https://dev-modulo-7-5-web.danielcm.workers.dev",
      "https://a1b2c3d4-modulo-7-5-web.danielcm.workers.dev",
    ]) {
      const response = await worker.fetch(
        createRequest("https://worker.test/health", {
          headers: { Origin: validOrigin },
        }),
        previewEnv,
      );
      expect(response.headers.get("Access-Control-Allow-Origin")).toBe(validOrigin);
    }

    for (const invalidOrigin of [
      "http://dev-modulo-7-5-web.danielcm.workers.dev",
      "https://evil.dev-modulo-7-5-web.danielcm.workers.dev",
      "https://dev-modulo-7-5-web.danielcm.workers.dev.evil.com",
      "https://-modulo-7-5-web.danielcm.workers.dev",
    ]) {
      const response = await worker.fetch(
        createRequest("https://worker.test/health", {
          headers: { Origin: invalidOrigin },
        }),
        previewEnv,
      );
      expect(response.headers.get("Access-Control-Allow-Origin")).toBeNull();
    }
  });
});
