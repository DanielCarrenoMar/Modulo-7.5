import {
  formatCustomEventUid,
  isActiveCustomEvent,
  mergeCustomCalendarEvents,
  parseCustomEventIdFromUid,
  resolveNewerCustomEvent,
  type CustomCalendarEvent,
} from "@modulo7/shared";
import type { QueryClient } from "@tanstack/react-query";
import type { CalendarRepository } from "../../repository/calendar/calendarRepository.ts";
import { localCalendarRepository } from "../../repository/calendar/localCalendarRepository.ts";
import { remoteCalendarRepository } from "../../repository/calendar/remoteCalendarRepository.ts";
import { getNavigatorOnline } from "../pwa/connectivity.ts";
import {
  addPendingDeletedCustomEventId,
  addPendingUpdatedCustomEventId,
  getPendingDeletedCustomEventIds,
  getPendingUpdatedCustomEventIds,
  removePendingDeletedCustomEventId,
  removePendingUpdatedCustomEventId,
} from "../storage/db.ts";
import { setStoredServerSyncEnabled } from "../preferences/preferencesStore.ts";

export interface CalendarEventsSyncResult {
  deletedEventUids: string[];
  customEvents: CustomCalendarEvent[];
}

const inFlightCalendarSyncByToken = new Map<string, Promise<CalendarEventsSyncResult>>();

export interface SaveCustomEventsOptimisticallyOptions {
  events: readonly CustomCalendarEvent[];
  token: string;
  queryClient?: QueryClient;
  courseColors?: Readonly<Record<number, string>>;
  shouldSyncWithServer?: boolean;
  localRepository?: CalendarRepository;
  remoteRepository?: CalendarRepository;
}

/**
 * Persists custom events locally first, marks them pending for retry, updates React Query
 * immediately, and syncs to the worker in the background without blocking the caller.
 */
export async function saveCustomEventsOptimistically({
  events,
  token,
  queryClient,
  courseColors,
  shouldSyncWithServer = true,
  localRepository = localCalendarRepository,
  remoteRepository = remoteCalendarRepository,
}: SaveCustomEventsOptimisticallyOptions): Promise<CustomCalendarEvent[]> {
  if (events.length === 0) {
    return [];
  }

  const nowIso = Reflect.construct(Date, []).toISOString();
  const normalizedEvents: CustomCalendarEvent[] = events.map((event) => ({
    ...event,
    updatedAt: event.updatedAt ?? nowIso,
    deletedAt: event.deletedAt ?? null,
  }));

  const localSnapshot = await localRepository.saveChanges({
    customEvents: normalizedEvents,
  });
  const nextActiveEvents = localSnapshot.customEvents.filter(isActiveCustomEvent);

  for (const event of normalizedEvents) {
    await addPendingUpdatedCustomEventId(event.id);
  }

  queryClient?.setQueryData<CustomCalendarEvent[]>(["calendar", "custom-events"], nextActiveEvents);

  if (shouldSyncWithServer && token && getNavigatorOnline()) {
    void remoteRepository
      .saveChanges({
        customEvents: normalizedEvents,
        ...(courseColors && Object.keys(courseColors).length > 0 ? { courseColors } : {}),
      })
      .then(async () => {
        for (const event of normalizedEvents) {
          await removePendingUpdatedCustomEventId(event.id);
        }
      })
      .catch(() => {
        // Keep pending IDs so the next sync retries.
      });
  }

  return nextActiveEvents;
}

export interface DeleteCalendarEventOptimisticallyOptions {
  uid: string;
  token: string;
  queryClient: QueryClient;
  localRepository?: CalendarRepository;
  remoteRepository?: CalendarRepository;
}

/**
 * Deletes a calendar event locally first, registers pending sync state, updates React Query
 * immediately, and deletes on the worker in the background without blocking the caller.
 */
export async function deleteCalendarEventOptimistically({
  uid,
  token,
  queryClient,
  localRepository = localCalendarRepository,
  remoteRepository = remoteCalendarRepository,
}: DeleteCalendarEventOptimisticallyOptions): Promise<void> {
  const customEventId = parseCustomEventIdFromUid(uid);
  if (customEventId !== null) {
    await localRepository.deleteEvent(uid);
    const localSnapshot = await localRepository.getSnapshot();
    const remaining = localSnapshot.customEvents.filter(isActiveCustomEvent);
    await removePendingUpdatedCustomEventId(customEventId);
    await addPendingDeletedCustomEventId(customEventId);
    queryClient.setQueryData<CustomCalendarEvent[]>(["calendar", "custom-events"], remaining);

    if (token && getNavigatorOnline()) {
      void remoteRepository
        .deleteEvent(uid)
        .then(() => removePendingDeletedCustomEventId(customEventId))
        .catch(() => {
          // Keep pending deletion ID so the next sync retries.
        });
    }
    return;
  }

  await localRepository.deleteEvent(uid);
  queryClient.setQueryData<string[]>(["calendar", "deleted-uids"], (previous = []) =>
    previous.includes(uid) ? previous : [...previous, uid],
  );
  if (token && getNavigatorOnline()) {
    void remoteRepository.deleteEvent(uid).catch(() => {
      // Keep local deletion even if network sync fails; it reconciles on reconnect.
    });
  }
}

export interface SyncCalendarEventsOptions {
  localRepository?: CalendarRepository;
  remoteRepository?: CalendarRepository;
}

export async function syncCalendarEventsWithWorker(
  token: string,
  options?: SyncCalendarEventsOptions,
): Promise<CalendarEventsSyncResult> {
  const canDedupeDefault = !options?.localRepository && !options?.remoteRepository;
  if (canDedupeDefault) {
    const existingInFlight = inFlightCalendarSyncByToken.get(token);
    if (existingInFlight) {
      return existingInFlight;
    }
  }

  const localRepository = options?.localRepository ?? localCalendarRepository;
  const remoteRepository = options?.remoteRepository ?? remoteCalendarRepository;
  const syncPromise = runSyncCalendarEventsWithWorker(token, localRepository, remoteRepository);

  if (canDedupeDefault) {
    const trackedPromise = syncPromise.finally(() => {
      inFlightCalendarSyncByToken.delete(token);
    });
    inFlightCalendarSyncByToken.set(token, trackedPromise);
    return trackedPromise;
  }

  return syncPromise;
}

async function runSyncCalendarEventsWithWorker(
  token: string,
  localRepository: CalendarRepository,
  remoteRepository: CalendarRepository,
): Promise<CalendarEventsSyncResult> {
  const [localSnapshot, pendingDeletedCustomIds, pendingUpdatedCustomIds] = await Promise.all([
    localRepository.getSnapshot(),
    getPendingDeletedCustomEventIds(),
    getPendingUpdatedCustomEventIds(),
  ]);
  const localDeleted = localSnapshot.deletedEventUids;
  const localAllCustomEvents = localSnapshot.customEvents;
  const localActiveCustomEvents = localAllCustomEvents.filter(isActiveCustomEvent);
  if (!token || !getNavigatorOnline()) {
    return {
      deletedEventUids: localDeleted,
      customEvents: localActiveCustomEvents,
    };
  }

  try {
    const remainingPendingDeletedCustomIds = new Set(pendingDeletedCustomIds);
    for (const eventId of pendingDeletedCustomIds) {
      try {
        await remoteRepository.deleteEvent(formatCustomEventUid(eventId));
        await removePendingDeletedCustomEventId(eventId);
        remainingPendingDeletedCustomIds.delete(eventId);
      } catch {
        // Keep pending so remote GET does not resurrect it before deletion succeeds.
      }
    }

    const remainingPendingUpdatedCustomIds = new Set(pendingUpdatedCustomIds);
    const pendingUpdatedToPush = localAllCustomEvents.filter(
      (event) =>
        remainingPendingUpdatedCustomIds.has(event.id) &&
        !remainingPendingDeletedCustomIds.has(event.id),
    );
    if (pendingUpdatedToPush.length > 0) {
      try {
        await remoteRepository.saveChanges({ customEvents: pendingUpdatedToPush });
        for (const event of pendingUpdatedToPush) {
          await removePendingUpdatedCustomEventId(event.id);
          remainingPendingUpdatedCustomIds.delete(event.id);
        }
      } catch {
        // Keep pending so remote GET does not overwrite local edits before sync succeeds.
      }
    }

    const remote = await remoteRepository.getSnapshot();
    if (!remote.synced) {
      return {
        deletedEventUids: localDeleted,
        customEvents: localActiveCustomEvents,
      };
    }

    // Re-read pending sets and local events in case an optimistic mutation happened while GET was in flight.
    const [latestPendingDeletedIds, latestPendingUpdatedIds, latestLocalSnapshot] =
      await Promise.all([
        getPendingDeletedCustomEventIds(),
        getPendingUpdatedCustomEventIds(),
        localRepository.getSnapshot(),
      ]);
    const latestLocalAllCustomEvents = latestLocalSnapshot.customEvents;
    for (const id of latestPendingDeletedIds) {
      remainingPendingDeletedCustomIds.add(id);
    }
    for (const id of latestPendingUpdatedIds) {
      remainingPendingUpdatedCustomIds.add(id);
    }

    setStoredServerSyncEnabled(true);
    const remoteDeleted = remote.deletedEventUids;
    const remoteCustomEvents = remote.customEvents.filter(
      (event) =>
        !remainingPendingDeletedCustomIds.has(event.id) &&
        !remainingPendingUpdatedCustomIds.has(event.id),
    );

    const mergedLocalSnapshot = await localRepository.saveChanges({
      deletedEventUids: remoteDeleted,
      customEvents: remoteCustomEvents,
    });
    const mergedDeleted = mergedLocalSnapshot.deletedEventUids;
    const mergedActiveCustomEvents = mergedLocalSnapshot.customEvents.filter(isActiveCustomEvent);

    const remoteDeletedSet = new Set(remoteDeleted);
    const hasPendingLocalDeletions = localDeleted.some((uid) => !remoteDeletedSet.has(uid));

    const remoteCustomById = new Map(remoteCustomEvents.map((event) => [event.id, event]));
    const customEventsToPush = latestLocalAllCustomEvents.filter((localEvent) => {
      if (remainingPendingDeletedCustomIds.has(localEvent.id)) {
        return false;
      }
      const remoteEvent = remoteCustomById.get(localEvent.id);
      if (!remoteEvent) {
        return isActiveCustomEvent(localEvent);
      }
      return (
        resolveNewerCustomEvent(remoteEvent, localEvent) === localEvent &&
        JSON.stringify(remoteEvent) !== JSON.stringify(localEvent)
      );
    });

    if (hasPendingLocalDeletions || customEventsToPush.length > 0) {
      const mergedAllForPush = mergeCustomCalendarEvents(
        latestLocalAllCustomEvents,
        remoteCustomEvents,
      ).filter(
        (event) =>
          !remainingPendingDeletedCustomIds.has(event.id) &&
          (isActiveCustomEvent(event) || remoteCustomById.has(event.id)),
      );
      const updated = await remoteRepository.saveChanges({
        ...(hasPendingLocalDeletions ? { deletedEventUids: mergedDeleted } : {}),
        ...(customEventsToPush.length > 0 ? { customEvents: mergedAllForPush } : {}),
      });
      const updatedCustomEvents = updated.customEvents.filter(
        (event) => !remainingPendingDeletedCustomIds.has(event.id),
      );
      const hasUpdatedDeleted = updated.deletedEventUids.length > 0;
      const hasUpdatedCustom = updatedCustomEvents.length > 0;
      if (hasUpdatedDeleted || hasUpdatedCustom) {
        const finalSnapshot = await localRepository.saveChanges({
          ...(hasUpdatedDeleted ? { deletedEventUids: updated.deletedEventUids } : {}),
          ...(hasUpdatedCustom ? { customEvents: updatedCustomEvents } : {}),
        });
        return {
          deletedEventUids: hasUpdatedDeleted ? finalSnapshot.deletedEventUids : mergedDeleted,
          customEvents: hasUpdatedCustom
            ? finalSnapshot.customEvents.filter(isActiveCustomEvent)
            : mergedActiveCustomEvents,
        };
      }

      return {
        deletedEventUids: mergedDeleted,
        customEvents: mergedActiveCustomEvents,
      };
    }

    return {
      deletedEventUids: mergedDeleted,
      customEvents: mergedActiveCustomEvents,
    };
  } catch {
    return {
      deletedEventUids: localDeleted,
      customEvents: localActiveCustomEvents,
    };
  }
}
