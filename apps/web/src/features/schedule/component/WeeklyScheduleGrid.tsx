import {
  SCHEDULE_DAY_LABELS,
  type MatchedScheduleBlock,
  type ScheduleDayOfWeek,
} from "@modulo7/shared";
import { Link } from "react-router";
import type { CurrentScheduleTime } from "../scheduleService.ts";

const ROW_HEIGHT_PX = 46;
const BASE_WEEKDAYS: readonly ScheduleDayOfWeek[] = [1, 2, 3, 4, 5];

function formatHourRangeLabel(hour24: number): string {
  const format12 = (h: number) => {
    const mod = h % 12;
    return mod === 0 ? 12 : mod;
  };
  const nextHour24 = hour24 + 1;
  const suffix = nextHour24 >= 12 && nextHour24 < 24 ? "pm" : "am";
  return `${format12(hour24)}:00 -\n${format12(nextHour24)}:00${suffix}`;
}

/**
 * Snaps :50 class end times (e.g. 09:50) up to the top of the next hour (10:00)
 * so blocks align cleanly with the hourly grid just like the reference layout.
 */
function resolveVisualEndMinutes(startMinutes: number, endMinutes: number): number {
  const remainder = endMinutes % 60;
  if (remainder >= 45 && remainder <= 59) {
    return endMinutes + (60 - remainder);
  }
  return Math.max(startMinutes + 30, endMinutes);
}

export interface WeeklyScheduleGridProps {
  blocks: readonly MatchedScheduleBlock[];
  currentTime: CurrentScheduleTime;
}

export function WeeklyScheduleGrid({ blocks, currentTime }: WeeklyScheduleGridProps) {
  const hasSaturday = blocks.some((b) => b.dayOfWeek === 6);
  const hasSunday = blocks.some((b) => b.dayOfWeek === 7);

  const days: ScheduleDayOfWeek[] = [
    ...BASE_WEEKDAYS,
    ...(hasSaturday ? ([6] as ScheduleDayOfWeek[]) : []),
    ...(hasSunday ? ([7] as ScheduleDayOfWeek[]) : []),
  ];

  const minBlockHour =
    blocks.length > 0 ? Math.floor(Math.min(...blocks.map((b) => b.startMinutes)) / 60) : 7;
  const maxBlockHour =
    blocks.length > 0
      ? Math.ceil(
          Math.max(...blocks.map((b) => resolveVisualEndMinutes(b.startMinutes, b.endMinutes))) / 60,
        )
      : 19;

  const startHour = Math.min(7, minBlockHour);
  const endHour = Math.max(19, maxBlockHour);
  const hours: number[] = [];
  for (let h = startHour; h < endHour; h += 1) {
    hours.push(h);
  }

  const gridStartMinutes = startHour * 60;
  const totalGridHeight = hours.length * ROW_HEIGHT_PX;

  const blocksByDay = new Map<ScheduleDayOfWeek, MatchedScheduleBlock[]>();
  for (const day of days) {
    blocksByDay.set(day, []);
  }
  for (const block of blocks) {
    blocksByDay.get(block.dayOfWeek)?.push(block);
  }

  const minWidthPx = 58 + days.length * 130;

  return (
    <div className="overflow-x-auto rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-card)]">
      <div style={{ minWidth: `${minWidthPx}px` }}>
        {/* Header Row */}
        <div
          className="grid border-b border-[var(--surface-border)] bg-[var(--surface-elevated)]"
          style={{ gridTemplateColumns: `58px repeat(${days.length}, minmax(0, 1fr))` }}
        >
          <div className="sticky left-0 z-20 flex items-center justify-center border-r border-[var(--surface-border)] bg-[var(--surface-elevated)] px-1 py-1.5 text-[10px] font-bold tracking-wider text-[var(--text-primary)] uppercase">
            HORA
          </div>
          {days.map((day) => {
            const isToday = day === currentTime.dayOfWeek;
            return (
              <div
                key={day}
                className={`flex items-center justify-center border-r border-[var(--surface-border)] px-1.5 py-1.5 text-[10px] font-bold tracking-wider uppercase last:border-r-0 ${
                  isToday
                    ? "bg-[var(--brand-secondary-soft)] text-[var(--brand-secondary)]"
                    : "text-[var(--text-primary)]"
                }`}
              >
                {SCHEDULE_DAY_LABELS[day]}
              </div>
            );
          })}
        </div>

        {/* Time Grid Body */}
        <div
          className="grid"
          style={{ gridTemplateColumns: `58px repeat(${days.length}, minmax(0, 1fr))` }}
        >
          {/* Sticky HORA column */}
          <div className="sticky left-0 z-20 border-r border-[var(--surface-border)] bg-[var(--surface-elevated)]">
            {hours.map((hour) => (
              <div
                key={hour}
                style={{ height: `${ROW_HEIGHT_PX}px` }}
                className="flex items-center justify-center border-b border-[var(--surface-border)] px-1 text-center text-[9px] leading-tight font-medium whitespace-pre-line text-[var(--text-secondary)] last:border-b-0"
              >
                {formatHourRangeLabel(hour)}
              </div>
            ))}
          </div>

          {/* Day columns */}
          {days.map((day) => {
            const isToday = day === currentTime.dayOfWeek;
            const dayBlocks = blocksByDay.get(day) ?? [];

            return (
              <div
                key={day}
                style={{ height: `${totalGridHeight}px` }}
                className={`relative border-r border-[var(--surface-border)] last:border-r-0 ${
                  isToday ? "bg-[var(--brand-secondary-soft)]/25" : "bg-[var(--surface-card)]"
                }`}
              >
                {/* Hour guide lines */}
                {hours.map((hour) => (
                  <div
                    key={hour}
                    style={{ height: `${ROW_HEIGHT_PX}px` }}
                    className="border-b border-[var(--surface-border)]/70 last:border-b-0"
                  />
                ))}

                {/* Class blocks */}
                {dayBlocks.map((block) => {
                  const visualEnd = resolveVisualEndMinutes(block.startMinutes, block.endMinutes);
                  const topPx = ((block.startMinutes - gridStartMinutes) / 60) * ROW_HEIGHT_PX;
                  const heightPx = Math.max(
                    ((visualEnd - block.startMinutes) / 60) * ROW_HEIGHT_PX - 2,
                    36,
                  );
                  const isCurrentClass =
                    block.dayOfWeek === currentTime.dayOfWeek &&
                    currentTime.minutesFromMidnight >= block.startMinutes &&
                    currentTime.minutesFromMidnight < block.endMinutes;

                  const roomLabel = block.room ?? "Por asignar";
                  const professorLabel = block.professor ?? "Por asignar";
                  const isCompactBlock = heightPx < 56;

                  return (
                    <Link
                      key={`${block.courseId}:${block.id}`}
                      to={`/courses/${block.courseId}`}
                      data-testid={`schedule-block-${block.id}`}
                      data-current-class={isCurrentClass ? "true" : "false"}
                      style={{
                        top: `${topPx + 1}px`,
                        height: `${heightPx}px`,
                      }}
                      className={`group absolute inset-x-0.5 z-10 flex flex-col justify-start overflow-hidden rounded-md border px-1.5 py-1 text-left transition ${
                        isCurrentClass
                          ? "border-2 border-[var(--brand-primary)] bg-[var(--brand-secondary-soft)] shadow-sm ring-1 ring-[var(--brand-primary)]/40"
                          : "border-[var(--surface-border)] bg-[var(--surface-elevated)] hover:border-[var(--brand-secondary)] hover:bg-[var(--brand-secondary-soft)]/50"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-1">
                        <p
                          className={`${isCompactBlock ? "line-clamp-1" : "line-clamp-2"} text-[11px] leading-tight font-semibold text-[var(--text-primary)]`}
                        >
                          {block.courseName}
                        </p>
                        {isCurrentClass ? (
                          <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-[var(--brand-primary)] px-1 py-0.5 text-[8px] leading-none font-bold text-[var(--brand-primary-fg)] uppercase">
                            <span className="h-1 w-1 animate-pulse rounded-full bg-current" />
                            En curso
                          </span>
                        ) : null}
                      </div>

                      <p
                        className={`truncate text-[10px] leading-tight ${
                          block.room
                            ? "font-medium text-[var(--text-primary)]/90"
                            : "italic text-[var(--text-secondary)]"
                        }`}
                      >
                        ( {roomLabel} )
                      </p>

                      {!isCompactBlock ? (
                        <>
                          <p
                            className={`truncate text-[9px] leading-tight ${
                              block.professor
                                ? "text-[var(--text-secondary)]"
                                : "italic text-[var(--text-secondary)]/80"
                            }`}
                          >
                            {professorLabel}
                          </p>

                          <p className="text-[9px] leading-tight font-medium text-[var(--text-secondary)] tabular-nums">
                            {block.nrc}
                          </p>
                        </>
                      ) : null}
                    </Link>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
