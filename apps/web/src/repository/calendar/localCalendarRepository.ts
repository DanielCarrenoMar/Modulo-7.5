import { parseCustomEventIdFromUid } from "@modulo7/shared";
import {
  addDeletedCalendarEventUid,
  deleteCustomEvent,
  getAllStoredCustomEvents,
  getDeletedCalendarEventUids,
  mergeCustomEvents,
  mergeDeletedCalendarEventUids,
} from "../../lib/storage/db.ts";
import type {
  CalendarRepository,
  CalendarSnapshot,
  SaveCalendarChangesInput,
} from "./calendarRepository.ts";

async function getSnapshot(): Promise<CalendarSnapshot> {
  const [customEvents, deletedEventUids] = await Promise.all([
    getAllStoredCustomEvents(),
    getDeletedCalendarEventUids(),
  ]);
  return {
    synced: true,
    customEvents,
    deletedEventUids,
  };
}

async function saveChanges(changes: SaveCalendarChangesInput): Promise<CalendarSnapshot> {
  if (changes.customEvents && changes.customEvents.length > 0) {
    await mergeCustomEvents(changes.customEvents);
  }
  if (changes.deletedEventUids && changes.deletedEventUids.length > 0) {
    await mergeDeletedCalendarEventUids(changes.deletedEventUids);
  }
  return getSnapshot();
}

async function deleteEvent(uid: string): Promise<void> {
  const customEventId = parseCustomEventIdFromUid(uid);
  if (customEventId !== null) {
    await deleteCustomEvent(customEventId);
    return;
  }
  await addDeletedCalendarEventUid(uid);
}

export const localCalendarRepository: CalendarRepository = {
  source: "local",
  getSnapshot,
  saveChanges,
  deleteEvent,
};
