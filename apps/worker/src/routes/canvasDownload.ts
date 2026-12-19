import type { Context } from "hono";
import type { StatusCode } from "hono/utils/http-status";
import type { WorkerHonoEnv } from "../appEnv.ts";
import { resolveCanvasOrigin } from "../env.ts";
import { createHeaders } from "../httpUtils.ts";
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
const ACTIVE_CONTENT_TYPE_PATTERN =
  /^(?:text\/html|application\/xhtml\+xml|image\/svg\+xml|text\/xml|application\/xml|text\/javascript|application\/javascript)\b/i;

function isDirectCorsDownloadHost(targetUrl: URL): boolean {
  const hostname = targetUrl.hostname.toLowerCase();
  return DIRECT_CORS_HOST_PATTERNS.some((pattern) => pattern.test(hostname));
}

function createDirectDownloadResponse(c: Context<WorkerHonoEnv>, directUrl: URL): Response {
  return c.newResponse(JSON.stringify({ directUrl: directUrl.toString() }), {
    status: 200,
    headers: {
      "Content-Type": DIRECT_DOWNLOAD_CONTENT_TYPE,
      "Cache-Control": "no-store",
    },
  });
}

export async function handleCanvasDownload(c: Context<WorkerHonoEnv>): Promise<Response> {
  const rawTarget = c.req.query("url");
  if (!rawTarget || !rawTarget.trim()) {
    return c.json({ error: "Missing url query parameter" }, 400);
  }

  const initialValidation = validateDownloadUrl(rawTarget);
  if (!initialValidation.ok) {
    const status = initialValidation.reason === "malformed" ? 400 : 403;
    return c.json({ error: "Download target rejected" }, status);
  }

  const canvasOrigin = resolveCanvasOrigin(c.env);
  const incomingAuth = c.req.header("Authorization");
  const incomingAccept = c.req.header("Accept")?.trim() || "*/*";
  const fetchImpl = c.get("fetchImpl");
  let currentUrl = initialValidation.url;

  if (isDirectCorsDownloadHost(currentUrl)) {
    return createDirectDownloadResponse(c, currentUrl);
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
          return c.json({ error: "Redirect without Location header" }, 502);
        }

        const nextValidation = validateDownloadUrl(location, currentUrl.toString());
        if (!nextValidation.ok) {
          return c.json({ error: "Redirect target rejected" }, 403);
        }

        if (isDirectCorsDownloadHost(nextValidation.url)) {
          return createDirectDownloadResponse(c, nextValidation.url);
        }

        if (hop === MAX_REDIRECT_HOPS) {
          return c.json({ error: "Too many redirects" }, 502);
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
      responseHeaders.set("X-Content-Type-Options", "nosniff");
      responseHeaders.set("Content-Security-Policy", "default-src 'none'; sandbox");
      responseHeaders.set("Vary", "Authorization, Origin");
      if (incomingAuth) {
        responseHeaders.set("Cache-Control", "private, no-cache");
      }

      const contentType = responseHeaders.get("content-type")?.trim() ?? "";
      if (ACTIVE_CONTENT_TYPE_PATTERN.test(contentType)) {
        const existingDisposition = responseHeaders.get("content-disposition") ?? "";
        const filenameMatch = existingDisposition.match(/filename\*?=[^;]+/i);
        responseHeaders.set(
          "Content-Disposition",
          filenameMatch ? `attachment; ${filenameMatch[0]}` : "attachment",
        );
      }

      return c.newResponse(upstreamResponse.body, {
        status: upstreamResponse.status as StatusCode,
        headers: responseHeaders,
      });
    }

    return c.json({ error: "Too many redirects" }, 502);
  } catch {
    return c.json({ error: "Upstream download request failed" }, 502);
  }
}
