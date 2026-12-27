import {
  findDuplicateExtractedEventTombstones,
  formatCustomEventUid,
  isActiveCustomEvent,
  mergeCustomCalendarEvents,
  resolveNewerCustomEvent,
  type CustomCalendarEvent,
} from "@modulo7/shared";
import { getStoredPat } from "../auth/canvasSession.ts";
import { getNavigatorOnline } from "../platform/connectivity.ts";
import {
  calendarEventsBus,
  type CalendarEventsBus,
  type CalendarEventsSubscriber,
} from "./calendarEventsBus.ts";
import type { CalendarRepository } from "./calendarRepository.ts";
import { localCalendarRepository } from "./localCalendarRepository.ts";
import { remoteCalendarRepository } from "./remoteCalendarRepository.ts";
import {
  addPendingDeletedCustomEventId,
  addPendingUpdatedCustomEventId,
  getPendingDeletedCustomEventIds,
  getPendingUpdatedCustomEventIds,
  removePendingDeletedCustomEventId,
  removePendingUpdatedCustomEventId,
} from "./db.ts";
import { setStoredServerSyncEnabled } from "../ui/preferences/preferencesStore.ts";

export interface CalendarEventsSyncResult {
  deletedEventUids: string[];
  customEvents: CustomCalendarEvent[];
}

const inFlightCalendarSyncByToken = new Map<string, Promise<CalendarEventsSyncResult>>();

export interface RemoteCalendarSyncSubscriberOptions {
  remoteRepository?: CalendarRepository;
  bus?: CalendarEventsBus;
  isOnline?: () => boolean;
  getToken?: () => string;
}

/**
 * Creates a calendar events bus subscriber that tracks pending outbox IDs in IndexedDB
 * and pushes local calendar mutations to the remote worker repository in the background.
 */
export function createRemoteCalendarSyncSubscriber(
  options: RemoteCalendarSyncSubscriberOptions = {},
): CalendarEventsSubscriber {
  const remoteRepository = options.remoteRepository ?? remoteCalendarRepository;
  const isOnline = options.isOnline ?? getNavigatorOnline;
  const getToken = options.getToken ?? (() => getStoredPat() ?? "");

  return async (event) => {
    if (event.source !== "local") {
      return;
    }

    if (event.type === "upserted") {
      if (event.events.length === 0) {
        return;
      }

      for (const item of event.events) {
        await addPendingUpdatedCustomEventId(item.id);
      }

      const resolvedToken = event.token ?? getToken();
      if (event.shouldSyncWithServer !== false && resolvedToken && isOnline()) {
        void remoteRepository
          .saveChanges({
            customEvents: event.events,
            ...(event.courseColors && Object.keys(event.courseColors).length > 0
              ? { courseColors: event.courseColors }
              : {}),
          })
          .then(async () => {
            for (const item of event.events) {
              await removePendingUpdatedCustomEventId(item.id);
            }
          })
          .catch(() => {
            // Keep pending IDs so the next sync retries.
          });
      }
      return;
    }

    if (event.type === "deleted") {
      const resolvedToken = event.token ?? getToken();
      if (event.customEventId !== null) {
        const customEventId = event.customEventId;
        await removePendingUpdatedCustomEventId(customEventId);
        await addPendingDeletedCustomEventId(customEventId);

        if (resolvedToken && isOnline()) {
          void remoteRepository
            .deleteEvent(event.uid)
            .then(() => removePendingDeletedCustomEventId(customEventId))
            .catch(() => {
              // Keep pending deletion ID so the next sync retries.
            });
        }
        return;
      }

      if (resolvedToken && isOnline()) {
        void remoteRepository.deleteEvent(event.uid).catch(() => {
          // Keep local deletion even if network sync fails; it reconciles on reconnect.
        });
      }
    }
  };
}

export function registerRemoteCalendarSyncSubscriber(
  options: RemoteCalendarSyncSubscriberOptions = {},
): () => void {
  const bus = options.bus ?? calendarEventsBus;
  return bus.subscribe(createRemoteCalendarSyncSubscriber(options));
}

export interface SyncCalendarEventsOptions {
  localRepository?: CalendarRepository;
  remoteRepository?: CalendarRepository;
  bus?: CalendarEventsBus;
}

export async function syncCalendarEventsWithWorker(
  token: string,
  options?: SyncCalendarEventsOptions,
): Promise<CalendarEventsSyncResult> {
  const canDedupeDefault =
    !options?.localRepository && !options?.remoteRepository && !options?.bus;
  if (canDedupeDefault) {
    const existingInFlight = inFlightCalendarSyncByToken.get(token);
    if (existingInFlight) {
      return existingInFlight;
    }
  }

  const localRepository = options?.localRepository ?? localCalendarRepository;
  const remoteRepository = options?.remoteRepository ?? remoteCalendarRepository;
  const bus = options?.bus ?? calendarEventsBus;
  const syncPromise = runSyncCalendarEventsWithWorker(token, localRepository, remoteRepository, bus);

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
  bus: CalendarEventsBus,
): Promise<CalendarEventsSyncResult> {
  const [localSnapshot, pendingDeletedCustomIds, pendingUpdatedCustomIds] = await Promise.all([
    localRepository.getSnapshot(),
    getPendingDeletedCustomEventIds(),
    getPendingUpdatedCustomEventIds(),
  ]);
  const localDeleted = localSnapshot.deletedEventUids;
  let localAllCustomEvents = localSnapshot.customEvents;
  let localActiveCustomEvents = localAllCustomEvents.filter(isActiveCustomEvent);
  if (!token || !getNavigatorOnline()) {
    const localDuplicateTombstones = findDuplicateExtractedEventTombstones(localAllCustomEvents);
    if (localDuplicateTombstones.length > 0) {
      const dedupedSnapshot = await localRepository.saveChanges({
        customEvents: localDuplicateTombstones,
      });
      localAllCustomEvents = dedupedSnapshot.customEvents;
      localActiveCustomEvents = localAllCustomEvents.filter(isActiveCustomEvent);
    }
    return {
      deletedEventUids: localDeleted,
      customEvents: localActiveCustomEvents,
    };
  }

  let result: CalendarEventsSyncResult = {
    deletedEventUids: localDeleted,
    customEvents: localActiveCustomEvents,
  };
  let remoteSynced = false;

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
      const localDuplicateTombstones = findDuplicateExtractedEventTombstones(localAllCustomEvents);
      if (localDuplicateTombstones.length > 0) {
        const dedupedSnapshot = await localRepository.saveChanges({
          customEvents: localDuplicateTombstones,
        });
        localAllCustomEvents = dedupedSnapshot.customEvents;
        localActiveCustomEvents = localAllCustomEvents.filter(isActiveCustomEvent);
      }
      result = {
        deletedEventUids: localDeleted,
        customEvents: localActiveCustomEvents,
      };
    } else {
      remoteSynced = true;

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
      const allRemoteCustomIds = new Set(remote.customEvents.map((event) => event.id));
      const remoteCustomEvents = remote.customEvents.filter(
        (event) =>
          !remainingPendingDeletedCustomIds.has(event.id) &&
          !remainingPendingUpdatedCustomIds.has(event.id),
      );

      let mergedLocalSnapshot = await localRepository.saveChanges({
        deletedEventUids: remoteDeleted,
        customEvents: remoteCustomEvents,
      });
      const duplicateTombstones = findDuplicateExtractedEventTombstones(
        mergedLocalSnapshot.customEvents,
      );
      const duplicateTombstoneIds = new Set(duplicateTombstones.map((event) => event.id));
      if (duplicateTombstones.length > 0) {
        mergedLocalSnapshot = await localRepository.saveChanges({
          customEvents: duplicateTombstones,
        });
      }
      const mergedDeleted = mergedLocalSnapshot.deletedEventUids;
      const mergedActiveCustomEvents = mergedLocalSnapshot.customEvents.filter(isActiveCustomEvent);

      const remoteDeletedSet = new Set(remoteDeleted);
      const hasPendingLocalDeletions = localDeleted.some((uid) => !remoteDeletedSet.has(uid));

      const effectiveLocalAllCustomEvents =
        duplicateTombstones.length > 0
          ? mergeCustomCalendarEvents(latestLocalAllCustomEvents, duplicateTombstones)
          : latestLocalAllCustomEvents;
      const remoteCustomById = new Map(remoteCustomEvents.map((event) => [event.id, event]));
      const customEventsToPush = effectiveLocalAllCustomEvents.filter((localEvent) => {
        if (remainingPendingDeletedCustomIds.has(localEvent.id)) {
          return false;
        }
        if (duplicateTombstoneIds.has(localEvent.id) && allRemoteCustomIds.has(localEvent.id)) {
          return true;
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
          effectiveLocalAllCustomEvents,
          remoteCustomEvents,
        ).filter(
          (event) =>
            !remainingPendingDeletedCustomIds.has(event.id) &&
            (isActiveCustomEvent(event) || allRemoteCustomIds.has(event.id)),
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
          result = {
            deletedEventUids: hasUpdatedDeleted ? finalSnapshot.deletedEventUids : mergedDeleted,
            customEvents: hasUpdatedCustom
              ? finalSnapshot.customEvents.filter(isActiveCustomEvent)
              : mergedActiveCustomEvents,
          };
        } else {
          result = {
            deletedEventUids: mergedDeleted,
            customEvents: mergedActiveCustomEvents,
          };
        }
      } else {
        result = {
          deletedEventUids: mergedDeleted,
          customEvents: mergedActiveCustomEvents,
        };
      }
    }
  } catch {
    result = {
      deletedEventUids: localDeleted,
      customEvents: localActiveCustomEvents,
    };
  }

  await bus.publish({
    type: "synced",
    source: "remote",
    customEvents: result.customEvents,
    deletedEventUids: result.deletedEventUids,
    remoteSynced,
  });

  return result;
}
