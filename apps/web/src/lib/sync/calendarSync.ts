import {
  formatCustomEventUid,
  isActiveCustomEvent,
  mergeCustomCalendarEvents,
  parseCustomEventIdFromUid,
  resolveNewerCustomEvent,
  type CustomCalendarEvent,
} from "@modulo7/shared";
import type { QueryClient } from "@tanstack/react-query";
import { getNavigatorOnline } from "../pwa/connectivity.ts";
import {
  deleteCalendarEventOnWorker,
  getCalendarEventsFromWorker,
  syncCalendarEventsOnWorker,
} from "../push/pushApi.ts";
import {
  addDeletedCalendarEventUid,
  addPendingDeletedCustomEventId,
  addPendingUpdatedCustomEventId,
  deleteCustomEvent,
  getAllStoredCustomEvents,
  getDeletedCalendarEventUids,
  getPendingDeletedCustomEventIds,
  getPendingUpdatedCustomEventIds,
  mergeCustomEvents,
  mergeDeletedCalendarEventUids,
  removePendingDeletedCustomEventId,
  removePendingUpdatedCustomEventId,
  updateCustomEvent,
} from "../storage/db.ts";
import { setStoredServerSyncEnabled } from "../storage/preferences.ts";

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

  const nextActiveEvents =
    normalizedEvents.length === 1 && normalizedEvents[0]
      ? await updateCustomEvent(normalizedEvents[0])
      : await mergeCustomEvents(normalizedEvents);

  for (const event of normalizedEvents) {
    await addPendingUpdatedCustomEventId(event.id);
  }

  queryClient?.setQueryData<CustomCalendarEvent[]>(["calendar", "custom-events"], nextActiveEvents);

  if (shouldSyncWithServer && token && getNavigatorOnline()) {
    void syncCalendarEventsOnWorker(token, {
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
}

/**
 * Deletes a calendar event locally first, registers pending sync state, updates React Query
 * immediately, and deletes on the worker in the background without blocking the caller.
 */
export async function deleteCalendarEventOptimistically({
  uid,
  token,
  queryClient,
}: DeleteCalendarEventOptimisticallyOptions): Promise<void> {
  const customEventId = parseCustomEventIdFromUid(uid);
  if (customEventId !== null) {
    const remaining = await deleteCustomEvent(customEventId);
    await removePendingUpdatedCustomEventId(customEventId);
    await addPendingDeletedCustomEventId(customEventId);
    queryClient.setQueryData<CustomCalendarEvent[]>(["calendar", "custom-events"], remaining);

    if (token && getNavigatorOnline()) {
      void deleteCalendarEventOnWorker(token, uid)
        .then(() => removePendingDeletedCustomEventId(customEventId))
        .catch(() => {
          // Keep pending deletion ID so the next sync retries.
        });
    }
    return;
  }

  await addDeletedCalendarEventUid(uid);
  queryClient.setQueryData<string[]>(["calendar", "deleted-uids"], (previous = []) =>
    previous.includes(uid) ? previous : [...previous, uid],
  );
  if (token && getNavigatorOnline()) {
    void deleteCalendarEventOnWorker(token, uid).catch(() => {
      // Keep local deletion even if network sync fails; it reconciles on reconnect.
    });
  }
}

export async function syncCalendarEventsWithWorker(
  token: string,
): Promise<CalendarEventsSyncResult> {
  const existingInFlight = inFlightCalendarSyncByToken.get(token);
  if (existingInFlight) {
    return existingInFlight;
  }

  const syncPromise = runSyncCalendarEventsWithWorker(token).finally(() => {
    inFlightCalendarSyncByToken.delete(token);
  });
  inFlightCalendarSyncByToken.set(token, syncPromise);
  return syncPromise;
}

async function runSyncCalendarEventsWithWorker(token: string): Promise<CalendarEventsSyncResult> {
  const [localDeleted, localAllCustomEvents, pendingDeletedCustomIds, pendingUpdatedCustomIds] =
    await Promise.all([
      getDeletedCalendarEventUids(),
      getAllStoredCustomEvents(),
      getPendingDeletedCustomEventIds(),
      getPendingUpdatedCustomEventIds(),
    ]);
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
        await deleteCalendarEventOnWorker(token, formatCustomEventUid(eventId));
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
        await syncCalendarEventsOnWorker(token, { customEvents: pendingUpdatedToPush });
        for (const event of pendingUpdatedToPush) {
          await removePendingUpdatedCustomEventId(event.id);
          remainingPendingUpdatedCustomIds.delete(event.id);
        }
      } catch {
        // Keep pending so remote GET does not overwrite local edits before sync succeeds.
      }
    }

    const remote = await getCalendarEventsFromWorker(token);
    if (!remote.synced) {
      return {
        deletedEventUids: localDeleted,
        customEvents: localActiveCustomEvents,
      };
    }

    // Re-read pending sets and local events in case an optimistic mutation happened while GET was in flight.
    const [latestPendingDeletedIds, latestPendingUpdatedIds, latestLocalAllCustomEvents] =
      await Promise.all([
        getPendingDeletedCustomEventIds(),
        getPendingUpdatedCustomEventIds(),
        getAllStoredCustomEvents(),
      ]);
    for (const id of latestPendingDeletedIds) {
      remainingPendingDeletedCustomIds.add(id);
    }
    for (const id of latestPendingUpdatedIds) {
      remainingPendingUpdatedCustomIds.add(id);
    }

    setStoredServerSyncEnabled(true);
    const remoteDeleted = Array.isArray(remote.deletedEventUids) ? remote.deletedEventUids : [];
    const remoteCustomEvents = Array.isArray(remote.customEvents)
      ? remote.customEvents.filter(
          (event) =>
            !remainingPendingDeletedCustomIds.has(event.id) &&
            !remainingPendingUpdatedCustomIds.has(event.id),
        )
      : [];

    const [mergedDeleted, mergedActiveCustomEvents] = await Promise.all([
      mergeDeletedCalendarEventUids(remoteDeleted),
      mergeCustomEvents(remoteCustomEvents),
    ]);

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
      const updated = await syncCalendarEventsOnWorker(token, {
        ...(hasPendingLocalDeletions ? { deletedEventUids: mergedDeleted } : {}),
        ...(customEventsToPush.length > 0 ? { customEvents: mergedAllForPush } : {}),
      });
      const finalDeleted =
        Array.isArray(updated.deletedEventUids) && updated.deletedEventUids.length > 0
          ? await mergeDeletedCalendarEventUids(updated.deletedEventUids)
          : mergedDeleted;
      const updatedCustomEvents = Array.isArray(updated.customEvents)
        ? updated.customEvents.filter((event) => !remainingPendingDeletedCustomIds.has(event.id))
        : [];
      const finalCustomEvents =
        updatedCustomEvents.length > 0
          ? await mergeCustomEvents(updatedCustomEvents)
          : mergedActiveCustomEvents;

      return {
        deletedEventUids: finalDeleted,
        customEvents: finalCustomEvents,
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
