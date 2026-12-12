import { getStoredPat } from "../../lib/auth/canvasSession.ts";
import {
  deleteCalendarEventOnWorker,
  getCalendarEventsFromWorker,
  syncCalendarEventsOnWorker,
} from "../../lib/push/pushApi.ts";
import type {
  CalendarRepository,
  CalendarSnapshot,
  SaveCalendarChangesInput,
} from "./calendarRepository.ts";

async function getSnapshot(): Promise<CalendarSnapshot> {
  const token = getStoredPat() ?? "";
  const response = await getCalendarEventsFromWorker(token);
  return {
    synced: Boolean(response.synced),
    customEvents: Array.isArray(response.customEvents) ? response.customEvents : [],
    deletedEventUids: Array.isArray(response.deletedEventUids) ? response.deletedEventUids : [],
  };
}

async function saveChanges(changes: SaveCalendarChangesInput): Promise<CalendarSnapshot> {
  const token = getStoredPat() ?? "";
  const response = await syncCalendarEventsOnWorker(token, {
    ...(changes.customEvents ? { customEvents: [...changes.customEvents] } : {}),
    ...(changes.deletedEventUids ? { deletedEventUids: [...changes.deletedEventUids] } : {}),
    ...(changes.courseColors && Object.keys(changes.courseColors).length > 0
      ? { courseColors: { ...changes.courseColors } }
      : {}),
  });
  return {
    synced: response.synced ?? true,
    customEvents: Array.isArray(response.customEvents) ? response.customEvents : [],
    deletedEventUids: Array.isArray(response.deletedEventUids) ? response.deletedEventUids : [],
  };
}

async function deleteEvent(uid: string): Promise<void> {
  const token = getStoredPat() ?? "";
  await deleteCalendarEventOnWorker(token, uid);
}

export const remoteCalendarRepository: CalendarRepository = {
  source: "remote",
  getSnapshot,
  saveChanges,
  deleteEvent,
};
