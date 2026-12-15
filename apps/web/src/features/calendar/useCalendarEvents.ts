import {
  assignmentsToCalendarEvents,
  customEventsToCalendarEvents,
  parseCustomEventIdFromUid,
  type CalendarDeadlineEvent,
  type CustomCalendarEvent,
} from "@modulo7/shared";
import { useEffect, useState } from "react";
import { getNavigatorOnline } from "../../lib/platform/connectivity.ts";
import { toast } from "../../lib/ui/toast/toastStore.ts";
import { usePat } from "../../lib/auth/canvasSession.ts";
import { syncCalendarEventsWithWorker } from "../../lib/sync/calendarSync.ts";
import {
  useFavoriteAssignments,
  useFavoriteCourses,
  useUserColors,
} from "../../lib/canvas/canvasService.ts";
import {
  saveCustomCalendarEvents,
  setCustomCalendarEventsCache,
  setDeletedCalendarEventUidsCache,
} from "../../lib/sync/calendarSyncService.ts";
import {
  invalidateCustomCalendarEvents,
  revalidateCalendarCanvasData,
  useCustomCalendarEvents,
  useDeletedCalendarUids,
} from "./calendarService.ts";
import {
  appleCalendarStrategy,
  googleCalendarStrategy,
  icsFileCalendarStrategy,
  type CalendarIntegrationStrategy,
  type CalendarPlatform,
} from "../../lib/domain/calendarIntegrationStrategy.ts";
import { detectDevicePlatform } from "../../lib/platform/deviceService.ts";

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

export function useCalendarEvents() {
  const token = usePat() ?? "";
  const [nowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!token) {
      return;
    }
    let cancelled = false;
    const runSync = () => {
      void syncCalendarEventsWithWorker(token).then(({ deletedEventUids, customEvents }) => {
        if (!cancelled) {
          setDeletedCalendarEventUidsCache(deletedEventUids);
          setCustomCalendarEventsCache(customEvents);
        }
      });
    };

    runSync();
    window.addEventListener("online", runSync);
    return () => {
      cancelled = true;
      window.removeEventListener("online", runSync);
    };
  }, [token]);

  const assignmentsQuery = useFavoriteAssignments(token);
  const favoriteCoursesQuery = useFavoriteCourses(token);
  const userColorsQuery = useUserColors(token);
  const customEventsQuery = useCustomCalendarEvents();
  const deletedUidsQuery = useDeletedCalendarUids();

  const platform = detectDevicePlatform();
  const strategy = selectCalendarStrategy(platform);
  const courseColorById = buildCourseColorMap(userColorsQuery.data?.custom_colors);
  const deletedUidSet = new Set(deletedUidsQuery.data ?? []);

  const canvasEvents = assignmentsQuery.data
    ? assignmentsToCalendarEvents(
        assignmentsQuery.data.assignments,
        assignmentsQuery.data.courseNameById,
        { courseColorById },
      ).filter((event) => !deletedUidSet.has(event.uid))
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
    if (customEventId === null) {
      return;
    }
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
    await saveCustomCalendarEvents({
      events: [updatedEvent],
      token,
    });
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
    await saveCustomCalendarEvents({
      events: [record],
      token,
    });
  }

  const isLoading =
    assignmentsQuery.isPending || customEventsQuery.isPending || deletedUidsQuery.isPending;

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
        setDeletedCalendarEventUidsCache(deletedEventUids);
        setCustomCalendarEventsCache(syncedCustomEvents);
      },
    );
    await Promise.allSettled([workerSyncPromise, revalidateCalendarCanvasData(token)]);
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
      void invalidateCustomCalendarEvents();
    },
  };
}
