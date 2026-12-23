import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { loadOfflineSearchDocuments } from "./offlineSearch.ts";

export function useOfflineSearchDocuments(token: string) {
  const [progressLabel, setProgressLabel] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ["offline", "search-index", token],
    queryFn: async () => {
      setProgressLabel("Buscando en materias...");
      try {
        return await loadOfflineSearchDocuments(token, {
          onProgress: (sourceLabel) => {
            setProgressLabel(sourceLabel);
          },
        });
      } finally {
        setProgressLabel(null);
      }
    },
  });

  return {
    ...query,
    progressLabel,
  };
}
