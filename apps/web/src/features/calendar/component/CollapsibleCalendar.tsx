import { CaretDown, CaretLeft, CaretRight } from "@phosphor-icons/react";
import { useEffect, useRef, useState, type PointerEvent, type TouchEvent } from "react";
import {
  buildMonthGrid,
  buildWeekRowForDate,
  CALENDAR_MONTH_NAMES,
  CALENDAR_WEEKDAY_LABELS,
  formatDayAriaLabel,
  parseDateKey,
  shiftDateKey,
  shiftMonth,
  type CalendarDayCell,
} from "../calendarGrid.ts";

const ROW_HEIGHT_PX = 48;
const SWIPE_VERTICAL_THRESHOLD_PX = 28;
const SWIPE_HORIZONTAL_THRESHOLD_PX = 48;
const SLIDE_TRANSITION_MS = 260;
const MAX_VISIBLE_EVENT_DOTS = 5;

export interface CollapsibleCalendarProps {
  displayYear: number;
  displayMonth: number;
  todayDateKey: string;
  selectedDateKey: string | null;
  focusedDateKey: string;
  isCollapsed: boolean;
  eventColorsByDate: ReadonlyMap<string, readonly string[]>;
  onSelectDate: (dateKey: string) => void;
  onCollapsedChange: (collapsed: boolean) => void;
  onNavigatePrevious: () => void;
  onNavigateNext: () => void;
  onGoToToday: () => void;
}

export function CollapsibleCalendar({
  displayYear,
  displayMonth,
  todayDateKey,
  selectedDateKey,
  focusedDateKey,
  isCollapsed,
  eventColorsByDate,
  onSelectDate,
  onCollapsedChange,
  onNavigatePrevious,
  onNavigateNext,
  onGoToToday,
}: CollapsibleCalendarProps) {
  const monthRows = buildMonthGrid(displayYear, displayMonth);
  const prevMonthTarget = shiftMonth(displayYear, displayMonth, -1);
  const nextMonthTarget = shiftMonth(displayYear, displayMonth, 1);
  const prevMonthRows = buildMonthGrid(prevMonthTarget.year, prevMonthTarget.month);
  const nextMonthRows = buildMonthGrid(nextMonthTarget.year, nextMonthTarget.month);

  const activeDateKey = selectedDateKey ?? focusedDateKey;
  const activeRowIndex = monthRows.findIndex((week) =>
    week.some((cell) => cell.dateKey === activeDateKey),
  );
  const resolvedRowIndex = activeRowIndex >= 0 ? activeRowIndex : 0;
  const currentWeekRow =
    activeRowIndex >= 0
      ? (monthRows[activeRowIndex] ?? [])
      : buildWeekRowForDate(activeDateKey, displayYear, displayMonth);

  const prevWeekDateKey = shiftDateKey(activeDateKey, -7);
  const nextWeekDateKey = shiftDateKey(activeDateKey, 7);
  const prevWeekParts = parseDateKey(prevWeekDateKey);
  const nextWeekParts = parseDateKey(nextWeekDateKey);
  const prevWeekRow = buildWeekRowForDate(
    prevWeekDateKey,
    prevWeekParts?.year ?? displayYear,
    prevWeekParts?.month ?? displayMonth,
  );
  const nextWeekRow = buildWeekRowForDate(
    nextWeekDateKey,
    nextWeekParts?.year ?? displayYear,
    nextWeekParts?.month ?? displayMonth,
  );

  // Track horizontal carousel drag & slide-to-commit animation
  const [dragOffsetX, setDragOffsetX] = useState(0);
  const [isHorizontalDragging, setIsHorizontalDragging] = useState(false);
  // settlingDir: -1 = animating to previous panel (0%), 1 = animating to next panel (-200%), 0 = centered (-100%)
  const [settlingDir, setSettlingDir] = useState<-1 | 0 | 1>(0);
  const [isSnapping, setIsSnapping] = useState(false);

  const viewportRef = useRef<HTMLDivElement>(null);
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingNavDirRef = useRef<-1 | 0 | 1>(0);
  const gestureStartRef = useRef<{ x: number; y: number } | null>(null);
  const gestureHandledRef = useRef(false);
  const horizontalLockRef = useRef(false);
  const dragOffsetRef = useRef(0);

  // Track vertical collapse/expand animation so horizontal week swipes never animate vertically
  const [collapseAnim, setCollapseAnim] = useState<{
    prevCollapsed: boolean;
    isAnimating: boolean;
  }>({
    prevCollapsed: isCollapsed,
    isAnimating: false,
  });

  if (isCollapsed !== collapseAnim.prevCollapsed) {
    setCollapseAnim({
      prevCollapsed: isCollapsed,
      isAnimating: true,
    });
  }

  useEffect(() => {
    if (!collapseAnim.isAnimating) {
      return;
    }
    const timer = setTimeout(() => {
      setCollapseAnim((current) =>
        current.isAnimating ? { ...current, isAnimating: false } : current,
      );
    }, 320);
    return () => {
      clearTimeout(timer);
    };
  }, [collapseAnim.isAnimating, isCollapsed]);

  // Track year change for subtle year roll animation in header
  const [yearAnim, setYearAnim] = useState<{
    prevYear: number;
    dir: -1 | 0 | 1;
    nonce: number;
  }>({
    prevYear: displayYear,
    dir: 0,
    nonce: 0,
  });

  if (displayYear !== yearAnim.prevYear) {
    setYearAnim({
      prevYear: displayYear,
      dir: displayYear > yearAnim.prevYear ? 1 : -1,
      nonce: yearAnim.nonce + 1,
    });
  }

  useEffect(() => {
    return () => {
      if (settleTimerRef.current !== null) {
        clearTimeout(settleTimerRef.current);
      }
    };
  }, []);

  function commitPendingNavigation() {
    if (settleTimerRef.current !== null) {
      clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
    const dir = pendingNavDirRef.current;
    if (dir === 0) {
      return;
    }
    pendingNavDirRef.current = 0;
    setIsSnapping(true);
    setSettlingDir(0);
    setDragOffsetX(0);
    dragOffsetRef.current = 0;
    if (dir === 1) {
      onNavigateNext();
    } else {
      onNavigatePrevious();
    }
    requestAnimationFrame(() => {
      setIsSnapping(false);
    });
  }

  function animateNavigate(direction: -1 | 1) {
    if (pendingNavDirRef.current !== 0) {
      commitPendingNavigation();
    }
    pendingNavDirRef.current = direction;
    setIsSnapping(false);
    setIsHorizontalDragging(false);
    setDragOffsetX(0);
    dragOffsetRef.current = 0;
    setSettlingDir(direction);

    settleTimerRef.current = setTimeout(() => {
      commitPendingNavigation();
    }, SLIDE_TRANSITION_MS);
  }

  function startGesture(clientX: number, clientY: number) {
    if (pendingNavDirRef.current !== 0) {
      commitPendingNavigation();
    }
    gestureStartRef.current = { x: clientX, y: clientY };
    gestureHandledRef.current = false;
    horizontalLockRef.current = false;
    dragOffsetRef.current = 0;
  }

  function finishHorizontalOrReset(deltaX: number) {
    const viewportWidth = viewportRef.current?.clientWidth ?? 320;
    const commitThreshold = Math.min(SWIPE_HORIZONTAL_THRESHOLD_PX, viewportWidth * 0.22);

    gestureStartRef.current = null;
    const wasHorizontal = horizontalLockRef.current;
    horizontalLockRef.current = false;
    setIsHorizontalDragging(false);

    if (wasHorizontal && Math.abs(deltaX) >= commitThreshold) {
      animateNavigate(deltaX < 0 ? 1 : -1);
      return;
    }

    setDragOffsetX(0);
    dragOffsetRef.current = 0;
  }

  function evaluateGesture(clientX: number, clientY: number, isEnd: boolean): boolean {
    const start = gestureStartRef.current;
    if (!start || gestureHandledRef.current) {
      return false;
    }

    const deltaX = clientX - start.x;
    const deltaY = clientY - start.y;
    const absX = Math.abs(deltaX);
    const absY = Math.abs(deltaY);

    if (!horizontalLockRef.current && absY >= SWIPE_VERTICAL_THRESHOLD_PX && absY > absX) {
      if (deltaY < 0 && !isCollapsed) {
        gestureHandledRef.current = true;
        onCollapsedChange(true);
        return true;
      }
      if (deltaY > 0 && isCollapsed) {
        gestureHandledRef.current = true;
        onCollapsedChange(false);
        return true;
      }
    }

    if (!isEnd && (horizontalLockRef.current || (absX > 8 && absX > absY))) {
      horizontalLockRef.current = true;
      setIsHorizontalDragging(true);
      const viewportWidth = viewportRef.current?.clientWidth ?? 320;
      const clamped = Math.max(-viewportWidth, Math.min(viewportWidth, deltaX));
      dragOffsetRef.current = clamped;
      setDragOffsetX(clamped);
      return true;
    }

    if (isEnd) {
      if (horizontalLockRef.current || (absX >= SWIPE_HORIZONTAL_THRESHOLD_PX && absX > absY)) {
        horizontalLockRef.current = true;
        finishHorizontalOrReset(deltaX);
        return true;
      }
      finishHorizontalOrReset(0);
    }

    return false;
  }

  function handleTouchStart(event: TouchEvent<HTMLDivElement>) {
    if (event.touches.length !== 1) {
      return;
    }
    const touch = event.touches[0];
    if (!touch) {
      return;
    }
    startGesture(touch.clientX, touch.clientY);
  }

  function handleTouchMove(event: TouchEvent<HTMLDivElement>) {
    if (event.touches.length !== 1 || !gestureStartRef.current) {
      return;
    }
    const touch = event.touches[0];
    if (!touch) {
      return;
    }
    const deltaY = touch.clientY - gestureStartRef.current.y;
    if (isCollapsed && deltaY > 8 && !horizontalLockRef.current) {
      event.stopPropagation();
    }
    if (evaluateGesture(touch.clientX, touch.clientY, false)) {
      event.stopPropagation();
    }
  }

  function handleTouchEnd(event: TouchEvent<HTMLDivElement>) {
    const touch = event.changedTouches[0];
    if (touch) {
      evaluateGesture(touch.clientX, touch.clientY, true);
    } else {
      finishHorizontalOrReset(dragOffsetRef.current);
    }
  }

  function handleTouchCancel() {
    finishHorizontalOrReset(0);
  }

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType === "touch" || event.button !== 0) {
      return;
    }
    startGesture(event.clientX, event.clientY);
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType === "touch" || !gestureStartRef.current) {
      return;
    }
    evaluateGesture(event.clientX, event.clientY, false);
  }

  function handlePointerUp(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType === "touch") {
      return;
    }
    evaluateGesture(event.clientX, event.clientY, true);
  }

  function handlePointerCancel(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType === "touch") {
      return;
    }
    finishHorizontalOrReset(0);
  }

  const todayParts = parseDateKey(todayDateKey);
  const isViewingTodayMonth =
    todayParts !== null &&
    todayParts.year === displayYear &&
    todayParts.month === displayMonth;
  const showTodayButton = !isViewingTodayMonth || selectedDateKey !== null;

  const monthName = CALENDAR_MONTH_NAMES[displayMonth - 1] ?? "";
  const expandedHeightPx = monthRows.length * ROW_HEIGHT_PX;
  const useSingleWeekFallback = isCollapsed && activeRowIndex < 0;

  const yearAnimClass =
    yearAnim.nonce > 0 && yearAnim.dir === 1
      ? "calendar-year-roll-next"
      : yearAnim.nonce > 0 && yearAnim.dir === -1
        ? "calendar-year-roll-prev"
        : "";

  const trackTransform =
    settlingDir === 1
      ? "translate3d(-200%, 0, 0)"
      : settlingDir === -1
        ? "translate3d(0%, 0, 0)"
        : dragOffsetX !== 0
          ? `translate3d(calc(-100% + ${dragOffsetX}px), 0, 0)`
          : "translate3d(-100%, 0, 0)";

  const shouldAnimateTrack = !isHorizontalDragging && !isSnapping;

  function renderDayCell(cell: CalendarDayCell, isPreview: boolean) {
    const isToday = cell.dateKey === todayDateKey;
    const isSelected = selectedDateKey !== null && cell.dateKey === selectedDateKey;
    const eventColors = eventColorsByDate.get(cell.dateKey) ?? [];
    const visibleDotColors = eventColors.slice(0, MAX_VISIBLE_EVENT_DOTS);
    const hasEvents = visibleDotColors.length > 0;
    const isDimmedOverflow = !cell.isCurrentMonth && !isCollapsed;

    let textToneClass = "font-medium text-[var(--text-primary)]";
    if (isSelected) {
      textToneClass = "font-bold text-[var(--brand-primary-fg)]";
    } else if (isDimmedOverflow) {
      textToneClass = "font-normal text-[var(--text-secondary)]/35";
    } else if (isToday) {
      textToneClass = "font-bold text-[var(--brand-primary)]";
    } else if (cell.isWeekend) {
      textToneClass = "font-medium text-[var(--text-secondary)]/70";
    }

    const circleClass = `relative flex h-10 w-10 flex-col items-center justify-center rounded-full text-[15px] leading-none transition-colors ${isSelected
      ? "bg-[var(--brand-primary)] shadow-xs"
      : isToday
        ? "ring-1 ring-[var(--brand-primary)]/45 hover:bg-[var(--surface-elevated)]"
        : "hover:bg-[var(--surface-elevated)]"
      } ${textToneClass}`;

    const dotsElement = hasEvents ? (
      <span
        aria-hidden="true"
        data-testid={isPreview ? undefined : `calendar-dots-${cell.dateKey}`}
        className={`flex items-center justify-center gap-0.5 ${isSelected
          ? "mt-1"
          : `absolute -bottom-1 ${isDimmedOverflow ? "opacity-45" : ""}`
          }`}
      >
        {visibleDotColors.map((color, index) => (
          <span
            key={`${color}-${index}`}
            className={`h-[5px] w-[5px] rounded-full ${isSelected ? "bg-[var(--brand-primary-fg)]" : ""}`}
            style={isSelected ? undefined : { backgroundColor: color }}
          />
        ))}
      </span>
    ) : null;

    if (isPreview) {
      return (
        <div key={cell.dateKey} className="flex h-12 items-center justify-center">
          <span className={circleClass}>
            <span className="calendar-day-label">{cell.day}</span>
            {dotsElement}
          </span>
        </div>
      );
    }

    return (
      <div key={cell.dateKey} className="flex h-12 items-center justify-center">
        <button
          type="button"
          aria-label={formatDayAriaLabel(cell)}
          aria-pressed={selectedDateKey === cell.dateKey}
          aria-current={isToday ? "date" : undefined}
          data-date={cell.dateKey}
          onClick={() => {
            onSelectDate(cell.dateKey);
          }}
          className={`${circleClass} cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand-primary)]`}
        >
          <span className="calendar-day-label">{cell.day}</span>
          {dotsElement}
        </button>
      </div>
    );
  }

  function renderPreviewPanel(rows: readonly CalendarDayCell[][], weekRow: readonly CalendarDayCell[]) {
    if (isCollapsed) {
      return (
        <div aria-hidden="true" className="pointer-events-none grid w-full shrink-0 grid-cols-7">
          {weekRow.map((cell) => renderDayCell(cell, true))}
        </div>
      );
    }

    return (
      <div aria-hidden="true" className="pointer-events-none w-full shrink-0">
        {rows.map((week, rowIndex) => (
          <div key={week[0]?.dateKey ?? rowIndex} className="grid grid-cols-7">
            {week.map((cell) => renderDayCell(cell, true))}
          </div>
        ))}
      </div>
    );
  }

  return (
    <div
      data-testid="collapsible-calendar"
      data-view-mode={isCollapsed ? "week" : "month"}
      data-pull-to-refresh-ignore={isCollapsed ? "true" : undefined}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchCancel}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      style={{ touchAction: "none" }}
      className="select-none rounded-2xl border border-[var(--surface-border)]/70 bg-[var(--surface-card)] px-2 pt-3 pb-1 shadow-xs"
    >
      <div className="mb-2 flex items-center justify-between gap-2 px-2">
        <div className="flex min-w-0 items-center gap-2">
          <h2 className="flex min-w-0 items-center gap-1 overflow-hidden text-sm font-bold tracking-tight text-[var(--text-primary)]">
            <span className="inline-block truncate">{monthName}</span>
            <span
              key={`year-${yearAnim.nonce}`}
              data-testid="calendar-year-label"
              className={`inline-block shrink-0 rounded-md px-1 py-0.5 ${yearAnimClass}`}
            >
              {displayYear}
            </span>
          </h2>
          {showTodayButton ? (
            <button
              type="button"
              onClick={onGoToToday}
              className="shrink-0 cursor-pointer rounded-full bg-[var(--brand-primary)]/10 px-2.5 py-0.5 text-[11px] font-semibold text-[var(--brand-primary)] transition hover:bg-[var(--brand-primary)]/20"
            >
              Hoy
            </button>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            aria-label={isCollapsed ? "Semana anterior" : "Mes anterior"}
            onClick={() => {
              animateNavigate(-1);
            }}
            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-[var(--text-secondary)] transition hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
          >
            <CaretLeft weight="bold" aria-hidden="true" className="h-4 w-4" />
          </button>
          <button
            type="button"
            aria-label={isCollapsed ? "Semana siguiente" : "Mes siguiente"}
            onClick={() => {
              animateNavigate(1);
            }}
            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-[var(--text-secondary)] transition hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
          >
            <CaretRight weight="bold" aria-hidden="true" className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div
        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
        role="row"
        aria-label="Días de la semana"
        className="mb-1 grid grid-cols-7 text-center"
      >
        {CALENDAR_WEEKDAY_LABELS.map((label, index) => {
          const isWeekend = index === 0 || index === 6;
          return (
            <div
              key={label}
              // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
              role="columnheader"
              className={`py-1 text-[11px] font-semibold tracking-wider ${isWeekend
                ? "text-[var(--text-secondary)]/60"
                : "text-[var(--text-primary)]/85"
                }`}
            >
              {label}
            </div>
          );
        })}
      </div>

      <div
        ref={viewportRef}
        data-testid="calendar-grid-viewport"
        className="overflow-hidden transition-[height] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]"
        style={{
          height: `${isCollapsed ? ROW_HEIGHT_PX : expandedHeightPx}px`,
        }}
      >
        <div
          data-testid="calendar-carousel-track"
          className={`flex items-start ${shouldAnimateTrack
            ? "transition-transform duration-[260ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
            : ""
            }`}
          style={{ transform: trackTransform }}
        >
          {renderPreviewPanel(prevMonthRows, prevWeekRow)}

          <div className="w-full shrink-0">
            {useSingleWeekFallback ? (
              <div role="grid" aria-label="Calendario semanal" className="grid grid-cols-7">
                {currentWeekRow.map((cell) => renderDayCell(cell, false))}
              </div>
            ) : (
              <div
                role="grid"
                aria-label={isCollapsed ? "Calendario semanal" : "Calendario mensual"}
                className={
                  collapseAnim.isAnimating
                    ? "transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]"
                    : ""
                }
                style={{
                  transform: isCollapsed
                    ? `translate3d(0, -${resolvedRowIndex * ROW_HEIGHT_PX}px, 0)`
                    : "translate3d(0, 0, 0)",
                }}
              >
                {monthRows.map((week, rowIndex) => (
                  <div
                    key={week[0]?.dateKey ?? rowIndex}
                    // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
                    role="row"
                    aria-hidden={isCollapsed && rowIndex !== resolvedRowIndex}
                    className="grid grid-cols-7"
                  >
                    {week.map((cell) => renderDayCell(cell, false))}
                  </div>
                ))}
              </div>
            )}
          </div>

          {renderPreviewPanel(nextMonthRows, nextWeekRow)}
        </div>
      </div>

      <div className="flex justify-center pt-1 pb-0.5">
        <button
          type="button"
          aria-label={
            isCollapsed ? "Expandir calendario mensual" : "Contraer calendario a vista semanal"
          }
          aria-expanded={!isCollapsed}
          onClick={() => {
            onCollapsedChange(!isCollapsed);
          }}
          className="inline-flex h-6 w-20 cursor-pointer items-center justify-center rounded-full text-[var(--text-secondary)]/70 transition hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
        >
          {isCollapsed ? (
            <CaretDown weight="bold" aria-hidden="true" className="h-4 w-4" />
          ) : (
            <span
              aria-hidden="true"
              className="h-1 w-9 rounded-full bg-[var(--surface-border)]"
            />
          )}
        </button>
      </div>
    </div>
  );
}
