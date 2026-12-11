import { useQuery } from "@tanstack/react-query";
import { getQueryClient } from "../../app/queryClient.ts";
import { canvasQueryKeys, revalidateQueriesAndWait } from "../../lib/canvas/queries.ts";
import { getDeletedCalendarEventUids, getStoredCustomEvents } from "../../lib/storage/db.ts";

export function useCustomCalendarEvents() {
  return useQuery({
    queryKey: ["calendar", "custom-events"],
    queryFn: getStoredCustomEvents,
  });
}

export function useDeletedCalendarUids() {
  return useQuery({
    queryKey: ["calendar", "deleted-uids"],
    queryFn: getDeletedCalendarEventUids,
  });
}

export function invalidateCustomCalendarEvents(): Promise<void> {
  return getQueryClient().invalidateQueries({ queryKey: ["calendar", "custom-events"] });
}

export function revalidateCalendarCanvasData(token: string): Promise<void> {
  return revalidateQueriesAndWait(getQueryClient(), [
    canvasQueryKeys.favoriteAssignments(token),
    canvasQueryKeys.favoriteCourses(token),
    canvasQueryKeys.userColors(token),
  ]);
}
