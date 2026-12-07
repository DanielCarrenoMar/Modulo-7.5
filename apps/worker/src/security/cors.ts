import type { Context } from "hono";
import { cors } from "hono/cors";
import type { WorkerHonoEnv } from "../appEnv.ts";

const ALLOWED_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];
const ALLOWED_HEADERS = ["Authorization", "Content-Type"];
const EXPOSED_HEADERS = ["Link", "Retry-After", "X-Rate-Limit-Remaining", "X-Request-Cost"];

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

export function isOriginAllowed(origin: string, rawAllowedOrigins: string | undefined): boolean {
  const trimmed = origin.trim();
  if (!trimmed) {
    return false;
  }
  const allowedOrigins = parseAllowedOrigins(rawAllowedOrigins);
  return allowedOrigins.some((pattern) => matchesAllowedOrigin(trimmed, pattern));
}

export function createWorkerCorsMiddleware() {
  return cors({
    origin: (origin, c: Context<WorkerHonoEnv>) =>
      isOriginAllowed(origin, c.env.ALLOWED_ORIGINS) ? origin : null,
    allowMethods: ALLOWED_METHODS,
    allowHeaders: ALLOWED_HEADERS,
    exposeHeaders: EXPOSED_HEADERS,
    maxAge: 86400,
  });
}
