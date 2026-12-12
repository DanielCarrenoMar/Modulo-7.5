import { useQuery } from "@tanstack/react-query";
import { getQueryClient } from "../app/queryClient.ts";
import { canvasQueryKeys, storageUsageQueryOptions } from "../lib/canvas/queries.ts";

export function useStorageUsage() {
  return useQuery(storageUsageQueryOptions());
}

export function invalidateStorageUsage(): Promise<void> {
  return getQueryClient().invalidateQueries({
    queryKey: canvasQueryKeys.storageUsage(),
  });
}
