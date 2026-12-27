import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import type { WorkerHonoEnv } from "./appEnv.ts";
import { resolveCanvasOrigin } from "./env.ts";
import { fetchCanvasJsonResult } from "./services/canvasUpstream.ts";
import { scheduleAnonymousPresence } from "./services/anonymousPresence.ts";

interface CanvasSelfProfile {
  id: number;
}

export function extractBearerToken(c: Context<WorkerHonoEnv>): string | null {
  const auth = c.req.header("Authorization")?.trim();
  if (!auth) {
    return null;
  }
  const match = auth.match(/^Bearer\s+(.+)$/i);
  const token = match?.[1]?.trim();
  return token && token.length > 0 ? token : null;
}

export const requireStore = createMiddleware<WorkerHonoEnv>(async (c, next) => {
  if (!c.get("store")) {
    return c.json({ error: "D1 store not configured" }, 503);
  }
  await next();
});

export const requireCanvasAuth = createMiddleware<WorkerHonoEnv>(async (c, next) => {
  const pat = extractBearerToken(c);
  if (!pat) {
    return c.json({ error: "Missing Authorization Bearer token" }, 401);
  }

  const canvasOrigin = resolveCanvasOrigin(c.env);
  const profileResult = await fetchCanvasJsonResult<CanvasSelfProfile>(
    canvasOrigin,
    "/api/v1/users/self/profile",
    pat,
    c.get("fetchImpl"),
  );

  if (!profileResult.ok) {
    if (profileResult.kind === "unauthorized") {
      return c.json({ error: "Invalid Canvas token" }, 401);
    }
    return c.json(
      {
        error: "Upstream Canvas request failed",
        ...(profileResult.status !== undefined ? { upstreamStatus: profileResult.status } : {}),
      },
      502,
    );
  }

  if (!profileResult.data?.id) {
    return c.json({ error: "Invalid Canvas token" }, 401);
  }

  c.set("canvasAuth", { pat, userId: String(profileResult.data.id) });
  await next();
  if (c.res.status >= 200 && c.res.status < 300) {
    scheduleAnonymousPresence(c, pat);
  }
});

export const trackAnonymousPresence = createMiddleware<WorkerHonoEnv>(async (c, next) => {
  await next();
  if (c.res.status >= 200 && c.res.status < 300) {
    scheduleAnonymousPresence(c, extractBearerToken(c));
  }
});

export function methodNotAllowed(c: Context<WorkerHonoEnv>): Response {
  return c.json({ error: "Method Not Allowed" }, 405);
}
