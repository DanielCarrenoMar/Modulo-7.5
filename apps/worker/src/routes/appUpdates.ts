import type { Context } from "hono";
import type { WorkerHonoEnv } from "../appEnv.ts";

/**
 * Devuelve los últimos cambios globales de la aplicación ordenados por fecha de publicación.
 */
export async function handleGetAppUpdates(c: Context<WorkerHonoEnv>): Promise<Response> {
  const store = c.get("store");
  if (!store) {
    return c.json({ error: "D1 store not configured" }, 503);
  }
  const rawLimit = c.req.query("limit");
  const parsedLimit = rawLimit ? Number(rawLimit) : 20;
  const limit = Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : 20;
  const updates = await store.listAppUpdates(limit);
  return c.json({ updates }, 200);
}
