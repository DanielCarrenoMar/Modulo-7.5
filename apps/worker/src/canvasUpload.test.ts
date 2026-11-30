import { afterEach, describe, expect, it, vi } from "vitest";
import { createWorkerHandler, type WorkerEnv } from "./index.ts";
import { isCanvasProxyMethodAllowed } from "./security/methodPolicy.ts";
import { forwardCanvasApiRequest } from "./services/canvasUpstream.ts";
import { createHeaders, createRequest, createResponse } from "./test/http.ts";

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

function createUploadFormData(options: {
  uploadUrl: string;
  uploadParams?: Record<string, string>;
  fileParam?: string;
  fileName?: string;
  fileContent?: string;
}): FormData {
  const formData = Reflect.construct(FormData, []) as FormData;
  formData.append("upload_url", options.uploadUrl);
  formData.append("upload_params", JSON.stringify(options.uploadParams ?? { key: "uploads/doc" }));
  if (options.fileParam) {
    formData.append("file_param", options.fileParam);
  }
  const fileBlob = Reflect.construct(Blob, [
    [options.fileContent ?? "%PDF-1.4 sample"],
    { type: "application/pdf" },
  ]) as Blob;
  formData.append("file", fileBlob, options.fileName ?? "entrega.pdf");
  return formData;
}

describe("worker Canvas multi-file upload policy, body forwarding, and POST /canvas/upload", () => {
  const env: WorkerEnv = {
    ALLOWED_ORIGINS: "http://localhost:5173",
    CANVAS_ORIGIN: "https://modulo7.ucab.edu.ve",
  };

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("methodPolicy for assignment file upload and submission routes", () => {
    it("allows POST only on submissions/self/files and submissions endpoints", () => {
      expect(
        isCanvasProxyMethodAllowed(
          "POST",
          "/canvas/api/v1/courses/101/assignments/202/submissions/self/files",
        ),
      ).toBe(true);
      expect(
        isCanvasProxyMethodAllowed(
          "POST",
          "/canvas/api/v1/courses/101/assignments/202/submissions",
        ),
      ).toBe(true);

      expect(isCanvasProxyMethodAllowed("POST", "/canvas/api/v1/courses")).toBe(false);
      expect(isCanvasProxyMethodAllowed("POST", "/canvas/api/v1/courses/101/assignments")).toBe(
        false,
      );
      expect(
        isCanvasProxyMethodAllowed(
          "POST",
          "/canvas/api/v1/courses/101/assignments/202/submissions/999/files",
        ),
      ).toBe(false);
      expect(
        isCanvasProxyMethodAllowed(
          "DELETE",
          "/canvas/api/v1/courses/101/assignments/202/submissions",
        ),
      ).toBe(false);
      expect(
        isCanvasProxyMethodAllowed(
          "PUT",
          "/canvas/api/v1/courses/101/assignments/202/submissions/self/files",
        ),
      ).toBe(false);
    });
  });

  describe("canvasUpstream request body forwarding", () => {
    it("forwards request body and Content-Type when proxying POST requests with a body", async () => {
      const payload = JSON.stringify({
        submission: {
          submission_type: "online_upload",
          file_ids: [9001, 9002],
        },
      });

      const fetchImpl = vi.fn<typeof fetch>(async () =>
        createResponse(JSON.stringify({ id: 777, workflow_state: "submitted" }), {
          status: 201,
          headers: { "Content-Type": "application/json" },
        }),
      );

      const request = createRequest(
        "https://worker.test/canvas/api/v1/courses/101/assignments/202/submissions",
        {
          method: "POST",
          headers: {
            Authorization: "Bearer pat-ucab-secret",
            "Content-Type": "application/json",
          },
          body: payload,
        },
      );

      const targetUrl = URL.parse(
        "https://modulo7.ucab.edu.ve/api/v1/courses/101/assignments/202/submissions",
      );
      if (!targetUrl) {
        throw Error("Expected valid target URL");
      }

      const response = await forwardCanvasApiRequest(request, targetUrl, fetchImpl);
      expect(response.status).toBe(201);

      const call = fetchImpl.mock.calls[0];
      if (!call) {
        throw Error("Expected fetchImpl call");
      }
      const [, upstreamInit] = call;
      expect(upstreamInit?.body).toBeTruthy();

      const forwardedBody = await createResponse(upstreamInit?.body ?? null).text();
      expect(JSON.parse(forwardedBody)).toEqual(JSON.parse(payload));
    });
  });

  describe("POST /canvas/upload route", () => {
    it("rejects upload_url failing SSRF allowlist without calling upstream fetch", async () => {
      const fetchImpl = vi.fn<typeof fetch>();
      const worker = createWorkerHandler({ fetchImpl });

      const blockedUploadUrls = [
        "https://evil.example/upload",
        "http://instructure-uploads.s3.amazonaws.com/insecure",
        "https://169.254.169.254/latest/meta-data/",
        "https://user:pass@instructure-uploads.s3.amazonaws.com/upload",
      ];

      for (const uploadUrl of blockedUploadUrls) {
        const response = await worker.fetch(
          createRequest("https://worker.test/canvas/upload", {
            method: "POST",
            headers: {
              Origin: "http://localhost:5173",
              Authorization: "Bearer pat-ucab-secret",
            },
            body: createUploadFormData({ uploadUrl }),
          }),
          env,
        );

        expect([400, 403]).toContain(response.status);
      }

      expect(fetchImpl).not.toHaveBeenCalled();
    });

    it("omits Authorization on external storage POST and forwards Authorization only on CANVAS_ORIGIN confirmation redirect", async () => {
      const fetchImpl = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          createResponse(null, {
            status: 302,
            headers: {
              Location: "https://modulo7.ucab.edu.ve/api/v1/files/9001/create_success?uuid=abc",
            },
          }),
        )
        .mockResolvedValueOnce(
          createResponse(
            JSON.stringify({
              id: 9001,
              display_name: "entrega.pdf",
              filename: "entrega.pdf",
              size: 15,
            }),
            {
              status: 200,
              headers: { "Content-Type": "application/json" },
            },
          ),
        );

      const worker = createWorkerHandler({ fetchImpl });
      const response = await worker.fetch(
        createRequest("https://worker.test/canvas/upload", {
          method: "POST",
          headers: {
            Origin: "http://localhost:5173",
            Authorization: "Bearer pat-ucab-secret",
          },
          body: createUploadFormData({
            uploadUrl: "https://instructure-uploads.s3.amazonaws.com/bucket/upload",
            uploadParams: {
              key: "account_1/attachments/entrega.pdf",
              acl: "private",
            },
            fileParam: "file",
          }),
        }),
        env,
      );

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual(
        expect.objectContaining({
          id: 9001,
          display_name: "entrega.pdf",
        }),
      );

      expect(fetchImpl).toHaveBeenCalledTimes(2);

      const firstCall = fetchImpl.mock.calls[0];
      const secondCall = fetchImpl.mock.calls[1];
      if (!firstCall || !secondCall) {
        throw Error("Expected two fetch calls (storage upload + Canvas confirmation)");
      }

      // Step 2: external storage upload MUST NOT include Authorization
      expect(extractRequestUrl(firstCall[0])).toBe(
        "https://instructure-uploads.s3.amazonaws.com/bucket/upload",
      );
      expect(extractRequestHeaders(firstCall[0], firstCall[1]).get("Authorization")).toBeNull();

      // Step 3: confirmation redirect to CANVAS_ORIGIN MUST forward Authorization
      expect(extractRequestUrl(secondCall[0])).toBe(
        "https://modulo7.ucab.edu.ve/api/v1/files/9001/create_success?uuid=abc",
      );
      expect(extractRequestHeaders(secondCall[0], secondCall[1]).get("Authorization")).toBe(
        "Bearer pat-ucab-secret",
      );
    });

    it("does not forward Authorization if a confirmation redirect targets a non-Canvas host", async () => {
      const fetchImpl = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          createResponse(null, {
            status: 303,
            headers: {
              Location: "https://files.canvas-user-content.com/confirm/9002",
            },
          }),
        )
        .mockResolvedValueOnce(
          createResponse(JSON.stringify({ id: 9002, display_name: "anexo.pdf" }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
        );

      const worker = createWorkerHandler({ fetchImpl });
      const response = await worker.fetch(
        createRequest("https://worker.test/canvas/upload", {
          method: "POST",
          headers: {
            Origin: "http://localhost:5173",
            Authorization: "Bearer pat-ucab-secret",
          },
          body: createUploadFormData({
            uploadUrl: "https://instructure-uploads.s3.amazonaws.com/bucket/upload",
          }),
        }),
        env,
      );

      expect(response.status).toBe(200);
      expect(fetchImpl).toHaveBeenCalledTimes(2);

      const redirectCall = fetchImpl.mock.calls[1];
      if (!redirectCall) {
        throw Error("Expected confirmation redirect call");
      }
      expect(extractRequestUrl(redirectCall[0])).toBe(
        "https://files.canvas-user-content.com/confirm/9002",
      );
      expect(
        extractRequestHeaders(redirectCall[0], redirectCall[1]).get("Authorization"),
      ).toBeNull();
    });
  });
});
