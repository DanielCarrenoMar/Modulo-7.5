import { resolveCanvasOrigin, type WorkerEnv } from "../env.ts";
import { createHeaders, createResponse } from "../httpUtils.ts";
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

export async function handleCanvasUpload(
  request: Request,
  env: WorkerEnv,
  fetchImpl: typeof fetch,
): Promise<Response> {
  if (request.method.toUpperCase() !== "POST") {
    return Response.json({ error: "Method Not Allowed" }, { status: 405 });
  }

  let incomingFormData: FormData;
  try {
    incomingFormData = await request.formData();
  } catch {
    return Response.json({ error: "Invalid multipart form data" }, { status: 400 });
  }

  const rawUploadUrl = incomingFormData.get("upload_url");
  if (typeof rawUploadUrl !== "string" || !rawUploadUrl.trim()) {
    return Response.json({ error: "Missing upload_url" }, { status: 400 });
  }

  const uploadParams = parseUploadParams(incomingFormData.get("upload_params"));
  if (!uploadParams) {
    return Response.json({ error: "Invalid upload_params" }, { status: 400 });
  }

  const rawFileParam = incomingFormData.get("file_param");
  const fileParam =
    typeof rawFileParam === "string" && rawFileParam.trim() ? rawFileParam.trim() : "file";

  const fileEntry = incomingFormData.get("file");
  if (!fileEntry || typeof fileEntry === "string") {
    return Response.json({ error: "Missing file" }, { status: 400 });
  }

  const initialValidation = validateDownloadUrl(rawUploadUrl);
  if (!initialValidation.ok) {
    const status = initialValidation.reason === "malformed" ? 400 : 403;
    return Response.json({ error: "Upload target rejected" }, { status });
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

  const canvasOrigin = resolveCanvasOrigin(env);
  const incomingAuth = request.headers.get("Authorization");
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
        return Response.json({ error: "Redirect without Location header" }, { status: 502 });
      }

      const nextValidation = validateDownloadUrl(location, currentUrl.toString());
      if (!nextValidation.ok) {
        return Response.json({ error: "Redirect target rejected" }, { status: 403 });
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
      return Response.json({ error: "Too many redirects" }, { status: 502 });
    }

    const responseHeaders = createHeaders();
    for (const headerName of SAFE_UPLOAD_HEADERS) {
      const value = upstreamResponse.headers.get(headerName);
      if (value !== null) {
        responseHeaders.set(headerName, value);
      }
    }

    return createResponse(upstreamResponse.body, {
      status: upstreamResponse.status,
      headers: responseHeaders,
    });
  } catch {
    return Response.json({ error: "Upstream upload request failed" }, { status: 502 });
  }
}
