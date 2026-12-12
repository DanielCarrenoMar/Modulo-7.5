import type { CustomCalendarEvent } from "@modulo7/shared";
import { getQueryClient } from "../app/queryClient.ts";
import {
  deleteCalendarEventOptimistically,
  saveCustomEventsOptimistically,
  type SaveCustomEventsOptimisticallyOptions,
} from "../lib/sync/calendarSync.ts";

export function setCustomCalendarEventsCache(events: CustomCalendarEvent[]): void {
  getQueryClient().setQueryData<CustomCalendarEvent[]>(["calendar", "custom-events"], events);
}

export function setDeletedCalendarEventUidsCache(uids: string[]): void {
  getQueryClient().setQueryData<string[]>(["calendar", "deleted-uids"], uids);
}

export async function invalidateCalendarSyncQueries(): Promise<void> {
  const queryClient = getQueryClient();
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ["calendar", "deleted-uids"] }),
    queryClient.invalidateQueries({ queryKey: ["calendar", "custom-events"] }),
  ]);
}

export function saveCustomCalendarEvents(
  options: Omit<SaveCustomEventsOptimisticallyOptions, "queryClient">,
): Promise<CustomCalendarEvent[]> {
  return saveCustomEventsOptimistically({
    ...options,
    queryClient: getQueryClient(),
  });
}

export function deleteCalendarEvent(uid: string, token: string): Promise<void> {
  return deleteCalendarEventOptimistically({
    uid,
    token,
    queryClient: getQueryClient(),
  });
}
