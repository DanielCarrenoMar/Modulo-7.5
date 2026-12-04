import {
  aiEvaluationsToCalendarEvents,
  applyCalendarEventOverrides,
  assignmentsToCalendarEvents,
  parseAiEvaluationIdFromUid,
  type CalendarDeadlineEvent,
  type CalendarEventOverride,
  type LocalAiEvaluation,
} from "@modulo7/shared";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import {
  favoriteAssignmentsQueryOptions,
  favoriteCoursesQueryOptions,
  userColorsQueryOptions,
} from "../../lib/canvas/queries.ts";
import { deleteCalendarEventOnWorker, syncCalendarEventsOnWorker } from "../../lib/push/pushApi.ts";
import {
  addDeletedCalendarEventUid,
  addPendingDeletedAiEvaluationId,
  addPendingUpdatedAiEvaluationId,
  getCalendarEventOverrides,
  getDeletedCalendarEventUids,
  getStoredAiEvaluations,
  removeAiEvaluation,
  removeCalendarEventOverride,
  removePendingUpdatedAiEvaluationId,
  saveCalendarEventOverride,
  updateAiEvaluation,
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
  const aiEvaluationId = parseAiEvaluationIdFromUid(uid);
  if (aiEvaluationId !== null) {
    const remaining = await removeAiEvaluation(aiEvaluationId);
    await removePendingUpdatedAiEvaluationId(aiEvaluationId);
    queryClient.setQueryData<LocalAiEvaluation[]>(["calendar", "ai-evaluations"], remaining);
    if (token) {
      try {
        await deleteCalendarEventOnWorker(token, uid);
      } catch {
        await addPendingDeletedAiEvaluationId(aiEvaluationId);
      }
    } else {
      await addPendingDeletedAiEvaluationId(aiEvaluationId);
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
    void syncCalendarEventsWithWorker(token).then(({ deletedEventUids, aiEvaluations }) => {
      if (!cancelled) {
        queryClient.setQueryData<string[]>(["calendar", "deleted-uids"], deletedEventUids);
        queryClient.setQueryData<LocalAiEvaluation[]>(
          ["calendar", "ai-evaluations"],
          aiEvaluations,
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
  const aiEvaluationsQuery = useQuery({
    queryKey: ["calendar", "ai-evaluations"],
    queryFn: getStoredAiEvaluations,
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

  const aiEvents = aiEvaluationsQuery.data
    ? aiEvaluationsToCalendarEvents(aiEvaluationsQuery.data, { courseColorById })
    : [];

  const events = [...canvasEvents, ...aiEvents].sort((left, right) => {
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
    const aiEvaluationId = parseAiEvaluationIdFromUid(targetEvent.uid);
    if (aiEvaluationId !== null) {
      const updatedEvaluation: LocalAiEvaluation = {
        id: aiEvaluationId,
        courseId: targetEvent.courseId,
        courseName: targetEvent.courseName,
        title: fields.title,
        date: fields.dateInput,
        weightPercent: fields.weightPercent,
        ...(fields.description ? { notes: fields.description } : {}),
      };
      const nextEvaluations = await updateAiEvaluation(updatedEvaluation);
      queryClient.setQueryData<LocalAiEvaluation[]>(
        ["calendar", "ai-evaluations"],
        nextEvaluations,
      );
      if (token) {
        try {
          await syncCalendarEventsOnWorker(token, { aiEvaluations: [updatedEvaluation] });
          await removePendingUpdatedAiEvaluationId(aiEvaluationId);
        } catch {
          await addPendingUpdatedAiEvaluationId(aiEvaluationId);
        }
      } else {
        await addPendingUpdatedAiEvaluationId(aiEvaluationId);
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

  const isLoading =
    assignmentsQuery.isPending ||
    aiEvaluationsQuery.isPending ||
    deletedUidsQuery.isPending ||
    overridesQuery.isPending;

  return {
    events,
    nowMs,
    strategy,
    favoriteCourses: favoriteCoursesQuery.data ?? [],
    courseColorById,
    isLoading,
    saveEventEdit,
    invalidateAiEvaluations: () => {
      void queryClient.invalidateQueries({ queryKey: ["calendar", "ai-evaluations"] });
    },
  };
}
