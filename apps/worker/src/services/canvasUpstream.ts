import { createHeaders } from "../httpUtils.ts";

const CANVAS_USER_AGENT = "Modulo7-PWA/1.0";

export async function forwardCanvasApiRequest(
  request: Request,
  targetUrl: URL,
  fetchImpl: typeof fetch,
): Promise<Response> {
  const upstreamHeaders = createHeaders();
  upstreamHeaders.set("User-Agent", CANVAS_USER_AGENT);
  const authorization = request.headers.get("Authorization");
  if (authorization) {
    upstreamHeaders.set("Authorization", authorization);
  }

  const accept = request.headers.get("Accept");
  upstreamHeaders.set("Accept", accept ?? "application/json");

  const contentType = request.headers.get("Content-Type");
  if (contentType) {
    upstreamHeaders.set("Content-Type", contentType);
  }

  return fetchImpl(targetUrl.toString(), {
    method: request.method,
    headers: upstreamHeaders,
    redirect: "manual",
  });
}
