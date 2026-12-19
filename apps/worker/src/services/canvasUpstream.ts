import { createHeaders } from "../httpUtils.ts";

export const CANVAS_USER_AGENT = "Modulo7-PWA/1.0";

export type CanvasJsonResult<T> =
  | { ok: true; data: T }
  | { ok: false; kind: "unauthorized" | "upstream_error" | "network_error"; status?: number };

function buildCanvasHeaders(options: {
  authorization?: string | null;
  accept?: string | null;
  contentType?: string | null;
}): Headers {
  const headers = createHeaders();
  headers.set("User-Agent", CANVAS_USER_AGENT);
  if (options.authorization) {
    headers.set("Authorization", options.authorization);
  }
  headers.set("Accept", options.accept ?? "application/json");
  if (options.contentType) {
    headers.set("Content-Type", options.contentType);
  }
  return headers;
}

export async function forwardCanvasApiRequest(
  request: Request,
  targetUrl: URL,
  fetchImpl: typeof fetch,
): Promise<Response> {
  const upstreamHeaders = buildCanvasHeaders({
    authorization: request.headers.get("Authorization"),
    accept: request.headers.get("Accept"),
    contentType: request.headers.get("Content-Type"),
  });

  const normalizedMethod = request.method.toUpperCase();
  const init: RequestInit = {
    method: request.method,
    headers: upstreamHeaders,
    redirect: "manual",
  };
  if (normalizedMethod !== "GET" && normalizedMethod !== "HEAD" && request.body !== null) {
    init.body = request.body;
  }

  return fetchImpl(targetUrl.toString(), init);
}

const CANVAS_JSON_TIMEOUT_MS = 10_000;

export async function fetchCanvasJsonResult<T>(
  canvasOrigin: string,
  path: string,
  pat: string,
  fetchImpl: typeof fetch,
): Promise<CanvasJsonResult<T>> {
  let response: Response;
  try {
    response = await fetchImpl(`${canvasOrigin}${path}`, {
      method: "GET",
      headers: buildCanvasHeaders({
        authorization: `Bearer ${pat}`,
        accept: "application/json",
      }),
      signal: AbortSignal.timeout(CANVAS_JSON_TIMEOUT_MS),
    });
  } catch {
    return { ok: false, kind: "network_error" };
  }

  if (response.status === 401) {
    return { ok: false, kind: "unauthorized", status: 401 };
  }

  if (!response.ok) {
    return { ok: false, kind: "upstream_error", status: response.status };
  }

  try {
    const data = (await response.json()) as T;
    return { ok: true, data };
  } catch {
    return { ok: false, kind: "upstream_error", status: response.status };
  }
}

export async function fetchCanvasJson<T>(
  canvasOrigin: string,
  path: string,
  pat: string,
  fetchImpl: typeof fetch,
): Promise<T | null> {
  const result = await fetchCanvasJsonResult<T>(canvasOrigin, path, pat, fetchImpl);
  return result.ok ? result.data : null;
}
