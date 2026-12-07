import {
  formatCalendarDaysRemaining,
  getCalendarDaysRemaining,
  groupCalendarEventsByWeek,
} from "@modulo7/shared";
import { Plus } from "@phosphor-icons/react";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { Button } from "../../ui/Button.tsx";
import { EmptyState } from "../../ui/EmptyState.tsx";
import { CalendarAiExtractorControl } from "../ai/CalendarAiExtractorControl.tsx";
import { useCalendarUndo } from "./CalendarUndoContext.tsx";
import { SwipeableCalendarEventCard } from "./component/SwipeableCalendarEventCard.tsx";
import { useCalendarEvents } from "./useCalendarEvents.ts";

type CalendarCourseFilter = "all" | "personal" | number;

const COURSE_FILTER_PARAM = "course";

function parseCourseFilterParam(rawValue: string | null): CalendarCourseFilter {
  if (rawValue === "personal") {
    return "personal";
  }
  if (!rawValue) {
    return "all";
  }
  const parsedCourseId = Number(rawValue);
  if (Number.isInteger(parsedCourseId) && parsedCourseId > 0) {
    return parsedCourseId;
  }
  return "all";
}

export function CalendarPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const backTo = `${location.pathname}${location.search}`;
  const { events, nowMs, favoriteCourses, courseColorById, isLoading, invalidateCustomEvents } =
    useCalendarEvents();
  const { pendingDeletionUids, requestDeleteEvent } = useCalendarUndo();
  const selectedCourseFilter = parseCourseFilterParam(searchParams.get(COURSE_FILTER_PARAM));

  function setSelectedCourseFilter(nextFilter: CalendarCourseFilter) {
    const nextParams = new URLSearchParams(searchParams);
    if (nextFilter === "all") {
      nextParams.delete(COURSE_FILTER_PARAM);
    } else {
      nextParams.set(COURSE_FILTER_PARAM, String(nextFilter));
    }
    setSearchParams(nextParams, { replace: true });
  }

  const visibleEvents = events.filter((event) => !pendingDeletionUids.has(event.uid));
  const hasPersonalEvents = visibleEvents.some((event) => event.courseId === 0);
  const effectiveFilter =
    selectedCourseFilter === "personal" && !hasPersonalEvents
      ? "all"
      : typeof selectedCourseFilter === "number" &&
          !favoriteCourses.some((course) => course.id === selectedCourseFilter)
        ? "all"
        : selectedCourseFilter;

  const filteredEvents = visibleEvents.filter((event) => {
    if (effectiveFilter === "all") {
      return true;
    }
    if (effectiveFilter === "personal") {
      return event.courseId === 0;
    }
    return event.courseId === effectiveFilter;
  });
  const weekGroups = groupCalendarEventsByWeek(filteredEvents, nowMs);

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button
          variant="secondary"
          icon={<Plus className="h-4 w-4" weight="bold" />}
          onClick={() => {
            void navigate("/calendar/events/new", { state: { backTo } });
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

      {visibleEvents.length > 0 && (favoriteCourses.length > 0 || hasPersonalEvents) ? (
        <fieldset
          aria-label="Filtrar por materia"
          className="m-0 flex min-w-0 items-center gap-2 overflow-x-auto border-0 p-0 pb-1 md:flex-wrap"
        >
          <button
            type="button"
            aria-pressed={effectiveFilter === "all"}
            onClick={() => {
              setSelectedCourseFilter("all");
            }}
            className={`shrink-0 rounded-full border px-3 py-1 text-xs font-semibold transition ${
              effectiveFilter === "all"
                ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]"
                : "border-[var(--surface-border)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            Todas
          </button>

          {favoriteCourses.map((course) => {
            const isActive = effectiveFilter === course.id;
            const color = courseColorById[course.id];
            return (
              <button
                key={course.id}
                type="button"
                aria-pressed={isActive}
                onClick={() => {
                  setSelectedCourseFilter(course.id);
                }}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition ${
                  isActive
                    ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]"
                    : "border-[var(--surface-border)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {color ? (
                  <span
                    aria-hidden="true"
                    className="inline-block h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: isActive ? "currentColor" : color }}
                  />
                ) : null}
                <span className="max-w-44 truncate">{course.name}</span>
              </button>
            );
          })}

          {hasPersonalEvents ? (
            <button
              type="button"
              aria-pressed={effectiveFilter === "personal"}
              onClick={() => {
                setSelectedCourseFilter("personal");
              }}
              className={`shrink-0 rounded-full border px-3 py-1 text-xs font-semibold transition ${
                effectiveFilter === "personal"
                  ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]"
                  : "border-[var(--surface-border)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              Evento personal
            </button>
          ) : null}
        </fieldset>
      ) : null}

      {isLoading ? (
        <p className="text-sm text-[var(--text-secondary)]">Cargando fechas límite...</p>
      ) : visibleEvents.length === 0 ? (
        <EmptyState
          title="No tienes entregas próximas con fecha límite"
          description="Cuando tus profesores publiquen fechas límite en tus materias favoritas aparecerán aquí."
        />
      ) : filteredEvents.length === 0 ? (
        <div className="space-y-3">
          <EmptyState
            title="No hay eventos para esta materia"
            description="Prueba seleccionando otra materia o vuelve a ver todo tu calendario."
          />
          <div className="flex justify-center">
            <Button
              variant="secondary"
              onClick={() => {
                setSelectedCourseFilter("all");
              }}
            >
              Ver todas las materias
            </Button>
          </div>
        </div>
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
