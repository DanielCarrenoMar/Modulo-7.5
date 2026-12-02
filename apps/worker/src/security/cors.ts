import type { WorkerEnv } from "../env.ts";
import { createHeaders, createResponse } from "../httpUtils.ts";

const ALLOWED_METHODS = "GET, POST, PUT, PATCH, DELETE, OPTIONS";
const ALLOWED_HEADERS = "Authorization, Content-Type";
const EXPOSED_HEADERS = "Link";

export function parseAllowedOrigins(rawOrigins: string | undefined): string[] {
  if (!rawOrigins) {
    return [];
  }
  return rawOrigins
    .split(",")
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0 && origin !== "*");
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function matchesAllowedOrigin(origin: string, pattern: string): boolean {
  if (!pattern.includes("*")) {
    return origin === pattern;
  }

  // Only allow a single subdomain-prefix wildcard in an explicit scheme+host pattern,
  // e.g. "https://*-modulo-7-5-web.danielcm.workers.dev"
  const schemeSeparator = pattern.indexOf("://");
  if (schemeSeparator === -1) {
    return false;
  }
  const scheme = pattern.slice(0, schemeSeparator);
  const hostPattern = pattern.slice(schemeSeparator + 3);
  if (!hostPattern.startsWith("*") || hostPattern.indexOf("*", 1) !== -1) {
    return false;
  }
  const hostSuffix = hostPattern.slice(1);
  if (!hostSuffix || hostSuffix.includes("/")) {
    return false;
  }

  const regex = new RegExp(
    `^${escapeRegExp(scheme)}://[a-z0-9](?:[a-z0-9-]*[a-z0-9])?${escapeRegExp(hostSuffix)}$`,
  );
  return regex.test(origin);
}

export function resolveAllowedOrigin(request: Request, env: WorkerEnv): string | null {
  const origin = request.headers.get("Origin")?.trim();
  if (!origin) {
    return null;
  }
  const allowedOrigins = parseAllowedOrigins(env.ALLOWED_ORIGINS);
  return allowedOrigins.some((pattern) => matchesAllowedOrigin(origin, pattern)) ? origin : null;
}

export function applyCorsHeaders(response: Response, allowedOrigin: string | null): Response {
  const headers = createHeaders(response.headers);
  const existingVary = headers.get("Vary");
  if (!existingVary) {
    headers.set("Vary", "Origin");
  } else if (!existingVary.toLowerCase().includes("origin")) {
    headers.set("Vary", `${existingVary}, Origin`);
  }

  headers.set("Access-Control-Expose-Headers", EXPOSED_HEADERS);

  if (allowedOrigin) {
    headers.set("Access-Control-Allow-Origin", allowedOrigin);
  } else {
    headers.delete("Access-Control-Allow-Origin");
  }

  return createResponse(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export function handleCorsPreflight(request: Request, env: WorkerEnv): Response {
  const allowedOrigin = resolveAllowedOrigin(request, env);
  if (!allowedOrigin) {
    return Response.json(
      { error: "Origin not allowed" },
      {
        status: 403,
        headers: { Vary: "Origin" },
      },
    );
  }

  return createResponse(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": allowedOrigin,
      "Access-Control-Allow-Methods": ALLOWED_METHODS,
      "Access-Control-Allow-Headers": ALLOWED_HEADERS,
      "Access-Control-Expose-Headers": EXPOSED_HEADERS,
      "Access-Control-Max-Age": "86400",
      Vary: "Origin",
    },
  });
}
