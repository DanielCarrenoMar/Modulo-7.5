import type { AiProxyRequestPayload } from "@modulo7/shared";
import type { Context } from "hono";
import type { ContentfulStatusCode, StatusCode } from "hono/utils/http-status";
import type { WorkerHonoEnv } from "../appEnv.ts";
import { createHeaders } from "../httpUtils.ts";
import { isOriginAllowed } from "../security/cors.ts";

const SAFE_RESPONSE_HEADERS = ["content-type", "cache-control"] as const;
const ALLOWED_AI_PROVIDER_HOSTS = new Set([
  "generativelanguage.googleapis.com",
  "openrouter.ai",
  "api.openai.com",
  "api.anthropic.com",
]);
const ALLOWED_REQUEST_HEADERS = new Set([
  "authorization",
  "x-api-key",
  "x-goog-api-key",
  "anthropic-version",
  "http-referer",
  "x-title",
]);
const REDIRECT_STATUSES = [301, 302, 303, 307, 308];

type TargetUrlValidationResult =
  | { ok: true; url: URL }
  | { ok: false; reason: "malformed" | "forbidden" };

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

  if (parsed.username || parsed.password || parsed.port) {
    return { ok: false, reason: "forbidden" };
  }

  const hostname = parsed.hostname.toLowerCase().replace(/\.$/, "");
  if (!ALLOWED_AI_PROVIDER_HOSTS.has(hostname)) {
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
    if (!ALLOWED_REQUEST_HEADERS.has(normalizedKey)) {
      continue;
    }
    headers.set(normalizedKey, value);
  }

  return headers;
}

export async function handleAiProxy(c: Context<WorkerHonoEnv>): Promise<Response> {
  const origin = c.req.header("Origin");
  if (origin && !isOriginAllowed(origin, c.env.ALLOWED_ORIGINS)) {
    return c.json({ error: "Origin not allowed" }, 403);
  }

  const contentType = c.req.header("Content-Type")?.toLowerCase() ?? "";
  if (!contentType.includes("application/json")) {
    return c.json({ error: "Content-Type must be application/json" }, 415);
  }

  let rawPayload: unknown;
  try {
    rawPayload = await c.req.json();
  } catch {
    return c.json({ error: "Invalid JSON payload" }, 400);
  }

  if (!isPlainRecord(rawPayload)) {
    return c.json({ error: "Invalid AI proxy payload" }, 400);
  }

  const payload = rawPayload as Partial<AiProxyRequestPayload>;
  if (typeof payload.targetUrl !== "string" || payload.body === undefined) {
    return c.json({ error: "Missing targetUrl or body" }, 400);
  }

  const urlValidation = validateAiTargetUrl(payload.targetUrl);
  if (!urlValidation.ok) {
    const status = urlValidation.reason === "malformed" ? 400 : 403;
    return c.json({ error: "AI targetUrl rejected" }, status);
  }

  const customHeaders = isPlainRecord(payload.headers) ? payload.headers : undefined;
  const upstreamHeaders = buildUpstreamHeaders(customHeaders);

  try {
    const upstreamResponse = await c.get("fetchImpl")(urlValidation.url.toString(), {
      method: "POST",
      headers: upstreamHeaders,
      body: JSON.stringify(payload.body),
      redirect: "manual",
      signal: AbortSignal.timeout(30_000),
    });

    if (REDIRECT_STATUSES.includes(upstreamResponse.status)) {
      return c.json({ error: "Upstream AI redirect rejected" }, 502);
    }

    if (!upstreamResponse.ok) {
      return c.json(
        {
          error: "Upstream AI provider request failed",
          status: upstreamResponse.status,
        },
        upstreamResponse.status as ContentfulStatusCode,
      );
    }

    const responseHeaders = createHeaders();
    for (const headerName of SAFE_RESPONSE_HEADERS) {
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
    return c.json({ error: "Upstream AI provider request failed" }, 502);
  }
}
