import type { Context } from "hono";
import type { StatusCode } from "hono/utils/http-status";
import type { WorkerHonoEnv } from "../appEnv.ts";
import { resolveCanvasOrigin } from "../env.ts";
import { createHeaders } from "../httpUtils.ts";
import { shouldForwardAuthorization, validateDownloadUrl } from "../security/ssrf.ts";

const CANVAS_USER_AGENT = "Modulo7-PWA/1.0";
const MAX_REDIRECT_HOPS = 5;
const REDIRECT_STATUSES = [301, 302, 303, 307, 308];
const SAFE_UPLOAD_HEADERS = ["content-type", "cache-control", "etag"] as const;

function parseUploadParams(rawParams: ReturnType<FormData["get"]>): Record<string, string> | null {
  if (rawParams === null) {
    return {};
  }
  if (typeof rawParams !== "string") {
    return null;
  }
  const trimmed = rawParams.trim();
  if (!trimmed) {
    return {};
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return null;
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return null;
  }

  const params: Record<string, string> = {};
  for (const [key, value] of Object.entries(parsed)) {
    if (value !== undefined && value !== null) {
      params[key] = String(value);
    }
  }
  return params;
}

export async function handleCanvasUpload(c: Context<WorkerHonoEnv>): Promise<Response> {
  let incomingFormData: FormData;
  try {
    incomingFormData = await c.req.raw.formData();
  } catch {
    return c.json({ error: "Invalid multipart form data" }, 400);
  }

  const rawUploadUrl = incomingFormData.get("upload_url");
  if (typeof rawUploadUrl !== "string" || !rawUploadUrl.trim()) {
    return c.json({ error: "Missing upload_url" }, 400);
  }

  const uploadParams = parseUploadParams(incomingFormData.get("upload_params"));
  if (!uploadParams) {
    return c.json({ error: "Invalid upload_params" }, 400);
  }

  const rawFileParam = incomingFormData.get("file_param");
  const fileParam =
    typeof rawFileParam === "string" && rawFileParam.trim() ? rawFileParam.trim() : "file";

  const fileEntry = incomingFormData.get("file");
  if (!fileEntry || typeof fileEntry === "string") {
    return c.json({ error: "Missing file" }, 400);
  }

  const initialValidation = validateDownloadUrl(rawUploadUrl);
  if (!initialValidation.ok) {
    const status = initialValidation.reason === "malformed" ? 400 : 403;
    return c.json({ error: "Upload target rejected" }, status);
  }

  const outgoingFormData = Reflect.construct(FormData, []) as FormData;
  for (const [key, value] of Object.entries(uploadParams)) {
    outgoingFormData.append(key, value);
  }
  if ("name" in fileEntry && typeof fileEntry.name === "string") {
    outgoingFormData.append(fileParam, fileEntry, fileEntry.name);
  } else {
    outgoingFormData.append(fileParam, fileEntry);
  }

  const canvasOrigin = resolveCanvasOrigin(c.env);
  const incomingAuth = c.req.header("Authorization");
  const fetchImpl = c.get("fetchImpl");
  let currentUrl = initialValidation.url;

  try {
    const uploadHeaders = createHeaders();
    uploadHeaders.set("User-Agent", CANVAS_USER_AGENT);

    let upstreamResponse = await fetchImpl(currentUrl.toString(), {
      method: "POST",
      headers: uploadHeaders,
      body: outgoingFormData,
      redirect: "manual",
    });

    for (let hop = 0; hop < MAX_REDIRECT_HOPS; hop += 1) {
      if (!REDIRECT_STATUSES.includes(upstreamResponse.status)) {
        break;
      }

      const location = upstreamResponse.headers.get("Location");
      if (!location) {
        return c.json({ error: "Redirect without Location header" }, 502);
      }

      const nextValidation = validateDownloadUrl(location, currentUrl.toString());
      if (!nextValidation.ok) {
        return c.json({ error: "Redirect target rejected" }, 403);
      }

      currentUrl = nextValidation.url;
      const confirmHeaders = createHeaders();
      confirmHeaders.set("User-Agent", CANVAS_USER_AGENT);
      confirmHeaders.set("Accept", "application/json");
      if (incomingAuth && shouldForwardAuthorization(currentUrl, canvasOrigin)) {
        confirmHeaders.set("Authorization", incomingAuth);
      }

      upstreamResponse = await fetchImpl(currentUrl.toString(), {
        method: "GET",
        headers: confirmHeaders,
        redirect: "manual",
      });
    }

    if (REDIRECT_STATUSES.includes(upstreamResponse.status)) {
      return c.json({ error: "Too many redirects" }, 502);
    }

    const responseHeaders = createHeaders();
    for (const headerName of SAFE_UPLOAD_HEADERS) {
      const value = upstreamResponse.headers.get(headerName);
      if (value !== null) {
        responseHeaders.set(headerName, value);
      }
    }

    return c.newResponse(upstreamResponse.body, {
      status: upstreamResponse.status as StatusCode,
      headers: responseHeaders,
    });
  } catch {
    return c.json({ error: "Upstream upload request failed" }, 502);
  }
}
