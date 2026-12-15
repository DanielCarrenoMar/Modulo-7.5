import { useQuery, useQueryClient } from "@tanstack/react-query";
import { invalidateCourseCachedFileIds } from "../../lib/canvas/canvasService.ts";
import { invalidateStorageUsage } from "../../lib/canvas/storageService.ts";

export interface UseFileViewerResourceOptions<T extends { blob?: Blob | null }> {
  token: string;
  courseId: number;
  fileId: number;
  autoDownloadLimitBytes: number;
  loadResource: (
    onProgress: (updatedResource: T) => void,
    previousResource: T | null | undefined,
  ) => Promise<T | null>;
}

export function useFileViewerResource<T extends { blob?: Blob | null }>({
  token,
  courseId,
  fileId,
  autoDownloadLimitBytes,
  loadResource,
}: UseFileViewerResourceOptions<T>) {
  const queryClient = useQueryClient();
  const fileQueryKey = ["file-viewer", courseId, fileId, token, autoDownloadLimitBytes] as const;

  return useQuery({
    queryKey: fileQueryKey,
    queryFn: async () => {
      const previousResource = queryClient.getQueryData<T | null>(fileQueryKey);
      const resource = await loadResource((updatedResource) => {
        queryClient.setQueryData(fileQueryKey, updatedResource);
        void invalidateCourseCachedFileIds(courseId);
        void invalidateStorageUsage();
      }, previousResource);
      if (resource?.blob && resource !== previousResource) {
        void invalidateCourseCachedFileIds(courseId);
        void invalidateStorageUsage();
      }
      return resource;
    },
    gcTime: 0,
    staleTime: 0,
    // Prevent recreating objectUrl on window focus/restore or reconnect, which resets react-doc-viewer's PDF numPages to 0.
    refetchOnWindowFocus: false,
    refetchOnReconnect: (query) => !query.state.data?.blob,
  });
}
