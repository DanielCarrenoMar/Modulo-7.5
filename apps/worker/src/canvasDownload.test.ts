import { describe, expect, it, vi } from "vitest";
import { createWorkerHandler, type WorkerEnv } from "./index.ts";
import { createHeaders, createRequest, createResponse } from "./test/http.ts";

describe("worker /canvas/download anti-SSRF proxy", () => {
  const env: WorkerEnv = {
    ALLOWED_ORIGINS: "http://localhost:5173",
  };

  it("returns 400 when url query parameter is missing or malformed", async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const worker = createWorkerHandler({ fetchImpl });

    const missingResponse = await worker.fetch(
      createRequest("https://worker.test/canvas/download", {
        headers: { Origin: "http://localhost:5173" },
      }),
      env,
    );
    expect(missingResponse.status).toBe(400);

    const malformedResponse = await worker.fetch(
      createRequest("https://worker.test/canvas/download?url=not-a-valid-url", {
        headers: { Origin: "http://localhost:5173" },
      }),
      env,
    );
    expect(malformedResponse.status).toBe(400);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("blocks non-HTTPS schemes, localhost, private IPs, and non-allowlisted hosts with 403", async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const worker = createWorkerHandler({ fetchImpl });

    const blockedUrls = [
      "http://modulo7.ucab.edu.ve/files/8001/download",
      "file:///etc/passwd",
      "javascript:alert(1)",
      "https://evil.example.com/payload.pdf",
      "https://localhost/admin",
      "https://127.0.0.1/secret",
      "https://[::1]/secret",
      "https://10.0.0.5/internal",
      "https://172.16.0.1/internal",
      "https://192.168.1.10/internal",
      "https://169.254.169.254/latest/meta-data",
      "https://modulo7.ucab.edu.ve.evil.com/phish.pdf",
      "https://evilinstructure.com/phish.pdf",
      "https://instructure-uploads-evil.s3.amazonaws.com/phish.html",
    ];

    for (const target of blockedUrls) {
      const response = await worker.fetch(
        createRequest(`https://worker.test/canvas/download?url=${encodeURIComponent(target)}`, {
          headers: { Origin: "http://localhost:5173" },
        }),
        env,
      );

      expect(response.status).toBe(403);
      expect(response.headers.get("Access-Control-Allow-Origin")).toBe("http://localhost:5173");
    }

    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("proxies downloads from allowlisted Canvas, Instructure, and S3 hosts with manual redirects", async () => {
    const allowedUrls = [
      "https://modulo7.ucab.edu.ve/files/8001/download?download_frd=1",
      "https://ucab.instructure.com/files/8001/download",
      "https://cluster99.canvas-user-content.com/courses/101/files/8001/download",
      "https://instructure-uploads.s3.amazonaws.com/account_1/attachments/8001/guia.pdf",
      "https://instructure-uploads-iad.s3.us-east-1.amazonaws.com/account_1/attachments/8001/guia.pdf",
      "https://images.unsplash.com/photo-1518770660439-4636190af475?auto=format&fit=crop&w=800",
    ];

    for (const target of allowedUrls) {
      const fetchImpl = vi.fn<typeof fetch>(async () =>
        createResponse("PDF-BYTES", {
          status: 200,
          headers: { "Content-Type": "application/pdf" },
        }),
      );
      const worker = createWorkerHandler({ fetchImpl });

      const response = await worker.fetch(
        createRequest(`https://worker.test/canvas/download?url=${encodeURIComponent(target)}`, {
          headers: { Origin: "http://localhost:5173" },
        }),
        env,
      );

      expect(response.status).toBe(200);
      expect(response.headers.get("Content-Type")).toContain("application/pdf");
      expect(response.headers.get("Access-Control-Allow-Origin")).toBe("http://localhost:5173");
      await expect(response.text()).resolves.toBe("PDF-BYTES");

      expect(fetchImpl).toHaveBeenCalledTimes(1);
      const init = fetchImpl.mock.calls[0]?.[1];
      expect(init?.redirect).toBe("manual");
    }
  });

  it("follows allowlisted 302 redirects hop-by-hop and strips Authorization when hopping to S3", async () => {
    const signedS3Url =
      "https://instructure-uploads.s3.amazonaws.com/account_1/guia.pdf?X-Amz-Signature=ok";

    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        createResponse(null, {
          status: 302,
          headers: { Location: signedS3Url },
        }),
      )
      .mockResolvedValueOnce(
        createResponse("SIGNED-PDF-DATA", {
          status: 200,
          headers: { "Content-Type": "application/pdf" },
        }),
      );

    const worker = createWorkerHandler({ fetchImpl });
    const response = await worker.fetch(
      createRequest(
        `https://worker.test/canvas/download?url=${encodeURIComponent("https://modulo7.ucab.edu.ve/files/8001/download")}`,
        {
          headers: {
            Origin: "http://localhost:5173",
            Authorization: "Bearer pat-download-secret",
          },
        },
      ),
      env,
    );

    expect(response.status).toBe(200);
    await expect(response.text()).resolves.toBe("SIGNED-PDF-DATA");
    expect(fetchImpl).toHaveBeenCalledTimes(2);

    const firstCall = fetchImpl.mock.calls[0];
    const secondCall = fetchImpl.mock.calls[1];
    if (!firstCall || !secondCall) {
      throw Error("Expected two fetch calls for redirect flow");
    }

    const firstHeaders = createHeaders(firstCall[1]?.headers);
    expect(firstHeaders.get("Authorization")).toBe("Bearer pat-download-secret");
    expect(firstHeaders.get("User-Agent")).toBe("Modulo7-PWA/1.0");
    expect(firstHeaders.get("Accept")).toBe("*/*");
    expect(firstCall[1]?.redirect).toBe("manual");

    const secondHeaders = createHeaders(secondCall[1]?.headers);
    expect(secondHeaders.get("Authorization")).toBeNull();
    expect(secondHeaders.get("Accept")).toBe("*/*");
    expect(secondCall[1]?.redirect).toBe("manual");
  });

  it("forwards incoming Accept header across download redirect hops", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        createResponse(null, {
          status: 302,
          headers: {
            Location:
              "https://instructure-uploads.s3.amazonaws.com/account_1/dashboards.pdf?X-Amz-Signature=abc",
          },
        }),
      )
      .mockResolvedValueOnce(
        createResponse("PDF-DATA", {
          status: 200,
          headers: { "Content-Type": "application/pdf" },
        }),
      );

    const worker = createWorkerHandler({ fetchImpl });
    const response = await worker.fetch(
      createRequest(
        `https://worker.test/canvas/download?url=${encodeURIComponent("https://modulo7.ucab.edu.ve/files/8001/download")}`,
        {
          headers: {
            Origin: "http://localhost:5173",
            Accept: "application/pdf, */*;q=0.8",
          },
        },
      ),
      env,
    );

    expect(response.status).toBe(200);
    expect(fetchImpl).toHaveBeenCalledTimes(2);

    const firstCall = fetchImpl.mock.calls[0];
    const secondCall = fetchImpl.mock.calls[1];
    if (!firstCall || !secondCall) {
      throw Error("Expected two fetch calls for redirect flow");
    }

    expect(createHeaders(firstCall[1]?.headers).get("Accept")).toBe("application/pdf, */*;q=0.8");
    expect(createHeaders(secondCall[1]?.headers).get("Accept")).toBe("application/pdf, */*;q=0.8");
  });

  it("returns signed inscloudgate.net URL for direct browser download by default", async () => {
    const signedInstFsUrl =
      "https://inst-fs-iad-prod.inscloudgate.net/files/46a17611/PROGRAMA.pdf?token=signed-jwt";
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        createResponse(null, {
          status: 302,
          headers: {
            Location: "https://modulo7.ucab.edu.ve/courses/101/files/291363/download?verifier=abc",
          },
        }),
      )
      .mockResolvedValueOnce(
        createResponse(null, {
          status: 302,
          headers: {
            Location: signedInstFsUrl,
          },
        }),
      );

    const worker = createWorkerHandler({ fetchImpl });
    const response = await worker.fetch(
      createRequest(
        `https://worker.test/canvas/download?url=${encodeURIComponent("https://modulo7.ucab.edu.ve/files/291363/download?download_frd=1")}`,
        {
          headers: {
            Origin: "http://localhost:5173",
            Authorization: "Bearer pat-download-secret",
          },
        },
      ),
      env,
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe(
      "application/vnd.modulo7.direct-download+json",
    );
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("http://localhost:5173");
    await expect(response.json()).resolves.toEqual({ directUrl: signedInstFsUrl });
    // Stops before fetching inst-fs-iad-prod.inscloudgate.net from the Worker.
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("blocks 302 redirects to disallowed or private hosts with 403 before following them", async () => {
    for (const badLocation of [
      "https://evil.example.com/steal",
      "http://169.254.169.254/latest/meta-data",
    ]) {
      const fetchImpl = vi.fn<typeof fetch>(async () =>
        createResponse(null, {
          status: 302,
          headers: { Location: badLocation },
        }),
      );
      const worker = createWorkerHandler({ fetchImpl });

      const response = await worker.fetch(
        createRequest(
          `https://worker.test/canvas/download?url=${encodeURIComponent("https://modulo7.ucab.edu.ve/files/8001/download")}`,
          {
            headers: { Origin: "http://localhost:5173" },
          },
        ),
        env,
      );

      expect(response.status).toBe(403);
      expect(fetchImpl).toHaveBeenCalledTimes(1);
    }
  });

  it("stops excessive 302 redirect loops with an error status", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      createResponse(null, {
        status: 302,
        headers: { Location: "https://modulo7.ucab.edu.ve/files/8001/download" },
      }),
    );

    const worker = createWorkerHandler({ fetchImpl });
    const response = await worker.fetch(
      createRequest(
        `https://worker.test/canvas/download?url=${encodeURIComponent("https://modulo7.ucab.edu.ve/files/8001/download")}`,
        {
          headers: { Origin: "http://localhost:5173" },
        },
      ),
      env,
    );

    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(fetchImpl.mock.calls.length).toBeLessThanOrEqual(6);
  });

  it("rejects non-GET methods on /canvas/download with 405", async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const worker = createWorkerHandler({ fetchImpl });

    for (const method of ["POST", "DELETE"] as const) {
      const response = await worker.fetch(
        createRequest(
          `https://worker.test/canvas/download?url=${encodeURIComponent("https://modulo7.ucab.edu.ve/files/8001/download")}`,
          {
            method,
            headers: { Origin: "http://localhost:5173" },
          },
        ),
        env,
      );
      expect(response.status).toBe(405);
    }

    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("sets nosniff, sandbox CSP, and forces attachment disposition on active content types", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      createResponse("<script>alert(1)</script>", {
        status: 200,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Content-Disposition": 'inline; filename="page.html"',
        },
      }),
    );
    const worker = createWorkerHandler({ fetchImpl });

    const response = await worker.fetch(
      createRequest(
        `https://worker.test/canvas/download?url=${encodeURIComponent("https://instructure-uploads.s3.amazonaws.com/account_1/page.html")}`,
        { headers: { Origin: "http://localhost:5173" } },
      ),
      env,
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(response.headers.get("Content-Security-Policy")).toBe("default-src 'none'; sandbox");
    expect(response.headers.get("Content-Disposition")).toBe('attachment; filename="page.html"');
  });
});
