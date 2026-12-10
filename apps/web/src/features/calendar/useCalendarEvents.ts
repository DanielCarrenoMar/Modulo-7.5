import {
  applyCalendarEventOverrides,
  assignmentsToCalendarEvents,
  customEventsToCalendarEvents,
  parseCustomEventIdFromUid,
  type CalendarDeadlineEvent,
  type CalendarEventOverride,
  type CustomCalendarEvent,
} from "@modulo7/shared";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import {
  canvasQueryKeys,
  favoriteAssignmentsQueryOptions,
  favoriteCoursesQueryOptions,
  revalidateQueriesAndWait,
  userColorsQueryOptions,
} from "../../lib/canvas/queries.ts";
import { getNavigatorOnline } from "../../lib/pwa/connectivity.ts";
import { toast } from "../../lib/toast/toastStore.ts";
import { deleteCalendarEventOnWorker, syncCalendarEventsOnWorker } from "../../lib/push/pushApi.ts";
import {
  addDeletedCalendarEventUid,
  addPendingDeletedCustomEventId,
  addPendingUpdatedCustomEventId,
  deleteCustomEvent,
  getCalendarEventOverrides,
  getDeletedCalendarEventUids,
  getStoredCustomEvents,
  removeCalendarEventOverride,
  removePendingUpdatedCustomEventId,
  saveCalendarEventOverride,
  updateCustomEvent,
} from "../../lib/storage/db.ts";
import { usePat } from "../../lib/storage/preferences.ts";
import { syncCalendarEventsWithWorker } from "../../lib/sync/offlineSync.ts";
import {
  appleCalendarStrategy,
  detectCalendarPlatform,
  googleCalendarStrategy,
  icsFileCalendarStrategy,
  type CalendarIntegrationStrategy,
  type CalendarPlatform,
} from "./calendarIntegrationStrategy.ts";

export interface EditedCalendarEventFields {
  title: string;
  weightPercent: number | null;
  description: string | null;
  dueAt: string;
  dateInput: string;
}

export function selectCalendarStrategy(platform: CalendarPlatform): CalendarIntegrationStrategy {
  switch (platform) {
    case "android":
      return googleCalendarStrategy;
    case "ios":
      return appleCalendarStrategy;
    case "desktop":
      return icsFileCalendarStrategy;
  }
}

function buildCourseColorMap(
  customColors: Readonly<Record<string, string>> | undefined,
): Record<number, string> {
  const map: Record<number, string> = {};
  if (!customColors) {
    return map;
  }
  for (const [key, value] of Object.entries(customColors)) {
    const match = key.match(/^course_(\d+)$/);
    if (match && typeof value === "string" && value.trim().length > 0) {
      map[Number(match[1])] = value.trim();
    }
  }
  return map;
}

export async function commitCalendarEventDeletion(
  uid: string,
  token: string,
  queryClient: QueryClient,
): Promise<void> {
  const customEventId = parseCustomEventIdFromUid(uid);
  if (customEventId !== null) {
    const remaining = await deleteCustomEvent(customEventId);
    await removePendingUpdatedCustomEventId(customEventId);
    queryClient.setQueryData<CustomCalendarEvent[]>(["calendar", "custom-events"], remaining);
    if (token) {
      try {
        await deleteCalendarEventOnWorker(token, uid);
      } catch {
        await addPendingDeletedCustomEventId(customEventId);
      }
    } else {
      await addPendingDeletedCustomEventId(customEventId);
    }
    return;
  }

  await addDeletedCalendarEventUid(uid);
  const nextOverrides = await removeCalendarEventOverride(uid);
  queryClient.setQueryData<Record<string, CalendarEventOverride>>(
    ["calendar", "event-overrides"],
    nextOverrides,
  );
  queryClient.setQueryData<string[]>(["calendar", "deleted-uids"], (previous = []) =>
    previous.includes(uid) ? previous : [...previous, uid],
  );
  if (token) {
    try {
      await deleteCalendarEventOnWorker(token, uid);
    } catch {
      // Keep local deletion even if network sync fails; it reconciles on reconnect.
    }
  }
}

export function useCalendarEvents() {
  const token = usePat() ?? "";
  const queryClient = useQueryClient();
  const [nowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!token) {
      return;
    }
    let cancelled = false;
    void syncCalendarEventsWithWorker(token).then(({ deletedEventUids, customEvents }) => {
      if (!cancelled) {
        queryClient.setQueryData<string[]>(["calendar", "deleted-uids"], deletedEventUids);
        queryClient.setQueryData<CustomCalendarEvent[]>(
          ["calendar", "custom-events"],
          customEvents,
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, [token, queryClient]);

  const assignmentsQuery = useQuery(favoriteAssignmentsQueryOptions(token));
  const favoriteCoursesQuery = useQuery(favoriteCoursesQueryOptions(token));
  const userColorsQuery = useQuery(userColorsQueryOptions(token));
  const customEventsQuery = useQuery({
    queryKey: ["calendar", "custom-events"],
    queryFn: getStoredCustomEvents,
  });
  const deletedUidsQuery = useQuery({
    queryKey: ["calendar", "deleted-uids"],
    queryFn: getDeletedCalendarEventUids,
  });
  const overridesQuery = useQuery({
    queryKey: ["calendar", "event-overrides"],
    queryFn: getCalendarEventOverrides,
  });

  const platform = detectCalendarPlatform();
  const strategy = selectCalendarStrategy(platform);
  const courseColorById = buildCourseColorMap(userColorsQuery.data?.custom_colors);
  const deletedUidSet = new Set(deletedUidsQuery.data ?? []);
  const overridesByUid = overridesQuery.data ?? {};

  const canvasEvents = assignmentsQuery.data
    ? applyCalendarEventOverrides(
        assignmentsToCalendarEvents(
          assignmentsQuery.data.assignments,
          assignmentsQuery.data.courseNameById,
          { courseColorById },
        ).filter((event) => !deletedUidSet.has(event.uid)),
        overridesByUid,
      )
    : [];

  const customEvents = customEventsQuery.data
    ? customEventsToCalendarEvents(customEventsQuery.data, { courseColorById })
    : [];

  const events = [...canvasEvents, ...customEvents].sort((left, right) => {
    const leftTime = Date.parse(left.dueAt);
    const rightTime = Date.parse(right.dueAt);
    if (leftTime !== rightTime) {
      return leftTime - rightTime;
    }
    return left.uid.localeCompare(right.uid);
  });

  async function saveEventEdit(
    targetEvent: CalendarDeadlineEvent,
    fields: EditedCalendarEventFields,
  ): Promise<void> {
    const customEventId = parseCustomEventIdFromUid(targetEvent.uid);
    if (customEventId !== null) {
      const nowIso = Reflect.construct(Date, []).toISOString();
      const updatedEvent: CustomCalendarEvent = {
        id: customEventId,
        ...(targetEvent.courseId > 0 ? { courseId: targetEvent.courseId } : {}),
        ...(targetEvent.courseName ? { courseName: targetEvent.courseName } : {}),
        title: fields.title,
        date: fields.dateInput,
        weightPercent: fields.weightPercent,
        ...(fields.description ? { description: fields.description } : {}),
        updatedAt: nowIso,
        deletedAt: null,
      };
      const nextEvents = await updateCustomEvent(updatedEvent);
      queryClient.setQueryData<CustomCalendarEvent[]>(["calendar", "custom-events"], nextEvents);
      if (token) {
        try {
          await syncCalendarEventsOnWorker(token, { customEvents: [updatedEvent] });
          await removePendingUpdatedCustomEventId(customEventId);
        } catch {
          await addPendingUpdatedCustomEventId(customEventId);
        }
      } else {
        await addPendingUpdatedCustomEventId(customEventId);
      }
      return;
    }

    const override: CalendarEventOverride = {
      uid: targetEvent.uid,
      title: fields.title,
      weightPercent: fields.weightPercent,
      description: fields.description,
      dueAt: fields.dueAt,
    };
    const nextOverrides = await saveCalendarEventOverride(override);
    queryClient.setQueryData<Record<string, CalendarEventOverride>>(
      ["calendar", "event-overrides"],
      nextOverrides,
    );
  }

  async function createCustomEvent(newEvent: Omit<CustomCalendarEvent, "id">): Promise<void> {
    const id =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? `manual-${crypto.randomUUID()}`
        : `manual-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const nowIso = Reflect.construct(Date, []).toISOString();
    const record: CustomCalendarEvent = {
      id,
      ...newEvent,
      updatedAt: newEvent.updatedAt ?? nowIso,
      deletedAt: newEvent.deletedAt ?? null,
    };
    const nextEvents = await updateCustomEvent(record);
    queryClient.setQueryData<CustomCalendarEvent[]>(["calendar", "custom-events"], nextEvents);
    await addPendingUpdatedCustomEventId(id);
    if (token) {
      // Sync in the background so saving locally returns immediately without waiting for the server.
      void syncCalendarEventsOnWorker(token, { customEvents: [record] })
        .then(() => removePendingUpdatedCustomEventId(id))
        .catch(() => {
          // Keep pending ID so the next sync retries.
        });
    }
  }

  const isLoading =
    assignmentsQuery.isPending ||
    customEventsQuery.isPending ||
    deletedUidsQuery.isPending ||
    overridesQuery.isPending;

  async function refreshCalendarEvents(): Promise<void> {
    if (!token) {
      return;
    }
    if (!getNavigatorOnline()) {
      toast.info("Sin conexión. Mostrando eventos guardados.");
      return;
    }
    const workerSyncPromise = syncCalendarEventsWithWorker(token).then(
      ({ deletedEventUids, customEvents: syncedCustomEvents }) => {
        queryClient.setQueryData<string[]>(["calendar", "deleted-uids"], deletedEventUids);
        queryClient.setQueryData<CustomCalendarEvent[]>(
          ["calendar", "custom-events"],
          syncedCustomEvents,
        );
      },
    );
    await Promise.allSettled([
      workerSyncPromise,
      revalidateQueriesAndWait(queryClient, [
        canvasQueryKeys.favoriteAssignments(token),
        canvasQueryKeys.favoriteCourses(token),
        canvasQueryKeys.userColors(token),
      ]),
      queryClient.invalidateQueries({ queryKey: ["calendar", "event-overrides"] }),
    ]);
  }

  return {
    events,
    nowMs,
    strategy,
    favoriteCourses: favoriteCoursesQuery.data ?? [],
    courseColorById,
    isLoading,
    saveEventEdit,
    createCustomEvent,
    refreshCalendarEvents,
    invalidateCustomEvents: () => {
      void queryClient.invalidateQueries({ queryKey: ["calendar", "custom-events"] });
    },
  };
}
