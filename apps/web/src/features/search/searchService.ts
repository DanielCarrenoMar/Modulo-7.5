import { useQuery } from "@tanstack/react-query";
import { loadOfflineSearchDocuments } from "../../lib/search/offlineSearch.ts";

export function useOfflineSearchDocuments(token: string) {
  return useQuery({
    queryKey: ["offline", "search-index", token],
    queryFn: () => loadOfflineSearchDocuments(token),
  });
}
