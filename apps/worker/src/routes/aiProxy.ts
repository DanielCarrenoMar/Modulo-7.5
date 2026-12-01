import type { AiProxyRequestPayload } from "@modulo7/shared";
import { createHeaders, createResponse } from "../httpUtils.ts";

const SAFE_RESPONSE_HEADERS = ["content-type", "cache-control"] as const;
const BLOCKED_REQUEST_HEADERS = new Set([
  "host",
  "content-length",
  "connection",
  "keep-alive",
  "transfer-encoding",
  "upgrade",
]);
const REDIRECT_STATUSES = [301, 302, 303, 307, 308];

type TargetUrlValidationResult =
  | { ok: true; url: URL }
  | { ok: false; reason: "malformed" | "forbidden" };

function isBlockedIpV4(hostname: string): boolean {
  const match = hostname.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!match) {
    return false;
  }

  const a = Number(match[1]);
  const b = Number(match[2]);
  const c = Number(match[3]);
  const d = Number(match[4]);

  if ([a, b, c, d].some((octet) => Number.isNaN(octet) || octet < 0 || octet > 255)) {
    return true;
  }

  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    a >= 224
  );
}

function isBlockedHostname(rawHostname: string): boolean {
  const hostname = rawHostname.toLowerCase().replace(/\.$/, "");
  if (!hostname) {
    return true;
  }

  if (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal") ||
    hostname.endsWith(".localdomain")
  ) {
    return true;
  }

  // Block raw IPv6 literals (e.g. [::1], [fe80::1], [::ffff:127.0.0.1])
  if (hostname.startsWith("[") || hostname.includes(":")) {
    return true;
  }

  return isBlockedIpV4(hostname);
}

function validateAiTargetUrl(rawUrl: string): TargetUrlValidationResult {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { ok: false, reason: "malformed" };
  }

  const parsed = URL.parse(trimmed);
  if (!parsed) {
    return { ok: false, reason: "malformed" };
  }

  if (parsed.protocol !== "https:") {
    return { ok: false, reason: "forbidden" };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, reason: "forbidden" };
  }

  if (isBlockedHostname(parsed.hostname)) {
    return { ok: false, reason: "forbidden" };
  }

  return { ok: true, url: parsed };
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function buildUpstreamHeaders(customHeaders: Record<string, unknown> | undefined): Headers {
  const headers = createHeaders();
  headers.set("Content-Type", "application/json");
  headers.set("Accept", "application/json");

  if (!customHeaders) {
    return headers;
  }

  for (const [key, value] of Object.entries(customHeaders)) {
    if (typeof value !== "string") {
      continue;
    }
    const normalizedKey = key.trim().toLowerCase();
    if (!normalizedKey || BLOCKED_REQUEST_HEADERS.has(normalizedKey)) {
      continue;
    }
    headers.set(key, value);
  }

  return headers;
}

export async function handleAiProxy(request: Request, fetchImpl: typeof fetch): Promise<Response> {
  if (request.method.toUpperCase() !== "POST") {
    return Response.json({ error: "Method Not Allowed" }, { status: 405 });
  }

  let rawPayload: unknown;
  try {
    rawPayload = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  if (!isPlainRecord(rawPayload)) {
    return Response.json({ error: "Invalid AI proxy payload" }, { status: 400 });
  }

  const payload = rawPayload as Partial<AiProxyRequestPayload>;
  if (typeof payload.targetUrl !== "string" || payload.body === undefined) {
    return Response.json({ error: "Missing targetUrl or body" }, { status: 400 });
  }

  const urlValidation = validateAiTargetUrl(payload.targetUrl);
  if (!urlValidation.ok) {
    const status = urlValidation.reason === "malformed" ? 400 : 403;
    return Response.json({ error: "AI targetUrl rejected" }, { status });
  }

  const customHeaders = isPlainRecord(payload.headers) ? payload.headers : undefined;
  const upstreamHeaders = buildUpstreamHeaders(customHeaders);

  try {
    const upstreamResponse = await fetchImpl(urlValidation.url.toString(), {
      method: "POST",
      headers: upstreamHeaders,
      body: JSON.stringify(payload.body),
      redirect: "manual",
    });

    if (REDIRECT_STATUSES.includes(upstreamResponse.status)) {
      return Response.json({ error: "Upstream AI redirect rejected" }, { status: 502 });
    }

    if (!upstreamResponse.ok) {
      return Response.json(
        {
          error: "Upstream AI provider request failed",
          status: upstreamResponse.status,
        },
        { status: upstreamResponse.status },
      );
    }

    const responseHeaders = createHeaders();
    for (const headerName of SAFE_RESPONSE_HEADERS) {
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
    return Response.json({ error: "Upstream AI provider request failed" }, { status: 502 });
  }
}
