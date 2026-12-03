import {
  aiEvaluationsToCalendarEvents,
  applyCalendarEventOverrides,
  assignmentsToCalendarEvents,
  formatCalendarDaysRemaining,
  getCalendarDaysRemaining,
  groupCalendarEventsByWeek,
  parseAiEvaluationIdFromUid,
  type CalendarDeadlineEvent,
  type CalendarEventOverride,
  type LocalAiEvaluation,
} from "@modulo7/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import {
  favoriteAssignmentsQueryOptions,
  favoriteCoursesQueryOptions,
  userColorsQueryOptions,
} from "../../lib/canvas/queries.ts";
import { CalendarAiExtractorControl } from "../ai/CalendarAiExtractorControl.tsx";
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
import {
  EditCalendarEventModal,
  type EditedCalendarEventFields,
} from "./component/EditCalendarEventModal.tsx";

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

const EDIT_BUTTON_CLASS =
  "inline-flex items-center justify-center rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:border-[var(--brand-primary)]";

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
  const [editingEvent, setEditingEvent] = useState<CalendarDeadlineEvent | null>(null);
  const [deletingEvent, setDeletingEvent] = useState<CalendarDeadlineEvent | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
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

  const weekGroups = groupCalendarEventsByWeek(events, nowMs);

  async function handleSaveEventEdit(
    targetEvent: CalendarDeadlineEvent,
    fields: EditedCalendarEventFields,
  ) {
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
      setEditingEvent(null);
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
    setEditingEvent(null);
  }

  async function handleDeleteEvent(uid: string) {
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

  async function handleConfirmDeleteEvent() {
    if (!deletingEvent || isDeleting) {
      return;
    }
    setIsDeleting(true);
    try {
      await handleDeleteEvent(deletingEvent.uid);
      setDeletingEvent(null);
    } finally {
      setIsDeleting(false);
    }
  }

  const isLoading =
    assignmentsQuery.isPending ||
    aiEvaluationsQuery.isPending ||
    deletedUidsQuery.isPending ||
    overridesQuery.isPending;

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
        <div className="space-y-5">
          {weekGroups.map((group) => (
            <div key={group.key} className="space-y-3">
              <div className="flex items-center gap-3">
                <h2 className="shrink-0 text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                  {group.label}
                </h2>
                <div aria-hidden="true" className="h-px flex-1 bg-[var(--surface-border)]" />
              </div>

              <ul className="space-y-3 md:grid md:grid-cols-2 md:gap-3 md:space-y-0">
                {group.events.map((event) => {
                  const formattedDueDate = (
                    Reflect.construct(Date, [event.dueAt]) as Date
                  ).toLocaleString("es-VE");
                  const daysRemaining = getCalendarDaysRemaining(event.dueAt, nowMs);
                  const daysRemainingLabel =
                    daysRemaining !== null ? formatCalendarDaysRemaining(daysRemaining) : null;
                  const calendarAction = resolveCalendarAction(event, strategy);

                  return (
                    <li key={event.uid} className="md:h-full">
                      <Card className="flex flex-col gap-2.5 md:h-full">
                        <div className="flex-1">
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-sm font-semibold text-[var(--text-primary)]">
                              {event.title}
                            </p>
                            <div className="flex shrink-0 items-center gap-1.5">
                              {daysRemainingLabel ? (
                                <span className="rounded-full bg-[var(--brand-secondary-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--brand-secondary)]">
                                  {daysRemainingLabel}
                                </span>
                              ) : null}
                              {typeof event.weightPercent === "number" ? (
                                <span className="rounded-full bg-[var(--surface-elevated)] px-2 py-0.5 text-xs font-semibold text-[var(--brand-secondary)]">
                                  {event.weightPercent}%
                                </span>
                              ) : null}
                            </div>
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
                          <p className="mt-1 text-xs font-medium text-[var(--text-primary)]">
                            Vence: {formattedDueDate}
                          </p>
                          {event.description ? (
                            <p className="mt-1.5 whitespace-pre-line text-xs text-[var(--text-secondary)]">
                              {event.description}
                            </p>
                          ) : null}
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
                            aria-label={`Editar ${event.title}`}
                            onClick={() => {
                              setEditingEvent(event);
                            }}
                            className={EDIT_BUTTON_CLASS}
                          >
                            Editar
                          </button>
                          <button
                            type="button"
                            aria-label={`Eliminar ${event.title}`}
                            onClick={() => {
                              setDeletingEvent(event);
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
            </div>
          ))}
        </div>
      )}
      {editingEvent ? (
        <EditCalendarEventModal
          key={editingEvent.uid}
          event={editingEvent}
          onCancel={() => {
            setEditingEvent(null);
          }}
          onSave={(fields) => handleSaveEventEdit(editingEvent, fields)}
        />
      ) : null}
      {deletingEvent ? (
        <dialog
          open
          aria-modal="true"
          aria-labelledby="delete-calendar-event-title"
          className="fixed inset-0 z-50 m-0 flex h-full w-full max-w-none items-center justify-center border-0 bg-black/50 px-4 py-6 backdrop-blur-xs"
        >
          <Card className="w-full max-w-md space-y-4">
            <div className="space-y-1.5">
              <h2
                id="delete-calendar-event-title"
                className="text-base font-semibold text-[var(--text-primary)]"
              >
                ¿Eliminar evento?
              </h2>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                ¿Seguro que quieres eliminar{" "}
                <span className="font-semibold text-[var(--text-primary)]">
                  {deletingEvent.title}
                </span>
                ? Esta acción no se puede deshacer.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-[var(--surface-border)]/70 pt-3">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => {
                  setDeletingEvent(null);
                }}
                className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3.5 py-2 text-xs font-semibold text-[var(--text-secondary)] transition hover:text-[var(--text-primary)]"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => {
                  void handleConfirmDeleteEvent();
                }}
                className="rounded-xl bg-red-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-red-700 disabled:opacity-60"
              >
                {isDeleting ? "Eliminando..." : "Eliminar"}
              </button>
            </div>
          </Card>
        </dialog>
      ) : null}
    </section>
  );
}
