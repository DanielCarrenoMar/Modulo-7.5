import {
  formatCalendarCardDueDate,
  formatCalendarDaysRemaining,
  formatUtcMinus4DateInput,
  getCalendarDaysRemaining,
  groupCalendarEventsByWeek,
  resolveScheduleBlockForCourseDate,
} from "@modulo7/shared";
import { Plus, SlidersHorizontal } from "@phosphor-icons/react";
import { useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { PageLayout } from "../../app/layout/PageLayout.tsx";
import { BottomSheetDialog } from "../../component/BottomSheetDialog.tsx";
import { Button } from "../../component/Button.tsx";
import { EmptyState } from "../../component/EmptyState.tsx";
import { LoadingState } from "../../component/LoadingState.tsx";
import { PullToRefresh } from "../../component/PullToRefresh.tsx";
import { CalendarAiExtractorControl } from "../ai/extractEvents/CalendarAiExtractorControl.tsx";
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
  const {
    events,
    nowMs,
    favoriteCourses,
    courseColorById,
    scheduleBlocks,
    isLoading,
    invalidateCustomEvents,
    refreshCalendarEvents,
  } = useCalendarEvents();
  const { pendingDeletionUids, requestDeleteEvent } = useCalendarUndo();
  const [isFilterSheetOpen, setIsFilterSheetOpen] = useState(false);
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
  const hasCourseFilters =
    visibleEvents.length > 0 && (favoriteCourses.length > 0 || hasPersonalEvents);

  const filterOptions: Array<{
    key: string;
    value: CalendarCourseFilter;
    label: string;
    color?: string;
  }> = [
    { key: "all", value: "all", label: "Todas" },
    ...favoriteCourses.map((course) => ({
      key: String(course.id),
      value: course.id,
      label: course.name,
      color: courseColorById[course.id],
    })),
    ...(hasPersonalEvents
      ? [{ key: "personal", value: "personal" as const, label: "Evento personal" }]
      : []),
  ];

  return (
    <PageLayout title="Calendario de entregas">
      <PullToRefresh onRefresh={refreshCalendarEvents}>
      <section className="min-w-0 space-y-4 overflow-x-clip">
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
          {hasCourseFilters ? (
            <button
              type="button"
              aria-label="Filtrar por materia"
              aria-expanded={isFilterSheetOpen}
              aria-pressed={effectiveFilter !== "all"}
              onClick={() => {
                setIsFilterSheetOpen(true);
              }}
              className={`inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border transition md:hidden ${
                effectiveFilter !== "all"
                  ? "border-[var(--brand-primary)] bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]"
                  : "border-[var(--surface-border)] bg-[var(--surface-card)] text-[var(--text-primary)] hover:border-[var(--text-primary)]"
              }`}
            >
              <SlidersHorizontal className="h-4 w-4" weight="bold" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        {hasCourseFilters ? (
          <>
            <fieldset
              aria-label="Filtrar por materia"
              className="m-0 hidden min-w-0 items-center gap-2 border-0 p-0 pb-1 md:flex md:flex-wrap"
            >
              {filterOptions.map((option) => {
                const isActive = effectiveFilter === option.value;
                return (
                  <button
                    key={option.key}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => {
                      setSelectedCourseFilter(option.value);
                    }}
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition ${
                      isActive
                        ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]"
                        : "border-[var(--surface-border)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {option.color ? (
                      <span
                        aria-hidden="true"
                        className="inline-block h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: isActive ? "currentColor" : option.color }}
                      />
                    ) : null}
                    <span className="max-w-44 truncate">{option.label}</span>
                  </button>
                );
              })}
            </fieldset>

            <BottomSheetDialog
              isOpen={isFilterSheetOpen}
              ariaLabel="Filtrar por materia"
              closeAriaLabel="Cerrar filtro de materias"
              onClose={() => {
                setIsFilterSheetOpen(false);
              }}
            >
              <div className="px-5 pt-4 pb-2 text-center">
                <p className="text-[11px] font-semibold tracking-wide text-[var(--text-secondary)] uppercase">
                  Filtrar por materia
                </p>
              </div>
              <div className="flex max-h-[60vh] flex-col gap-2 overflow-y-auto px-5 pt-2 pb-5">
                {filterOptions.map((option) => {
                  const isActive = effectiveFilter === option.value;
                  return (
                    <button
                      key={option.key}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => {
                        setSelectedCourseFilter(option.value);
                        setIsFilterSheetOpen(false);
                      }}
                      className={`flex w-full items-center gap-2 rounded-xl border px-3.5 py-2.5 text-left text-xs font-semibold transition ${
                        isActive
                          ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]"
                          : "border-[var(--surface-border)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {option.color ? (
                        <span
                          aria-hidden="true"
                          className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: isActive ? "currentColor" : option.color }}
                        />
                      ) : null}
                      <span className="truncate">{option.label}</span>
                    </button>
                  );
                })}
              </div>
            </BottomSheetDialog>
          </>
        ) : null}

        {isLoading ? (
          <LoadingState label="Cargando fechas límite..." />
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
            {weekGroups.map((group) => {
              const count = group.events.length;
              const pendingLabel = count === 1 ? "1 tarea pendiente" : `${count} tareas pendientes`;

              return (
                <div key={group.key} className="space-y-3">
                  <div className="flex min-w-0 items-center gap-2">
                    <h2 className="min-w-0 truncate text-xs font-semibold tracking-wider text-[var(--text-secondary)] uppercase">
                      {group.label}
                    </h2>
                    <span className="shrink-0 rounded-full bg-[var(--surface-elevated)] px-2.5 py-0.5 text-xs font-medium whitespace-nowrap text-[var(--text-secondary)]">
                      {pendingLabel}
                    </span>
                    <div
                      aria-hidden="true"
                      className="h-px min-w-3 flex-1 bg-[var(--surface-border)]"
                    />
                  </div>

                  <ul className="space-y-3 md:grid md:grid-cols-2 md:gap-3 md:space-y-0">
                    {group.events.map((event) => {
                      const formattedDueDate = formatCalendarCardDueDate(event.dueAt);
                      const daysRemaining = getCalendarDaysRemaining(event.dueAt, nowMs);
                      const daysRemainingLabel =
                        daysRemaining !== null ? formatCalendarDaysRemaining(daysRemaining) : null;
                      const eventDateInput = formatUtcMinus4DateInput(event.dueAt);
                      const matchedCourse =
                        event.courseId > 0
                          ? (favoriteCourses.find((course) => course.id === event.courseId) ?? {
                              id: event.courseId,
                              name: event.courseName,
                              course_code: "",
                            })
                          : null;
                      const scheduleInfo =
                        matchedCourse && eventDateInput && scheduleBlocks.length > 0
                          ? resolveScheduleBlockForCourseDate(
                              matchedCourse,
                              eventDateInput,
                              scheduleBlocks,
                            )
                          : null;

                      return (
                        <li key={event.uid} className="md:h-full">
                          <SwipeableCalendarEventCard
                            event={event}
                            formattedDueDate={formattedDueDate}
                            daysRemaining={daysRemaining}
                            daysRemainingLabel={daysRemainingLabel}
                            scheduleInfo={scheduleInfo}
                            onDelete={requestDeleteEvent}
                          />
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </PullToRefresh>
    </PageLayout>
  );
}
