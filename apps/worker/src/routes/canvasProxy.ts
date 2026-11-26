import { resolveCanvasOrigin, type WorkerEnv } from "../env.ts";
import { createHeaders, createResponse } from "../httpUtils.ts";
import { isCanvasProxyMethodAllowed } from "../security/methodPolicy.ts";
import { forwardCanvasApiRequest } from "../services/canvasUpstream.ts";

const CANVAS_PROXY_PREFIX = "/canvas";
const SAFE_UPSTREAM_HEADERS = ["content-type", "link", "cache-control", "etag"] as const;

export async function handleCanvasProxy(
  request: Request,
  url: URL,
  env: WorkerEnv,
  fetchImpl: typeof fetch,
): Promise<Response> {
  if (!isCanvasProxyMethodAllowed(request.method, url.pathname)) {
    return Response.json({ error: "Method Not Allowed" }, { status: 405 });
  }

  const upstreamPath = url.pathname.slice(CANVAS_PROXY_PREFIX.length);
  const canvasOrigin = resolveCanvasOrigin(env);
  const upstreamUrl = URL.parse(`${upstreamPath}${url.search}`, canvasOrigin);
  if (!upstreamUrl) {
    return Response.json({ error: "Invalid Canvas API path" }, { status: 400 });
  }

  try {
    const upstreamResponse = await forwardCanvasApiRequest(request, upstreamUrl, fetchImpl);
    const responseHeaders = createHeaders();
    for (const headerName of SAFE_UPSTREAM_HEADERS) {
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
    return Response.json({ error: "Upstream Canvas request failed" }, { status: 502 });
  }
}
