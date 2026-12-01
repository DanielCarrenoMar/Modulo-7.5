import {
  aiEvaluationsToCalendarEvents,
  assignmentsToCalendarEvents,
  parseAiEvaluationIdFromUid,
  type LocalAiEvaluation,
} from "@modulo7/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import {
  favoriteAssignmentsQueryOptions,
  favoriteCoursesQueryOptions,
  userColorsQueryOptions,
} from "../../lib/canvas/queries.ts";
import { CalendarAiExtractorControl } from "../ai/CalendarAiExtractorControl.tsx";
import { deleteCalendarEventOnWorker } from "../../lib/push/pushApi.ts";
import {
  addDeletedCalendarEventUid,
  addPendingDeletedAiEvaluationId,
  getDeletedCalendarEventUids,
  getStoredAiEvaluations,
  removeAiEvaluation,
} from "../../lib/storage/db.ts";
import { usePat } from "../../lib/storage/preferences.ts";
import { syncCalendarEventsWithWorker } from "../../lib/sync/offlineSync.ts";
import { Card } from "../../ui/Card.tsx";
import { EmptyState } from "../../ui/EmptyState.tsx";
import {
  appleCalendarStrategy,
  detectCalendarPlatform,
  googleCalendarStrategy,
  icsFileCalendarStrategy,
  resolveCalendarAction,
  type CalendarIntegrationStrategy,
  type CalendarPlatform,
} from "./calendarIntegrationStrategy.ts";

function selectCalendarStrategy(platform: CalendarPlatform): CalendarIntegrationStrategy {
  switch (platform) {
    case "android":
      return googleCalendarStrategy;
    case "ios":
      return appleCalendarStrategy;
    case "desktop":
      return icsFileCalendarStrategy;
  }
}

const ACTION_BUTTON_CLASS =
  "inline-flex items-center justify-center rounded-xl bg-[var(--brand-primary)] px-3.5 py-2 text-xs font-semibold text-[var(--brand-primary-fg)] transition hover:bg-[var(--brand-primary-hover)]";

const DELETE_BUTTON_CLASS =
  "inline-flex items-center justify-center rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3 py-2 text-xs font-semibold text-[var(--text-secondary)] transition hover:text-red-600";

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

export function CalendarPage() {
  const token = usePat() ?? "";
  const queryClient = useQueryClient();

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

  const platform = detectCalendarPlatform();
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

  async function handleDeleteEvent(uid: string) {
    const aiEvaluationId = parseAiEvaluationIdFromUid(uid);
    if (aiEvaluationId !== null) {
      const remaining = await removeAiEvaluation(aiEvaluationId);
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

  const isLoading =
    assignmentsQuery.isPending || aiEvaluationsQuery.isPending || deletedUidsQuery.isPending;

  return (
    <section className="space-y-4">
      <CalendarAiExtractorControl
        courses={favoriteCoursesQuery.data ?? []}
        courseColorById={courseColorById}
        onEvaluationsSaved={() => {
          void queryClient.invalidateQueries({ queryKey: ["calendar", "ai-evaluations"] });
        }}
      />
      {isLoading ? (
        <p className="text-sm text-[var(--text-secondary)]">Cargando fechas límite...</p>
      ) : events.length === 0 ? (
        <EmptyState
          title="No tienes entregas próximas con fecha límite"
          description="Cuando tus profesores publiquen fechas límite en tus materias favoritas aparecerán aquí."
        />
      ) : (
        <ul className="space-y-3">
          {events.map((event) => {
            const formattedDueDate = (
              Reflect.construct(Date, [event.dueAt]) as Date
            ).toLocaleString("es-VE");
            const calendarAction = resolveCalendarAction(event, strategy);

            return (
              <li key={event.uid}>
                <Card className="space-y-2.5">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-semibold text-[var(--text-primary)]">
                        {event.title}
                      </p>
                      {typeof event.weightPercent === "number" ? (
                        <span className="shrink-0 rounded-full bg-[var(--surface-elevated)] px-2 py-0.5 text-xs font-semibold text-[var(--brand-secondary)]">
                          {event.weightPercent}%
                        </span>
                      ) : null}
                    </div>
                    <p className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                      {event.color ? (
                        <span
                          aria-hidden="true"
                          className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: event.color }}
                        />
                      ) : null}
                      <span>{event.courseName}</span>
                    </p>
                    <p className="mt-1 text-xs font-medium text-[var(--brand-secondary)]">
                      Vence: {formattedDueDate}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {calendarAction.kind === "link" ? (
                      <a
                        href={calendarAction.href}
                        target={calendarAction.openInNewTab ? "_blank" : undefined}
                        rel={calendarAction.openInNewTab ? "noopener noreferrer" : undefined}
                        className={ACTION_BUTTON_CLASS}
                      >
                        Agregar al calendario
                      </a>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          void calendarAction.execute();
                        }}
                        className={ACTION_BUTTON_CLASS}
                      >
                        Agregar al calendario
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label={`Eliminar ${event.title}`}
                      onClick={() => {
                        void handleDeleteEvent(event.uid);
                      }}
                      className={DELETE_BUTTON_CLASS}
                    >
                      Eliminar
                    </button>
                  </div>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
