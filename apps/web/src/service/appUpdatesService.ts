import { useQuery } from "@tanstack/react-query";
import { appUpdatesQueryOptions } from "../lib/appUpdates/appUpdatesApi.ts";

export function useAppUpdates(options?: { enabled?: boolean }) {
  return useQuery({
    ...appUpdatesQueryOptions(),
    ...(options?.enabled !== undefined ? { enabled: options.enabled } : {}),
  });
}
