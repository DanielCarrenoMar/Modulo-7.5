import {
  formatCalendarDaysRemaining,
  getCalendarDaysRemaining,
  groupCalendarEventsByWeek,
} from "@modulo7/shared";
import { Plus } from "@phosphor-icons/react";
import { useNavigate } from "react-router";
import { Button } from "../../ui/Button.tsx";
import { EmptyState } from "../../ui/EmptyState.tsx";
import { CalendarAiExtractorControl } from "../ai/CalendarAiExtractorControl.tsx";
import { useCalendarUndo } from "./CalendarUndoContext.tsx";
import { SwipeableCalendarEventCard } from "./component/SwipeableCalendarEventCard.tsx";
import { useCalendarEvents } from "./useCalendarEvents.ts";

export function CalendarPage() {
  const navigate = useNavigate();
  const {
    events,
    nowMs,
    favoriteCourses,
    courseColorById,
    isLoading,
    invalidateCustomEvents,
  } = useCalendarEvents();
  const { pendingDeletionUids, requestDeleteEvent } = useCalendarUndo();

  const visibleEvents = events.filter((event) => !pendingDeletionUids.has(event.uid));
  const weekGroups = groupCalendarEventsByWeek(visibleEvents, nowMs);

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button
          variant="secondary"
          icon={<Plus className="h-4 w-4" weight="bold" />}
          onClick={() => {
            void navigate("/calendar/events/new");
          }}
        >
          Crear evento
        </Button>
        <CalendarAiExtractorControl
          courses={favoriteCourses}
          courseColorById={courseColorById}
          onEvaluationsSaved={invalidateCustomEvents}
        />
      </div>

      {isLoading ? (
        <p className="text-sm text-[var(--text-secondary)]">Cargando fechas límite...</p>
      ) : visibleEvents.length === 0 ? (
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

                  return (
                    <li key={event.uid} className="md:h-full">
                      <SwipeableCalendarEventCard
                        event={event}
                        formattedDueDate={formattedDueDate}
                        daysRemainingLabel={daysRemainingLabel}
                        onDelete={requestDeleteEvent}
                      />
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
