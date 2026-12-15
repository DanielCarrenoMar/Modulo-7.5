import type { AppUpdateRecord } from "@modulo7/shared";
import { queryOptions } from "@tanstack/react-query";

function getWorkerBaseUrl(): string {
  const configured = import.meta.env.VITE_WORKER_BASE_URL;
  if (typeof configured === "string" && configured.trim().length > 0) {
    return configured.trim().replace(/\/+$/, "");
  }
  return "";
}

interface AppUpdatesResponse {
  updates?: AppUpdateRecord[];
}

/**
 * Obtiene los últimos cambios globales de la app desde el Worker.
 * Retorna lista vacía si no hay conexión o el endpoint no está disponible.
 */
export async function fetchAppUpdates(): Promise<AppUpdateRecord[]> {
  try {
    const response = await fetch(`${getWorkerBaseUrl()}/app-updates`, {
      method: "GET",
    });
    if (!response.ok) {
      return [];
    }
    const payload = (await response.json()) as AppUpdatesResponse;
    return Array.isArray(payload.updates) ? payload.updates : [];
  } catch {
    return [];
  }
}

export function appUpdatesQueryOptions() {
  return queryOptions({
    queryKey: ["app-updates"],
    queryFn: fetchAppUpdates,
    staleTime: 5 * 60 * 1000,
  });
}
