import { resolveCanvasOrigin, type WorkerEnv } from "../env.ts";
import { createHeaders, createResponse } from "../httpUtils.ts";
import { shouldForwardAuthorization, validateDownloadUrl } from "../security/ssrf.ts";

const CANVAS_USER_AGENT = "Modulo7-PWA/1.0";
const DIRECT_DOWNLOAD_CONTENT_TYPE = "application/vnd.modulo7.direct-download+json";
const DIRECT_CORS_HOST_PATTERNS = [/\.inscloudgate\.net$/i];
const MAX_REDIRECT_HOPS = 5;
const REDIRECT_STATUSES = [301, 302, 303, 307, 308];
const SAFE_DOWNLOAD_HEADERS = [
  "content-type",
  "content-disposition",
  "content-length",
  "cache-control",
] as const;

function isDirectCorsDownloadHost(targetUrl: URL): boolean {
  const hostname = targetUrl.hostname.toLowerCase();
  return DIRECT_CORS_HOST_PATTERNS.some((pattern) => pattern.test(hostname));
}

function createDirectDownloadResponse(directUrl: URL): Response {
  return createResponse(JSON.stringify({ directUrl: directUrl.toString() }), {
    status: 200,
    headers: {
      "Content-Type": DIRECT_DOWNLOAD_CONTENT_TYPE,
      "Cache-Control": "no-store",
    },
  });
}

export async function handleCanvasDownload(
  request: Request,
  url: URL,
  env: WorkerEnv,
  fetchImpl: typeof fetch,
): Promise<Response> {
  if (request.method.toUpperCase() !== "GET") {
    return Response.json({ error: "Method Not Allowed" }, { status: 405 });
  }

  const rawTarget = url.searchParams.get("url");
  if (!rawTarget || !rawTarget.trim()) {
    return Response.json({ error: "Missing url query parameter" }, { status: 400 });
  }

  const initialValidation = validateDownloadUrl(rawTarget);
  if (!initialValidation.ok) {
    const status = initialValidation.reason === "malformed" ? 400 : 403;
    return Response.json({ error: "Download target rejected" }, { status });
  }

  const canvasOrigin = resolveCanvasOrigin(env);
  const incomingAuth = request.headers.get("Authorization");
  const incomingAccept = request.headers.get("Accept")?.trim() || "*/*";
  let currentUrl = initialValidation.url;

  if (isDirectCorsDownloadHost(currentUrl)) {
    return createDirectDownloadResponse(currentUrl);
  }

  try {
    for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop += 1) {
      const upstreamHeaders = createHeaders();
      upstreamHeaders.set("User-Agent", CANVAS_USER_AGENT);
      upstreamHeaders.set("Accept", incomingAccept);
      if (incomingAuth && shouldForwardAuthorization(currentUrl, canvasOrigin)) {
        upstreamHeaders.set("Authorization", incomingAuth);
      }

      const upstreamResponse = await fetchImpl(currentUrl.toString(), {
        method: "GET",
        headers: upstreamHeaders,
        redirect: "manual",
      });

      if (REDIRECT_STATUSES.includes(upstreamResponse.status)) {
        const location = upstreamResponse.headers.get("Location");
        if (!location) {
          return Response.json({ error: "Redirect without Location header" }, { status: 502 });
        }

        const nextValidation = validateDownloadUrl(location, currentUrl.toString());
        if (!nextValidation.ok) {
          return Response.json({ error: "Redirect target rejected" }, { status: 403 });
        }

        if (isDirectCorsDownloadHost(nextValidation.url)) {
          return createDirectDownloadResponse(nextValidation.url);
        }

        if (hop === MAX_REDIRECT_HOPS) {
          return Response.json({ error: "Too many redirects" }, { status: 502 });
        }

        currentUrl = nextValidation.url;
        continue;
      }

      const responseHeaders = createHeaders();
      for (const headerName of SAFE_DOWNLOAD_HEADERS) {
        const value = upstreamResponse.headers.get(headerName);
        if (value !== null) {
          responseHeaders.set(headerName, value);
        }
      }

      return createResponse(upstreamResponse.body, {
        status: upstreamResponse.status,
        headers: responseHeaders,
      });
    }

    return Response.json({ error: "Too many redirects" }, { status: 502 });
  } catch {
    return Response.json({ error: "Upstream download request failed" }, { status: 502 });
  }
}
