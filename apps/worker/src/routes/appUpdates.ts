import type { WorkerStore } from "../db/repositories.ts";

/**
 * Devuelve los últimos cambios globales de la aplicación ordenados por fecha de publicación.
 */
export async function handleGetAppUpdates(store: WorkerStore, url: URL): Promise<Response> {
  const rawLimit = url.searchParams.get("limit");
  const parsedLimit = rawLimit ? Number(rawLimit) : 20;
  const limit = Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : 20;
  const updates = await store.listAppUpdates(limit);
  return Response.json({ updates }, { status: 200 });
}
