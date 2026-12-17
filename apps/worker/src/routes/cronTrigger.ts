import type { Context } from "hono";
import type { WorkerHonoEnv } from "../appEnv.ts";
import { extractBearerToken } from "../middleware.ts";
import { runScheduledNotifications } from "./pushAndCalendar.ts";

const TEXT_ENCODER = new TextEncoder();

async function timingSafeStringEqual(left: string, right: string): Promise<boolean> {
  const [leftDigest, rightDigest] = await Promise.all([
    crypto.subtle.digest("SHA-256", TEXT_ENCODER.encode(left)),
    crypto.subtle.digest("SHA-256", TEXT_ENCODER.encode(right)),
  ]);
  const leftBytes = new Uint8Array(leftDigest);
  const rightBytes = new Uint8Array(rightDigest);
  let diff = 0;
  for (let i = 0; i < leftBytes.length; i += 1) {
    diff |= (leftBytes[i] ?? 0) ^ (rightBytes[i] ?? 0);
  }
  return diff === 0;
}

export async function handleCronTrigger(c: Context<WorkerHonoEnv>): Promise<Response> {
  const configuredSecret = c.env.TOKEN_ENCRYPTION_KEY?.trim();
  if (!configuredSecret) {
    return c.json({ error: "Not Found" }, 404);
  }

  const providedToken = extractBearerToken(c);
  if (!providedToken || !(await timingSafeStringEqual(providedToken, configuredSecret))) {
    return c.json({ error: "Unauthorized" }, 401);
  }

  const store = c.get("store");
  if (!store) {
    return c.json({ error: "D1 store not configured" }, 503);
  }

  const nowMs = c.get("nowMs");
  const startedAt = Date.now();
  await runScheduledNotifications(c.env, store, c.get("fetchImpl"), c.get("sendWebPush"), nowMs);

  return c.json(
    {
      ok: true,
      executedAt: new Date(nowMs).toISOString(),
      durationMs: Math.max(0, Date.now() - startedAt),
    },
    200,
  );
}
