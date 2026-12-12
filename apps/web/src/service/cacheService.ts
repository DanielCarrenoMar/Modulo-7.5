import { getQueryClient } from "../app/queryClient.ts";
import { cancelInFlightRevalidations } from "../lib/canvas/queries.ts";

export function clearQueryCache(): void {
  getQueryClient().clear();
}

export function invalidateAllQueries(): Promise<void> {
  return getQueryClient().invalidateQueries();
}

export function invalidateActiveQueriesOnReconnect(): Promise<void> {
  return getQueryClient().invalidateQueries({
    refetchType: "active",
    predicate: (query) =>
      !(
        query.queryKey[0] === "file-viewer" &&
        Boolean((query.state.data as { blob?: Blob | null } | null)?.blob)
      ),
  });
}

export function cancelAllRevalidations(): void {
  cancelInFlightRevalidations();
}

export function invalidateOfflineQueries(): Promise<void> {
  return getQueryClient().invalidateQueries({ queryKey: ["offline"] });
}

export async function clearCanvasQueriesAndInvalidateOffline(): Promise<void> {
  const queryClient = getQueryClient();
  queryClient.removeQueries({ queryKey: ["canvas"] });
  await queryClient.invalidateQueries({ queryKey: ["offline"] });
}
