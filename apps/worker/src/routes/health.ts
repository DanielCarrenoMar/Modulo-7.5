import type { Context } from "hono";
import type { WorkerHonoEnv } from "../appEnv.ts";

export function handleHealth(c: Context<WorkerHonoEnv>): Response {
  return c.json({ ok: true, service: "modulo7-worker" }, 200);
}
