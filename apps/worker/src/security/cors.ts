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

export function resolveAllowedOrigin(request: Request, env: WorkerEnv): string | null {
  const origin = request.headers.get("Origin")?.trim();
  if (!origin) {
    return null;
  }
  const allowedOrigins = parseAllowedOrigins(env.ALLOWED_ORIGINS);
  return allowedOrigins.includes(origin) ? origin : null;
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
