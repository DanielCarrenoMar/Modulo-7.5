import { useQuery } from "@tanstack/react-query";
import { loadOfflineSearchDocuments } from "./offlineSearch.ts";

export function useOfflineSearchDocuments(token: string) {
  return useQuery({
    queryKey: ["offline", "search-index", token],
    queryFn: () => loadOfflineSearchDocuments(token),
  });
}
