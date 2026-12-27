import {
  cloneDefaultScheduleCustomization,
  SCHEDULE_DAY_LABELS,
  type CustomScheduleBlock,
  type MatchedScheduleBlock,
  type ScheduleBlockStyle,
  type ScheduleCanvasTheme,
  type ScheduleCustomization,
  type ScheduleDayOfWeek,
  type ScheduleDecorationPreset,
  type ScheduleGridLineStyle,
} from "@modulo7/shared";
import { useEffect, useRef, type CSSProperties, type RefObject } from "react";
import { Link } from "react-router";
import { isLightCourseColor } from "../../../lib/domain/courseVisuals.ts";
import type { CurrentScheduleTime } from "../scheduleService.ts";

const ROW_HEIGHT_PX = 46;
const TIME_COL_WIDTH_PX = 58;
const BASE_WEEKDAYS: readonly ScheduleDayOfWeek[] = [1, 2, 3, 4, 5];
const DEFAULT_FREE_BLOCK_COLOR = "#64748B";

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

type GridEntry =
  | { kind: "course"; block: MatchedScheduleBlock }
  | { kind: "custom"; block: CustomScheduleBlock };

interface CanvasPalette {
  wrapperClass: string;
  wrapperStyle?: CSSProperties;
  headerBgClass: string;
  headerTextClass: string;
  stickyBgClass: string;
  gridBorderColor: string;
  timeTextClass: string;
  todayTintClass: string;
  todayHeaderClass: string;
  isDark: boolean;
}

function getCanvasPalette(theme: ScheduleCanvasTheme): CanvasPalette {
  switch (theme) {
    case "light":
      return {
        wrapperClass: "border-slate-200 bg-white text-slate-900",
        headerBgClass: "bg-slate-50",
        headerTextClass: "text-slate-700",
        stickyBgClass: "bg-slate-50",
        gridBorderColor: "rgba(148, 163, 184, 0.35)",
        timeTextClass: "text-slate-500",
        todayTintClass: "bg-sky-50/70",
        todayHeaderClass: "bg-sky-100 text-sky-800",
        isDark: false,
      };
    case "dark_solid":
      return {
        wrapperClass: "border-zinc-700 bg-[#0B0F17] text-zinc-100",
        headerBgClass: "bg-[#111827]",
        headerTextClass: "text-zinc-200",
        stickyBgClass: "bg-[#0F172A]",
        gridBorderColor: "rgba(148, 163, 184, 0.25)",
        timeTextClass: "text-zinc-400",
        todayTintClass: "bg-zinc-800/35",
        todayHeaderClass: "bg-zinc-800 text-white",
        isDark: true,
      };
    case "dark_themed":
      return {
        wrapperClass: "border-indigo-400/30 text-indigo-50",
        wrapperStyle: {
          background:
            "radial-gradient(circle at 15% 10%, rgba(99,102,241,0.28), transparent 45%), radial-gradient(circle at 88% 85%, rgba(236,72,153,0.22), transparent 42%), #0F1021",
        },
        headerBgClass: "bg-[#161733]",
        headerTextClass: "text-indigo-100",
        stickyBgClass: "bg-[#14152E]",
        gridBorderColor: "rgba(165, 180, 252, 0.24)",
        timeTextClass: "text-indigo-200/80",
        todayTintClass: "bg-indigo-500/15",
        todayHeaderClass: "bg-indigo-500/30 text-white",
        isDark: true,
      };
    case "default":
    default:
      return {
        wrapperClass:
          "border-[var(--surface-border)] bg-[var(--surface-card)] text-[var(--text-primary)]",
        headerBgClass: "bg-[var(--surface-elevated)]",
        headerTextClass: "text-[var(--text-primary)]",
        stickyBgClass: "bg-[var(--surface-elevated)]",
        gridBorderColor: "var(--surface-border)",
        timeTextClass: "text-[var(--text-secondary)]",
        todayTintClass: "bg-[var(--brand-secondary-soft)]/25",
        todayHeaderClass: "bg-[var(--brand-secondary-soft)] text-[var(--brand-secondary)]",
        isDark: false,
      };
  }
}

function getGridLineBorderStyle(style: ScheduleGridLineStyle): "solid" | "dashed" {
  return style === "dashed" ? "dashed" : "solid";
}

function getBlockPresentation(
  blockColor: string,
  blockStyle: ScheduleBlockStyle,
  canvasTheme: ScheduleCanvasTheme,
  isCurrentClass: boolean,
): {
  style: CSSProperties;
  titleStyle?: CSSProperties;
  metaTextClass: string;
  subTextClass: string;
  titleClass: string;
} {
  const isDarkCanvas = canvasTheme === "dark_solid" || canvasTheme === "dark_themed";
  const isLightColor = isLightCourseColor(blockColor);

  if (blockStyle === "solid") {
    return {
      style: {
        backgroundColor: blockColor,
        borderColor: isCurrentClass ? "#FFFFFF" : "rgba(255,255,255,0.22)",
        borderWidth: isCurrentClass ? 2 : 1,
        color: isLightColor ? "#0F172A" : "#FFFFFF",
      },
      titleClass: isLightColor ? "text-slate-900" : "text-white",
      metaTextClass: isLightColor ? "text-slate-900/85" : "text-white/90",
      subTextClass: isLightColor ? "text-slate-800/80" : "text-white/80",
    };
  }

  if (blockStyle === "outline") {
    return {
      style: {
        backgroundColor: isDarkCanvas
          ? "#0F172A"
          : canvasTheme === "light"
            ? "#FFFFFF"
            : "var(--surface-card)",
        borderColor: blockColor,
        borderWidth: isCurrentClass ? 3 : 2,
      },
      titleStyle: {
        color: isDarkCanvas ? `color-mix(in srgb, ${blockColor} 80%, #ffffff)` : blockColor,
      },
      titleClass: "",
      metaTextClass: isDarkCanvas
        ? "text-zinc-200"
        : canvasTheme === "light"
          ? "text-slate-700"
          : "text-[var(--text-primary)]/90",
      subTextClass: isDarkCanvas
        ? "text-zinc-400"
        : canvasTheme === "light"
          ? "text-slate-500"
          : "text-[var(--text-secondary)]",
    };
  }

  if (blockStyle === "dotted") {
    const dottedBg =
      canvasTheme === "light"
        ? `color-mix(in srgb, ${blockColor} 10%, #ffffff)`
        : isDarkCanvas
          ? `color-mix(in srgb, ${blockColor} 16%, #0F172A)`
          : `color-mix(in srgb, ${blockColor} 10%, var(--surface-card))`;

    return {
      style: {
        backgroundColor: dottedBg,
        borderColor: blockColor,
        borderStyle: "dotted",
        borderWidth: isCurrentClass ? 3 : 2,
      },
      titleStyle: {
        color: isDarkCanvas ? `color-mix(in srgb, ${blockColor} 80%, #ffffff)` : blockColor,
      },
      titleClass: "",
      metaTextClass: isDarkCanvas
        ? "text-zinc-200"
        : canvasTheme === "light"
          ? "text-slate-700"
          : "text-[var(--text-primary)]/90",
      subTextClass: isDarkCanvas
        ? "text-zinc-400"
        : canvasTheme === "light"
          ? "text-slate-500"
          : "text-[var(--text-secondary)]",
    };
  }

  // pastel (default)
  const pastelBaseBg =
    canvasTheme === "light"
      ? `color-mix(in srgb, ${blockColor} 18%, #ffffff)`
      : isDarkCanvas
        ? `color-mix(in srgb, ${blockColor} 24%, #111827)`
        : `color-mix(in srgb, ${blockColor} 15%, var(--surface-card))`;

  return {
    style: {
      backgroundColor: pastelBaseBg,
      borderColor: isCurrentClass
        ? blockColor
        : `color-mix(in srgb, ${blockColor} ${isDarkCanvas ? "55%" : "45%"}, transparent)`,
      borderWidth: isCurrentClass ? 2 : 1,
    },
    titleClass: isDarkCanvas
      ? "text-zinc-50"
      : canvasTheme === "light"
        ? "text-slate-900"
        : "text-[var(--text-primary)]",
    metaTextClass: isDarkCanvas
      ? "text-zinc-200"
      : canvasTheme === "light"
        ? "text-slate-800/90"
        : "text-[var(--text-primary)]/90",
    subTextClass: isDarkCanvas
      ? "text-zinc-300/85"
      : canvasTheme === "light"
        ? "text-slate-600"
        : "text-[var(--text-secondary)]",
  };
}

function VectorDecorations({
  preset,
  isDark,
}: {
  preset: ScheduleDecorationPreset;
  isDark: boolean;
}) {
  if (preset === "none") {
    return null;
  }
  const color = isDark ? "rgba(255,255,255,0.6)" : "rgba(52,99,167,0.42)";
  const softColor = isDark ? "rgba(199,210,254,0.35)" : "rgba(52,99,167,0.22)";

  if (preset === "dots") {
    return (
      <svg
        aria-hidden="true"
        data-testid="schedule-decoration-dots"
        className="pointer-events-none absolute inset-0 z-0 h-full w-full"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <pattern id="schedule-dots" width="24" height="24" patternUnits="userSpaceOnUse">
            <circle cx="4" cy="4" r="1.4" fill={softColor} />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#schedule-dots)" />
      </svg>
    );
  }

  if (preset === "sparkles") {
    return (
      <svg
        aria-hidden="true"
        data-testid="schedule-decoration-sparkles"
        className="pointer-events-none absolute inset-0 z-0 h-full w-full"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <pattern id="schedule-sparkles" width="180" height="160" patternUnits="userSpaceOnUse">
            <path d="M28 18l3 8 8 3-8 3-3 8-3-8-8-3 8-3z" fill={color} />
            <path d="M138 56l4 10 10 4-10 4-4 10-4-10-10-4 10-4z" fill={softColor} />
            <path
              d="M74 122l2.5 6.5 6.5 2.5-6.5 2.5-2.5 6.5-2.5-6.5-6.5-2.5 6.5-2.5z"
              fill={color}
            />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#schedule-sparkles)" />
      </svg>
    );
  }

  // stars
  return (
    <svg
      aria-hidden="true"
      data-testid="schedule-decoration-stars"
      className="pointer-events-none absolute inset-0 z-0 h-full w-full"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <pattern id="schedule-stars" width="220" height="180" patternUnits="userSpaceOnUse">
          <path d="M36 22l3 8.5L47.5 34l-8.5 3.5L36 46l-3-8.5L24.5 34l8.5-3.5z" fill={color} />
          <path
            d="M168 118l3.5 9.5 9.5 3.5-9.5 3.5-3.5 9.5-3.5-9.5-9.5-3.5 9.5-3.5z"
            fill={color}
          />
          <circle cx="118" cy="34" r="2.2" fill={color} />
          <circle cx="192" cy="52" r="1.6" fill={softColor} />
          <circle cx="72" cy="112" r="2" fill={softColor} />
          <circle cx="24" cy="152" r="1.5" fill={color} />
          <circle cx="148" cy="16" r="1.4" fill={softColor} />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#schedule-stars)" />
    </svg>
  );
}

export interface ScheduleSlotSelection {
  dayOfWeek: ScheduleDayOfWeek;
  hour: number;
}

export interface WeeklyScheduleGridProps {
  blocks: readonly MatchedScheduleBlock[];
  customBlocks?: readonly CustomScheduleBlock[];
  currentTime: CurrentScheduleTime;
  customization?: ScheduleCustomization;
  getCourseColor?: (courseId: number) => string;
  onSelectCustomBlock?: (block: CustomScheduleBlock) => void;
  selectionMode?: boolean;
  selectionStart?: ScheduleSlotSelection | null;
  onSelectSlot?: (dayOfWeek: ScheduleDayOfWeek, hour: number) => void;
  gridRef?: RefObject<HTMLDivElement | null>;
}

export function WeeklyScheduleGrid({
  blocks,
  customBlocks = [],
  currentTime,
  customization = cloneDefaultScheduleCustomization(),
  getCourseColor,
  onSelectCustomBlock,
  selectionMode = false,
  selectionStart = null,
  onSelectSlot,
  gridRef,
}: WeeklyScheduleGridProps) {
  const allEntries: GridEntry[] = [
    ...blocks.map((block) => ({ kind: "course" as const, block })),
    ...customBlocks.map((block) => ({ kind: "custom" as const, block })),
  ];

  const hasSaturday = allEntries.some((e) => e.block.dayOfWeek === 6);
  const hasSunday = allEntries.some((e) => e.block.dayOfWeek === 7);

  const days: ScheduleDayOfWeek[] = [
    ...BASE_WEEKDAYS,
    ...(hasSaturday ? ([6] as ScheduleDayOfWeek[]) : []),
    ...(hasSunday ? ([7] as ScheduleDayOfWeek[]) : []),
  ];

  const minBlockHour =
    allEntries.length > 0
      ? Math.floor(Math.min(...allEntries.map((e) => e.block.startMinutes)) / 60)
      : 7;
  const maxBlockHour =
    allEntries.length > 0
      ? Math.ceil(
          Math.max(
            ...allEntries.map((e) =>
              resolveVisualEndMinutes(e.block.startMinutes, e.block.endMinutes),
            ),
          ) / 60,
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

  const entriesByDay = new Map<ScheduleDayOfWeek, GridEntry[]>();
  for (const day of days) {
    entriesByDay.set(day, []);
  }
  for (const entry of allEntries) {
    entriesByDay.get(entry.block.dayOfWeek)?.push(entry);
  }

  const minWidthPx = TIME_COL_WIDTH_PX + days.length * 130;
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const todayHeaderRef = useRef<HTMLDivElement | null>(null);
  const hasAutoScrolledRef = useRef(false);

  useEffect(() => {
    if (hasAutoScrolledRef.current) {
      return;
    }

    const container = scrollContainerRef.current;
    const todayEl = todayHeaderRef.current;
    if (!container || !todayEl) {
      return;
    }

    if (container.scrollWidth <= container.clientWidth) {
      return;
    }

    const visibleWidth = container.clientWidth - TIME_COL_WIDTH_PX;
    const rawTargetLeft =
      todayEl.offsetLeft - TIME_COL_WIDTH_PX - (visibleWidth - todayEl.offsetWidth) / 2;
    const maxScrollLeft = container.scrollWidth - container.clientWidth;
    const targetLeft = Math.max(0, Math.min(rawTargetLeft, maxScrollLeft));

    if (typeof container.scrollTo === "function") {
      container.scrollTo({ left: targetLeft, behavior: "smooth" });
    } else {
      container.scrollLeft = targetLeft;
    }
    hasAutoScrolledRef.current = true;
  }, [currentTime.dayOfWeek, days.length]);
  const palette = getCanvasPalette(customization.canvasTheme);
  const cornerClass = customization.cornerStyle === "sharp" ? "rounded-none" : "rounded-md";
  const lineStyle = getGridLineBorderStyle(customization.gridLineStyle);
  const lineOpacity = customization.gridLineStyle === "subtle" ? 0.45 : 0.85;
  const fontClass =
    customization.fontPreset === "geometric"
      ? "tracking-wide"
      : customization.fontPreset === "display_outline"
        ? "tracking-wider"
        : "";
  const visibility = customization.fieldVisibility;

  return (
    <div
      ref={gridRef}
      data-testid="weekly-schedule-grid"
      data-canvas-theme={customization.canvasTheme}
      data-block-style={customization.blockStyle}
      data-corner-style={customization.cornerStyle}
      data-decoration-preset={customization.decorationPreset}
      style={palette.wrapperStyle}
      className={`relative overflow-hidden rounded-2xl border ${palette.wrapperClass} ${fontClass}`}
    >
      <VectorDecorations preset={customization.decorationPreset} isDark={palette.isDark} />

      <div ref={scrollContainerRef} className="relative z-10 overflow-x-auto">
        <div style={{ minWidth: `${minWidthPx}px` }}>
          {/* Header Row */}
          <div
            className={`grid ${palette.headerBgClass}`}
            style={{
              gridTemplateColumns: `${TIME_COL_WIDTH_PX}px repeat(${days.length}, minmax(0, 1fr))`,
              borderBottom: `1px ${lineStyle} ${palette.gridBorderColor}`,
            }}
          >
            <div
              className={`sticky left-0 z-20 flex items-center justify-center px-1 py-1.5 text-[10px] font-bold tracking-wider uppercase ${palette.stickyBgClass} ${palette.headerTextClass}`}
              style={{ borderRight: `1px ${lineStyle} ${palette.gridBorderColor}` }}
            >
              HORA
            </div>
            {days.map((day, idx) => {
              const isToday = day === currentTime.dayOfWeek;
              const isLast = idx === days.length - 1;
              return (
                <div
                  key={day}
                  ref={isToday ? todayHeaderRef : undefined}
                  style={
                    isLast
                      ? undefined
                      : { borderRight: `1px ${lineStyle} ${palette.gridBorderColor}` }
                  }
                  className={`flex items-center justify-center px-1.5 py-1.5 text-[10px] font-bold tracking-wider uppercase ${
                    isToday ? palette.todayHeaderClass : palette.headerTextClass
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
            style={{
              gridTemplateColumns: `${TIME_COL_WIDTH_PX}px repeat(${days.length}, minmax(0, 1fr))`,
            }}
          >
            {/* Sticky HORA column */}
            <div
              className={`sticky left-0 z-20 ${palette.stickyBgClass}`}
              style={{ borderRight: `1px ${lineStyle} ${palette.gridBorderColor}` }}
            >
              {hours.map((hour, idx) => (
                <div
                  key={hour}
                  style={{
                    height: `${ROW_HEIGHT_PX}px`,
                    borderBottom:
                      idx === hours.length - 1
                        ? undefined
                        : `1px ${lineStyle} ${palette.gridBorderColor}`,
                  }}
                  className={`flex items-center justify-center px-1 text-center text-[9px] leading-tight font-medium whitespace-pre-line ${palette.timeTextClass}`}
                >
                  {formatHourRangeLabel(hour)}
                </div>
              ))}
            </div>

            {/* Day columns */}
            {days.map((day, dayIdx) => {
              const isToday = day === currentTime.dayOfWeek;
              const dayEntries = entriesByDay.get(day) ?? [];
              const isLastDay = dayIdx === days.length - 1;

              return (
                <div
                  key={day}
                  style={{
                    height: `${totalGridHeight}px`,
                    borderRight: isLastDay
                      ? undefined
                      : `1px ${lineStyle} ${palette.gridBorderColor}`,
                  }}
                  className={`relative ${isToday ? palette.todayTintClass : ""}`}
                >
                  {/* Hour guide lines / selectable slots */}
                  {hours.map((hour, hIdx) => {
                    const isSelectedStart =
                      selectionMode &&
                      selectionStart?.dayOfWeek === day &&
                      selectionStart?.hour === hour;
                    const borderBottom =
                      hIdx === hours.length - 1
                        ? undefined
                        : `1px ${lineStyle} ${palette.gridBorderColor}`;

                    if (selectionMode) {
                      const hourLabel = `${String(hour).padStart(2, "0")}:00`;
                      return (
                        <button
                          key={hour}
                          type="button"
                          data-testid={`schedule-slot-${day}-${hour}`}
                          aria-label={`${SCHEDULE_DAY_LABELS[day]} ${hourLabel}`}
                          aria-pressed={isSelectedStart}
                          onClick={() => onSelectSlot?.(day, hour)}
                          style={{
                            height: `${ROW_HEIGHT_PX}px`,
                            borderBottom,
                          }}
                          className={`relative z-10 flex w-full cursor-pointer items-center justify-center text-[10px] font-semibold transition ${
                            isSelectedStart
                              ? "bg-[var(--brand-primary)]/25 text-[var(--brand-primary)] ring-2 ring-inset ring-[var(--brand-primary)]"
                              : "bg-transparent hover:bg-[var(--brand-secondary-soft)]/55"
                          }`}
                        >
                          {isSelectedStart ? (
                            <span className="rounded-md bg-[var(--brand-primary)] px-1.5 py-0.5 text-[9px] font-bold text-[var(--brand-primary-fg)]">
                              Inicio {hourLabel}
                            </span>
                          ) : null}
                        </button>
                      );
                    }

                    return (
                      <div
                        key={hour}
                        style={{
                          height: `${ROW_HEIGHT_PX}px`,
                          opacity: lineOpacity,
                          borderBottom,
                        }}
                      />
                    );
                  })}

                  {/* Blocks */}
                  {dayEntries.map((entry) => {
                    const visualEnd = resolveVisualEndMinutes(
                      entry.block.startMinutes,
                      entry.block.endMinutes,
                    );
                    const topPx =
                      ((entry.block.startMinutes - gridStartMinutes) / 60) * ROW_HEIGHT_PX;
                    const heightPx = Math.max(
                      ((visualEnd - entry.block.startMinutes) / 60) * ROW_HEIGHT_PX - 2,
                      36,
                    );
                    const isCurrentClass =
                      entry.block.dayOfWeek === currentTime.dayOfWeek &&
                      currentTime.minutesFromMidnight >= entry.block.startMinutes &&
                      currentTime.minutesFromMidnight < entry.block.endMinutes;
                    const isCompactBlock = heightPx < 56;
                    const showRoom = visibility.showRoom;

                    if (entry.kind === "custom") {
                      const block = entry.block;
                      const customColor = block.color ?? DEFAULT_FREE_BLOCK_COLOR;
                      const presentation = getBlockPresentation(
                        customColor,
                        customization.blockStyle,
                        customization.canvasTheme,
                        isCurrentClass,
                      );
                      const roomLabel = block.room ?? null;

                      return (
                        <button
                          key={`custom:${block.id}`}
                          type="button"
                          onClick={() => onSelectCustomBlock?.(block)}
                          data-testid={`custom-schedule-block-${block.id}`}
                          data-current-class={isCurrentClass ? "true" : "false"}
                          data-block-kind="custom"
                          style={{
                            top: `${topPx + 1}px`,
                            height: `${heightPx}px`,
                            ...presentation.style,
                          }}
                          className={`group absolute inset-x-0.5 z-10 flex cursor-pointer flex-col justify-start overflow-hidden ${cornerClass} border px-1.5 py-1 text-left transition hover:brightness-105 ${
                            selectionMode ? "pointer-events-none opacity-45" : ""
                          }`}
                        >
                          <div className="flex items-start justify-between gap-1">
                            <p
                              style={presentation.titleStyle}
                              className={`${isCompactBlock ? "line-clamp-1" : "line-clamp-2"} text-[11px] leading-tight font-semibold ${presentation.titleClass}`}
                            >
                              {block.title}
                            </p>
                            {isCurrentClass ? (
                              <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-[var(--brand-primary)] px-1 py-0.5 text-[8px] leading-none font-bold text-[var(--brand-primary-fg)] uppercase">
                                <span className="h-1 w-1 animate-pulse rounded-full bg-current" />
                                En curso
                              </span>
                            ) : null}
                          </div>

                          {showRoom && roomLabel ? (
                            <p
                              className={`truncate text-[10px] leading-tight font-medium ${presentation.metaTextClass}`}
                            >
                              ( {roomLabel} )
                            </p>
                          ) : null}

                          {!isCompactBlock && block.secondaryText ? (
                            <p
                              className={`truncate text-[9px] leading-tight ${presentation.subTextClass}`}
                            >
                              {block.secondaryText}
                            </p>
                          ) : null}
                        </button>
                      );
                    }

                    const block = entry.block;
                    const courseColor = getCourseColor?.(block.courseId) ?? "#3463A7";
                    const presentation = getBlockPresentation(
                      courseColor,
                      customization.blockStyle,
                      customization.canvasTheme,
                      isCurrentClass,
                    );
                    const roomLabel = block.room ?? "Por asignar";
                    const professorLabel = block.professor ?? "Por asignar";

                    return (
                      <Link
                        key={`${block.courseId}:${block.id}`}
                        to={`/courses/${block.courseId}`}
                        data-testid={`schedule-block-${block.id}`}
                        data-current-class={isCurrentClass ? "true" : "false"}
                        data-course-color={courseColor}
                        style={{
                          top: `${topPx + 1}px`,
                          height: `${heightPx}px`,
                          ...presentation.style,
                        }}
                        className={`group absolute inset-x-0.5 z-10 flex flex-col justify-start overflow-hidden ${cornerClass} border px-1.5 py-1 text-left transition hover:brightness-105 ${
                          selectionMode ? "pointer-events-none opacity-45" : ""
                        }`}
                      >
                        <div className="flex items-start justify-between gap-1">
                          <p
                            style={presentation.titleStyle}
                            className={`${isCompactBlock ? "line-clamp-1" : "line-clamp-2"} text-[11px] leading-tight font-semibold ${presentation.titleClass}`}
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

                        {showRoom ? (
                          <p
                            className={`truncate text-[10px] leading-tight ${
                              block.room
                                ? `font-medium ${presentation.metaTextClass}`
                                : `italic ${presentation.subTextClass}`
                            }`}
                          >
                            ( {roomLabel} )
                          </p>
                        ) : null}

                        {!isCompactBlock ? (
                          <>
                            {visibility.showProfessor ? (
                              <p
                                className={`truncate text-[9px] leading-tight ${
                                  block.professor
                                    ? presentation.subTextClass
                                    : `italic ${presentation.subTextClass}`
                                }`}
                              >
                                {professorLabel}
                              </p>
                            ) : null}

                            {visibility.showNrc ? (
                              <p
                                className={`text-[9px] leading-tight font-medium tabular-nums ${presentation.subTextClass}`}
                              >
                                {block.nrc}
                              </p>
                            ) : null}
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
    </div>
  );
}
