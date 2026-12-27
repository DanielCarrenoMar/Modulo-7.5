import {
  isActiveCustomEvent,
  parseCustomEventIdFromUid,
  type CanvasCourse,
  type CustomCalendarEvent,
} from "@modulo7/shared";
import { getQueryClient } from "../../app/queryClient.ts";
import { clearCourseEvalAssociations } from "../../features/ai/extractEvents/autoExtractStore.ts";
import { getStoredPat } from "../auth/canvasSession.ts";
import { clearCalendarEventsOnWorker } from "../platform/pushApi.ts";
import type { CalendarRepository } from "./calendarRepository.ts";
import { calendarEventsBus, type CalendarEventsBus } from "./calendarEventsBus.ts";
import { clearStoredCalendarEventsData } from "./db.ts";
import { localCalendarRepository } from "./localCalendarRepository.ts";

export interface SaveCustomCalendarEventsOptions {
  events: readonly CustomCalendarEvent[];
  token: string;
  courseColors?: Readonly<Record<number, string>>;
  shouldSyncWithServer?: boolean;
  currentCourses?: readonly CanvasCourse[];
  localRepository?: CalendarRepository;
  bus?: CalendarEventsBus;
}

export interface DeleteCalendarEventOptions {
  localRepository?: CalendarRepository;
  bus?: CalendarEventsBus;
}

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

/**
 * Persists custom events locally, updates React Query immediately, and publishes
 * an `upserted` event so subscribers (remote storage, Grader, etc.) react independently.
 */
export async function saveCustomCalendarEvents({
  events,
  token,
  courseColors,
  shouldSyncWithServer = true,
  currentCourses,
  localRepository = localCalendarRepository,
  bus = calendarEventsBus,
}: SaveCustomCalendarEventsOptions): Promise<CustomCalendarEvent[]> {
  if (events.length === 0) {
    return [];
  }

  const nowIso = (Reflect.construct(Date, []) as Date).toISOString();
  const normalizedEvents: CustomCalendarEvent[] = events.map((event) => ({
    ...event,
    updatedAt: event.updatedAt ?? nowIso,
    deletedAt: event.deletedAt ?? null,
  }));

  const localSnapshot = await localRepository.saveChanges({
    customEvents: normalizedEvents,
  });
  const snapshotActiveEvents = localSnapshot.customEvents.filter(isActiveCustomEvent);
  const activeEvents = normalizedEvents.filter(isActiveCustomEvent);
  const tombstones = normalizedEvents.filter((event) => !isActiveCustomEvent(event));

  getQueryClient().setQueryData<CustomCalendarEvent[]>(
    ["calendar", "custom-events"],
    snapshotActiveEvents,
  );

  await bus.publish({
    type: "upserted",
    source: "local",
    events: normalizedEvents,
    activeEvents,
    tombstones,
    snapshotActiveEvents,
    token,
    ...(courseColors && Object.keys(courseColors).length > 0 ? { courseColors } : {}),
    ...(currentCourses ? { currentCourses } : {}),
    shouldSyncWithServer,
  });

  return snapshotActiveEvents;
}

/**
 * Deletes a calendar event locally, updates React Query immediately, and publishes
 * a `deleted` event so subscribers (e.g. remote storage) react independently.
 */
export async function deleteCalendarEvent(
  uid: string,
  token: string,
  options?: DeleteCalendarEventOptions,
): Promise<void> {
  const localRepository = options?.localRepository ?? localCalendarRepository;
  const bus = options?.bus ?? calendarEventsBus;
  const queryClient = getQueryClient();
  const customEventId = parseCustomEventIdFromUid(uid);

  await localRepository.deleteEvent(uid);
  if (customEventId !== null) {
    const localSnapshot = await localRepository.getSnapshot();
    const remaining = localSnapshot.customEvents.filter(isActiveCustomEvent);
    queryClient.setQueryData<CustomCalendarEvent[]>(["calendar", "custom-events"], remaining);
  } else {
    queryClient.setQueryData<string[]>(["calendar", "deleted-uids"], (previous = []) =>
      previous.includes(uid) ? previous : [...previous, uid],
    );
  }

  await bus.publish({
    type: "deleted",
    source: "local",
    uid,
    customEventId,
    token,
  });
}

export async function wipeAllCalendarEventsData(options?: {
  bus?: CalendarEventsBus;
}): Promise<{ remoteDeleted: boolean }> {
  const bus = options?.bus ?? calendarEventsBus;
  const token = getStoredPat();
  let remoteDeleted = false;

  if (token) {
    await clearCalendarEventsOnWorker(token);
    remoteDeleted = true;
  }

  await clearStoredCalendarEventsData();
  clearCourseEvalAssociations();
  setCustomCalendarEventsCache([]);
  setDeletedCalendarEventUidsCache([]);
  await invalidateCalendarSyncQueries();

  await bus.publish({
    type: "wiped",
    source: "local",
  });

  return { remoteDeleted };
}
