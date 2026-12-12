import { isActiveCustomEvent } from "@modulo7/shared";
import { useQuery } from "@tanstack/react-query";
import { getQueryClient } from "../../app/queryClient.ts";
import { canvasQueryKeys, revalidateQueriesAndWait } from "../../lib/canvas/queries.ts";
import { localCalendarRepository } from "../../repository/calendar/localCalendarRepository.ts";

export function useCustomCalendarEvents() {
  return useQuery({
    queryKey: ["calendar", "custom-events"],
    queryFn: async () => {
      const snapshot = await localCalendarRepository.getSnapshot();
      return snapshot.customEvents.filter(isActiveCustomEvent);
    },
  });
}

export function useDeletedCalendarUids() {
  return useQuery({
    queryKey: ["calendar", "deleted-uids"],
    queryFn: async () => {
      const snapshot = await localCalendarRepository.getSnapshot();
      return snapshot.deletedEventUids;
    },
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
