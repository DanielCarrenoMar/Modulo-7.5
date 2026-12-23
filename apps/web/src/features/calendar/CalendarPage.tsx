import {
  formatCalendarCardDueDate,
  formatCalendarDaysRemaining,
  formatUtcMinus4DateInput,
  getCalendarDaysRemaining,
  groupCalendarEventsByWeek,
  isCustomEventUid,
  resolveScheduleBlockForCourseDate,
  type CalendarDeadlineEvent,
} from "@modulo7/shared";
import { CalendarBlank, Plus } from "@phosphor-icons/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { PageLayout } from "../../app/layout/PageLayout.tsx";
import { Button } from "../../component/Button.tsx";
import { LoadingState } from "../../component/LoadingState.tsx";
import { PullToRefresh } from "../../component/PullToRefresh.tsx";
import { CalendarAiExtractorControl } from "../ai/extractEvents/CalendarAiExtractorControl.tsx";
import {
  buildEventDateCounts,
  formatDateKey,
  formatSelectedDayHeading,
  getTodayDateKey,
  parseDateKey,
  shiftDateKey,
  shiftMonth,
} from "./calendarGrid.ts";
import { useCalendarUndo } from "./CalendarUndoContext.tsx";
import { CollapsibleCalendar } from "./component/CollapsibleCalendar.tsx";
import {
  CourseFilterDropdown,
  type CourseFilterKey,
  type CourseFilterOption,
} from "./component/CourseFilterDropdown.tsx";
import { SwipeableCalendarEventCard } from "./component/SwipeableCalendarEventCard.tsx";
import { useCalendarEvents } from "./useCalendarEvents.ts";

const COURSE_FILTER_PARAM = "course";
const TOUCH_COLLAPSE_THRESHOLD_PX = 16;
const TOUCH_EXPAND_THRESHOLD_PX = 24;
const WHEEL_TRIGGER_DELTA_PX = 4;
const WHEEL_LOCK_MS = 360;

function parseCourseFilterParam(rawValue: string | null): CourseFilterKey[] {
  if (!rawValue) {
    return [];
  }
  const result: CourseFilterKey[] = [];
  const seen = new Set<string>();
  for (const part of rawValue.split(",")) {
    const trimmed = part.trim();
    if (!trimmed) {
      continue;
    }
    if (trimmed === "custom" || trimmed === "personal") {
      if (!seen.has("custom")) {
        seen.add("custom");
        result.push("custom");
      }
      continue;
    }
    const parsedCourseId = Number(trimmed);
    if (Number.isInteger(parsedCourseId) && parsedCourseId > 0) {
      const key = String(parsedCourseId);
      if (!seen.has(key)) {
        seen.add(key);
        result.push(parsedCourseId);
      }
    }
  }
  return result;
}

function isInsideOverlay(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    target.closest('[role="dialog"], [role="listbox"]') !== null
  );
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
  const selectedCourseFilters = parseCourseFilterParam(searchParams.get(COURSE_FILTER_PARAM));

  const todayDateKey = getTodayDateKey(nowMs);
  const todayParts = parseDateKey(todayDateKey) ?? { year: 2026, month: 1, day: 1 };
  const [displayYearMonth, setDisplayYearMonth] = useState<{ year: number; month: number }>(() => ({
    year: todayParts.year,
    month: todayParts.month,
  }));
  const [selectedDateKey, setSelectedDateKey] = useState<string | null>(null);
  const [focusedDateKey, setFocusedDateKey] = useState<string>(todayDateKey);
  const [isCalendarCollapsed, setIsCalendarCollapsed] = useState(false);
  const [isListScrolled, setIsListScrolled] = useState(false);

  const pageContainerRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const isCollapsedRef = useRef(isCalendarCollapsed);
  const wheelLockUntilRef = useRef(0);

  useEffect(() => {
    isCollapsedRef.current = isCalendarCollapsed;
  }, [isCalendarCollapsed]);

  useEffect(() => {
    const container = pageContainerRef.current;
    if (!container) {
      return;
    }

    let touchStartX = 0;
    let touchStartY = 0;
    let touchTracking = false;
    let touchConsumed = false;

    const handleWheel = (event: WheelEvent) => {
      if (isInsideOverlay(event.target)) {
        return;
      }

      const now = Date.now();
      if (now < wheelLockUntilRef.current) {
        event.preventDefault();
        return;
      }

      if (!isCollapsedRef.current && event.deltaY > WHEEL_TRIGGER_DELTA_PX) {
        event.preventDefault();
        wheelLockUntilRef.current = now + WHEEL_LOCK_MS;
        isCollapsedRef.current = true;
        setIsCalendarCollapsed(true);
        return;
      }

      if (isCollapsedRef.current && event.deltaY < -WHEEL_TRIGGER_DELTA_PX) {
        const listScrollTop = scrollContainerRef.current?.scrollTop ?? 0;
        if (listScrollTop <= 0) {
          event.preventDefault();
          wheelLockUntilRef.current = now + WHEEL_LOCK_MS;
          isCollapsedRef.current = false;
          setIsCalendarCollapsed(false);
        }
      }
    };

    const handleTouchStart = (event: TouchEvent) => {
      if (event.touches.length !== 1 || isInsideOverlay(event.target)) {
        touchTracking = false;
        return;
      }
      const touch = event.touches[0];
      if (!touch) {
        return;
      }
      touchStartX = touch.clientX;
      touchStartY = touch.clientY;
      touchTracking = true;
      touchConsumed = false;
    };

    const handleTouchMove = (event: TouchEvent) => {
      if (!touchTracking || event.touches.length !== 1) {
        return;
      }
      if (touchConsumed) {
        if (event.cancelable) {
          event.preventDefault();
        }
        return;
      }

      const touch = event.touches[0];
      if (!touch) {
        return;
      }

      const deltaX = touch.clientX - touchStartX;
      const deltaY = touch.clientY - touchStartY;
      if (Math.abs(deltaX) > Math.abs(deltaY)) {
        return;
      }

      if (!isCollapsedRef.current && deltaY <= -TOUCH_COLLAPSE_THRESHOLD_PX) {
        if (event.cancelable) {
          event.preventDefault();
        }
        touchConsumed = true;
        isCollapsedRef.current = true;
        setIsCalendarCollapsed(true);
        return;
      }

      if (isCollapsedRef.current && deltaY >= TOUCH_EXPAND_THRESHOLD_PX) {
        const listScrollTop = scrollContainerRef.current?.scrollTop ?? 0;
        if (listScrollTop <= 0) {
          if (event.cancelable) {
            event.preventDefault();
          }
          touchConsumed = true;
          isCollapsedRef.current = false;
          setIsCalendarCollapsed(false);
        }
      }
    };

    const handleTouchEnd = () => {
      touchTracking = false;
      touchConsumed = false;
    };

    container.addEventListener("wheel", handleWheel, { passive: false });
    container.addEventListener("touchstart", handleTouchStart, { passive: true });
    container.addEventListener("touchmove", handleTouchMove, { passive: false });
    container.addEventListener("touchend", handleTouchEnd, { passive: true });
    container.addEventListener("touchcancel", handleTouchEnd, { passive: true });

    return () => {
      container.removeEventListener("wheel", handleWheel);
      container.removeEventListener("touchstart", handleTouchStart);
      container.removeEventListener("touchmove", handleTouchMove);
      container.removeEventListener("touchend", handleTouchEnd);
      container.removeEventListener("touchcancel", handleTouchEnd);
    };
  }, []);

  function setSelectedCourseFilters(nextFilters: readonly CourseFilterKey[]) {
    const nextParams = new URLSearchParams(searchParams);
    if (nextFilters.length === 0) {
      nextParams.delete(COURSE_FILTER_PARAM);
    } else {
      nextParams.set(COURSE_FILTER_PARAM, nextFilters.map(String).join(","));
    }
    setSearchParams(nextParams, { replace: true });
  }

  function handleSelectDate(dateKey: string) {
    if (selectedDateKey === dateKey) {
      setSelectedDateKey(null);
      return;
    }
    setSelectedDateKey(dateKey);
    setFocusedDateKey(dateKey);
    const parsed = parseDateKey(dateKey);
    if (parsed) {
      setDisplayYearMonth({ year: parsed.year, month: parsed.month });
    }
  }

  function handleNavigateCalendar(direction: -1 | 1) {
    if (isCalendarCollapsed) {
      const baseDateKey = selectedDateKey ?? focusedDateKey;
      const nextDateKey = shiftDateKey(baseDateKey, direction * 7);
      setFocusedDateKey(nextDateKey);
      if (selectedDateKey !== null) {
        setSelectedDateKey(nextDateKey);
      }
      const parsed = parseDateKey(nextDateKey);
      if (parsed) {
        setDisplayYearMonth({ year: parsed.year, month: parsed.month });
      }
      return;
    }

    const nextYearMonth = shiftMonth(displayYearMonth.year, displayYearMonth.month, direction);
    setDisplayYearMonth(nextYearMonth);
    if (nextYearMonth.year === todayParts.year && nextYearMonth.month === todayParts.month) {
      setFocusedDateKey(todayDateKey);
    } else {
      setFocusedDateKey(formatDateKey(nextYearMonth.year, nextYearMonth.month, 1));
    }
  }

  function handleGoToToday() {
    setDisplayYearMonth({ year: todayParts.year, month: todayParts.month });
    setFocusedDateKey(todayDateKey);
    setSelectedDateKey(null);
  }

  const visibleEvents = events.filter((event) => !pendingDeletionUids.has(event.uid));

  const filterOptions: CourseFilterOption[] = [
    ...favoriteCourses.map((course) => ({
      key: String(course.id),
      value: course.id,
      label: course.name,
      color: courseColorById[course.id],
    })),
    {
      key: "custom",
      value: "custom",
      label: "Eventos creados",
      color: "var(--brand-primary)",
    },
  ];

  const validOptionValues = new Set<CourseFilterKey>(filterOptions.map((option) => option.value));
  const effectiveSelectedFilters = selectedCourseFilters.filter((key) =>
    validOptionValues.has(key),
  );

  function handleToggleCourseFilter(key: CourseFilterKey) {
    const isAlreadySelected = effectiveSelectedFilters.includes(key);
    const nextFilters = isAlreadySelected
      ? effectiveSelectedFilters.filter((item) => item !== key)
      : [...effectiveSelectedFilters, key];

    if (nextFilters.length === 0 || nextFilters.length >= filterOptions.length) {
      setSelectedCourseFilters([]);
      return;
    }
    setSelectedCourseFilters(nextFilters);
  }

  const filteredEvents = visibleEvents.filter((event) => {
    if (effectiveSelectedFilters.length === 0) {
      return true;
    }
    if (effectiveSelectedFilters.includes("custom") && isCustomEventUid(event.uid)) {
      return true;
    }
    return event.courseId > 0 && effectiveSelectedFilters.includes(event.courseId);
  });

  const eventCountsByDate = useMemo(
    () => buildEventDateCounts(filteredEvents),
    [filteredEvents],
  );

  const selectedDayEvents = useMemo(() => {
    if (!selectedDateKey) {
      return [];
    }
    return filteredEvents.filter(
      (event) => formatUtcMinus4DateInput(event.dueAt) === selectedDateKey,
    );
  }, [filteredEvents, selectedDateKey]);

  const weekGroups = groupCalendarEventsByWeek(filteredEvents, nowMs);
  const hasCourseFilters = filterOptions.length > 0;

  function renderEventList(items: readonly CalendarDeadlineEvent[]) {
    return (
      <ul className="space-y-3 md:grid md:grid-cols-2 md:gap-3 md:space-y-0">
        {items.map((event) => {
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
              ? resolveScheduleBlockForCourseDate(matchedCourse, eventDateInput, scheduleBlocks)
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
    );
  }

  return (
    <PageLayout title="Calendario de entregas" fullHeight>
      <div
        ref={(node) => {
          pageContainerRef.current = node;
          scrollContainerRef.current = node;
        }}
        data-testid="calendar-events-scroll-area"
        onScroll={(scrollEvent) => {
          const scrolled = scrollEvent.currentTarget.scrollTop > 0;
          setIsListScrolled((prev) => (prev === scrolled ? prev : scrolled));
        }}
        className={`h-full w-full overflow-x-clip ${
          isCalendarCollapsed ? "overflow-y-auto overscroll-y-contain" : "overflow-y-hidden"
        }`}
      >
        <div className="mx-auto w-full max-w-md px-4 pt-3 pb-24 md:max-w-3xl lg:mx-0 lg:max-w-none lg:px-10 lg:pt-5 lg:pb-16 xl:px-12">
          <PullToRefresh
            onRefresh={refreshCalendarEvents}
            disabled={isCalendarCollapsed || isListScrolled}
          >
            <section className="min-w-0 space-y-4">
              <div className="space-y-3">
                <CollapsibleCalendar
                  displayYear={displayYearMonth.year}
                  displayMonth={displayYearMonth.month}
                  todayDateKey={todayDateKey}
                  selectedDateKey={selectedDateKey}
                  focusedDateKey={focusedDateKey}
                  isCollapsed={isCalendarCollapsed}
                  eventCountsByDate={eventCountsByDate}
                  onSelectDate={handleSelectDate}
                  onCollapsedChange={setIsCalendarCollapsed}
                  onNavigatePrevious={() => {
                    handleNavigateCalendar(-1);
                  }}
                  onNavigateNext={() => {
                    handleNavigateCalendar(1);
                  }}
                  onGoToToday={handleGoToToday}
                />

                <div className="flex items-center justify-between gap-2 border-b border-[var(--surface-border)]/70 pb-2.5">
                  <div className="min-w-0 flex-1">
                    {hasCourseFilters ? (
                      <CourseFilterDropdown
                        options={filterOptions}
                        selectedKeys={effectiveSelectedFilters}
                        onToggleKey={handleToggleCourseFilter}
                        onSelectAll={() => {
                          setSelectedCourseFilters([]);
                        }}
                      />
                    ) : null}
                  </div>
                  <div className="shrink-0">
                    <CalendarAiExtractorControl
                      courses={favoriteCourses}
                      courseColorById={courseColorById}
                      onEvaluationsSaved={invalidateCustomEvents}
                    />
                  </div>
                </div>
              </div>

              {isLoading ? (
                <LoadingState label="Cargando fechas límite..." />
              ) : selectedDateKey !== null ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold text-[var(--text-secondary)]">
                      {formatSelectedDayHeading(selectedDateKey, todayDateKey)}
                    </h2>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedDateKey(null);
                      }}
                      className="cursor-pointer rounded-full border border-[var(--surface-border)] bg-[var(--surface-card)] px-3 py-1 text-xs font-semibold text-[var(--text-secondary)] transition hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)]"
                    >
                      Ver todos
                    </button>
                  </div>

                  {selectedDayEvents.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-10 text-center">
                      <CalendarBlank
                        weight="regular"
                        aria-hidden="true"
                        className="h-14 w-14 text-[var(--text-secondary)]/40"
                      />
                      <p className="mt-3 text-sm font-medium text-[var(--text-secondary)]">
                        Sin eventos
                      </p>
                    </div>
                  ) : (
                    renderEventList(selectedDayEvents)
                  )}
                </div>
              ) : visibleEvents.length === 0 ? (
                <div className="space-y-2">
                  <p className="text-sm font-semibold text-[var(--text-secondary)]">Hoy</p>
                  <div className="flex flex-col items-center justify-center py-10 text-center">
                    <CalendarBlank
                      weight="regular"
                      aria-hidden="true"
                      className="h-14 w-14 text-[var(--text-secondary)]/40"
                    />
                    <p className="mt-3 text-sm font-medium text-[var(--text-secondary)]">
                      Sin eventos
                    </p>
                    <p className="mt-1 max-w-xs text-xs text-[var(--text-secondary)]/75">
                      Cuando tus profesores publiquen fechas límite en tus materias favoritas
                      aparecerán aquí.
                    </p>
                  </div>
                </div>
              ) : filteredEvents.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-10 text-center">
                  <CalendarBlank
                    weight="regular"
                    aria-hidden="true"
                    className="h-14 w-14 text-[var(--text-secondary)]/40"
                  />
                  <p className="mt-3 text-sm font-medium text-[var(--text-secondary)]">
                    Sin eventos
                  </p>
                  <div className="mt-4">
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setSelectedCourseFilters([]);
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
                    const pendingLabel =
                      count === 1 ? "1 tarea pendiente" : `${count} tareas pendientes`;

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

                        {renderEventList(group.events)}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </PullToRefresh>
        </div>
      </div>

      <button
        type="button"
        aria-label="Crear evento"
        title="Crear evento"
        onClick={() => {
          void navigate("/calendar/events/new", {
            state: {
              backTo,
              ...(selectedDateKey ? { defaultDate: selectedDateKey } : {}),
            },
          });
        }}
        className="fixed right-5 bottom-[calc(5.25rem+env(safe-area-inset-bottom))] z-30 inline-flex h-12 w-12 cursor-pointer items-center justify-center rounded-full border border-[var(--surface-border)]/70 bg-[var(--surface-card)] text-[var(--brand-primary)] shadow-[0_8px_24px_-4px_rgba(0,0,0,0.22)] transition hover:scale-105 hover:border-[var(--brand-primary)]/40 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand-primary)] lg:right-8 lg:bottom-8"
      >
        <Plus className="h-5 w-5" weight="bold" aria-hidden="true" />
      </button>
    </PageLayout>
  );
}
