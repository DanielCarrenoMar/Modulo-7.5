import {
  formatCalendarAttachmentsLabel,
  type CalendarDeadlineEvent,
  type ResolvedScheduleMetadata,
} from "@modulo7/shared";
import {
  CalendarBlank,
  CaretRight,
  ChalkboardTeacher,
  Clock,
  Hash,
  MapPin,
  Paperclip,
  Percent,
  Timer,
  Trash,
} from "@phosphor-icons/react";
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type PointerEvent,
} from "react";
import { Link, useLocation } from "react-router";

interface SwipeableCalendarEventCardProps {
  event: CalendarDeadlineEvent;
  formattedDueDate: string;
  daysRemaining: number | null;
  daysRemainingLabel: string | null;
  scheduleInfo?: ResolvedScheduleMetadata | null;
  onDelete: (event: CalendarDeadlineEvent) => void;
}

const REVEAL_OFFSET_PX = 76;
const REVEAL_THRESHOLD_PX = 36;
const FULL_DELETE_THRESHOLD_PX = 128;
const MAX_SWIPE_PX = 160;
const DRAG_ACTIVATION_PX = 8;
const SLIDE_OUT_DURATION_MS = 240;

function getCountdownPillToneClass(daysRemaining: number | null): string {
  if (daysRemaining === null || daysRemaining < 0) {
    return "bg-transparent text-[var(--text-secondary)]";
  }
  if (daysRemaining <= 1) {
    return "bg-[var(--brand-primary)]/15 text-[var(--brand-primary)] dark:bg-[var(--brand-primary)]/20 dark:text-[var(--brand-primary)]";
  }
  return "bg-[var(--brand-secondary-soft)] text-[var(--brand-secondary)]";
}

export function SwipeableCalendarEventCard({
  event,
  formattedDueDate,
  daysRemaining,
  daysRemainingLabel,
  scheduleInfo,
  onDelete,
}: SwipeableCalendarEventCardProps) {
  const { pathname, search } = useLocation();
  const [offsetX, setOffsetX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [isRemoving, setIsRemoving] = useState(false);

  const startXRef = useRef(0);
  const startYRef = useRef(0);
  const baseOffsetRef = useRef(0);
  const currentOffsetRef = useRef(0);
  const horizontalLockedRef = useRef<boolean | null>(null);
  const didSwipeRef = useRef(false);
  const pointerActiveRef = useRef(false);
  const deleteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (deleteTimerRef.current !== null) {
        clearTimeout(deleteTimerRef.current);
      }
    };
  }, []);

  function updateOffset(nextOffset: number) {
    currentOffsetRef.current = nextOffset;
    setOffsetX(nextOffset);
  }

  function triggerAnimatedDelete() {
    if (isRemoving) {
      return;
    }
    setIsRemoving(true);
    deleteTimerRef.current = setTimeout(() => {
      deleteTimerRef.current = null;
      onDelete(event);
    }, SLIDE_OUT_DURATION_MS);
  }

  function handlePointerDown(pointerEvent: PointerEvent<HTMLDivElement>) {
    if (isRemoving || (pointerEvent.button !== 0 && pointerEvent.pointerType === "mouse")) {
      return;
    }
    pointerActiveRef.current = true;
    startXRef.current = pointerEvent.clientX;
    startYRef.current = pointerEvent.clientY;
    baseOffsetRef.current = currentOffsetRef.current;
    horizontalLockedRef.current = null;
    didSwipeRef.current = false;
  }

  function handlePointerMove(pointerEvent: PointerEvent<HTMLDivElement>) {
    if (!pointerActiveRef.current) {
      return;
    }
    const deltaX = pointerEvent.clientX - startXRef.current;
    const deltaY = pointerEvent.clientY - startYRef.current;

    if (horizontalLockedRef.current === null) {
      if (Math.abs(deltaX) < DRAG_ACTIVATION_PX && Math.abs(deltaY) < DRAG_ACTIVATION_PX) {
        return;
      }
      if (Math.abs(deltaX) > Math.abs(deltaY)) {
        horizontalLockedRef.current = true;
        setIsDragging(true);
      } else {
        horizontalLockedRef.current = false;
        pointerActiveRef.current = false;
        return;
      }
    }

    if (!horizontalLockedRef.current) {
      return;
    }

    didSwipeRef.current = true;
    const nextOffset = Math.max(-MAX_SWIPE_PX, Math.min(0, baseOffsetRef.current + deltaX));
    updateOffset(nextOffset);
  }

  function finishSwipe() {
    if (!pointerActiveRef.current) {
      return;
    }
    pointerActiveRef.current = false;
    setIsDragging(false);
    horizontalLockedRef.current = null;

    const finalOffset = currentOffsetRef.current;
    if (finalOffset <= -FULL_DELETE_THRESHOLD_PX) {
      triggerAnimatedDelete();
      return;
    }

    if (finalOffset <= -REVEAL_THRESHOLD_PX) {
      updateOffset(-REVEAL_OFFSET_PX);
      return;
    }

    updateOffset(0);
  }

  function handleLinkClick(mouseEvent: MouseEvent<HTMLAnchorElement>) {
    if (didSwipeRef.current) {
      mouseEvent.preventDefault();
      didSwipeRef.current = false;
      return;
    }
    if (currentOffsetRef.current !== 0) {
      mouseEvent.preventDefault();
      updateOffset(0);
    }
  }

  const accentColor = event.color ?? "var(--brand-primary)";
  const attachmentLabel = formatCalendarAttachmentsLabel(event.attachments);
  const countdownToneClass = getCountdownPillToneClass(daysRemaining);

  return (
    <div
      data-testid={`swipeable-event-${event.uid}`}
      className="group relative overflow-hidden rounded-2xl md:h-full"
      style={{ touchAction: "pan-y" }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishSwipe}
      onPointerCancel={finishSwipe}
    >
      <div
        aria-hidden={offsetX === 0 && !isRemoving}
        className={`absolute inset-px flex items-center justify-end overflow-hidden rounded-2xl bg-red-600 ${
          offsetX === 0 && !isRemoving ? "pointer-events-none opacity-0" : "opacity-100"
        }`}
      >
        <div
          className={`flex h-full items-center justify-center ${
            isDragging ? "" : "transition-[width] duration-200 ease-out"
          }`}
          style={{ width: isRemoving ? "100%" : `${Math.abs(offsetX)}px` }}
        >
          <button
            type="button"
            aria-label={`Eliminar ${event.title}`}
            tabIndex={offsetX === 0 || isRemoving ? -1 : 0}
            disabled={isRemoving}
            onClick={triggerAnimatedDelete}
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white transition hover:bg-red-700"
          >
            <Trash weight="bold" aria-hidden="true" className="h-5 w-5" />
          </button>
        </div>
      </div>

      <div
        className={`relative z-10 md:h-full ${isDragging ? "" : "transition-transform duration-200 ease-out"} ${isRemoving ? "pointer-events-none" : ""}`}
        style={{
          transform: isRemoving ? "translate3d(-100%, 0, 0)" : `translate3d(${offsetX}px, 0, 0)`,
        }}
      >
        <Link
          to={`/calendar/events/${encodeURIComponent(event.uid)}`}
          state={{ backTo: `${pathname}${search}` }}
          onClick={handleLinkClick}
          className="block rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand-primary)] md:h-full"
        >
          <div className="flex items-stretch gap-3.5 rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-card)] p-4 shadow-xs transition hover:border-[var(--brand-primary)]/50 md:h-full">
            <span
              aria-hidden="true"
              className="w-1 shrink-0 rounded-full"
              style={{ backgroundColor: accentColor }}
            />
            <div className="flex min-w-0 flex-1 flex-col justify-between gap-3">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 md:pr-8">
                  <span
                    className="calendar-course-pill inline-flex min-w-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs leading-none font-semibold"
                    style={{ "--course-accent": accentColor } as CSSProperties}
                  >
                    <span
                      aria-hidden="true"
                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: accentColor }}
                    />
                    <span className="truncate">{event.courseName}</span>
                  </span>

                  {daysRemainingLabel ? (
                    <span
                      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs leading-none font-semibold ${countdownToneClass}`}
                    >
                      <Timer weight="bold" aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                      <span>{daysRemainingLabel}</span>
                    </span>
                  ) : null}
                </div>

                <p className="text-base leading-snug font-bold text-[var(--text-primary)]">
                  {event.title}
                </p>

                {scheduleInfo ? (
                  <div
                    data-testid={`calendar-schedule-meta-${event.uid}`}
                    className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-[var(--text-secondary)]"
                  >
                    <span className="inline-flex items-center gap-1 whitespace-nowrap">
                      <Clock weight="bold" aria-hidden="true" className="h-3 w-3 shrink-0" />
                      <span>
                        {scheduleInfo.startTime}–{scheduleInfo.endTime}
                      </span>
                    </span>
                    {scheduleInfo.room ? (
                      <span className="inline-flex items-center gap-1 whitespace-nowrap">
                        <MapPin weight="bold" aria-hidden="true" className="h-3 w-3 shrink-0" />
                        <span>{scheduleInfo.room}</span>
                      </span>
                    ) : null}
                    <span className="inline-flex items-center gap-0.5 whitespace-nowrap">
                      <Hash weight="bold" aria-hidden="true" className="h-3 w-3 shrink-0" />
                      <span>{scheduleInfo.nrc}</span>
                    </span>
                    {scheduleInfo.professor ? (
                      <span className="inline-flex min-w-0 items-center gap-1">
                        <ChalkboardTeacher
                          weight="bold"
                          aria-hidden="true"
                          className="h-3 w-3 shrink-0"
                        />
                        <span className="truncate">{scheduleInfo.professor}</span>
                      </span>
                    ) : null}
                  </div>
                ) : null}
              </div>

              <div className="flex min-w-0 items-center justify-between gap-2">
                <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden text-[11px] text-[var(--text-secondary)] sm:gap-2 sm:text-xs">
                  <span className="inline-flex shrink-0 items-center gap-1 font-medium whitespace-nowrap sm:gap-1.5">
                    <CalendarBlank
                      weight="regular"
                      aria-hidden="true"
                      className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4"
                    />
                    <span>{formattedDueDate}</span>
                  </span>

                  {attachmentLabel ? (
                    <>
                      <span aria-hidden="true" className="shrink-0 opacity-60">
                        •
                      </span>
                      <span className="inline-flex min-w-0 items-center gap-1 rounded-full bg-[color-mix(in_srgb,var(--text-primary)_11%,var(--surface-card))] px-2.5 py-1.5 leading-none font-medium text-[var(--text-primary)] sm:gap-1.5 sm:px-3">
                        <Paperclip
                          weight="bold"
                          aria-hidden="true"
                          className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]"
                        />
                        <span className="truncate">{attachmentLabel}</span>
                      </span>
                    </>
                  ) : null}

                  {typeof event.weightPercent === "number" ? (
                    <>
                      <span aria-hidden="true" className="shrink-0 opacity-60">
                        •
                      </span>
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[color-mix(in_srgb,var(--text-primary)_11%,var(--surface-card))] px-2.5 py-1.5 leading-none font-medium text-[var(--text-primary)] sm:px-3">
                        <Percent
                          weight="bold"
                          aria-hidden="true"
                          className="h-3 w-3 shrink-0 text-[var(--text-secondary)]"
                        />
                        <span>{event.weightPercent}%</span>
                      </span>
                    </>
                  ) : null}
                </div>

                <span
                  aria-hidden="true"
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[var(--surface-border)] text-[var(--text-secondary)] transition group-hover:border-[var(--brand-primary)]/50 group-hover:text-[var(--brand-primary)] sm:h-7 sm:w-7"
                >
                  <CaretRight weight="bold" className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
                </span>
              </div>
            </div>
          </div>
        </Link>

        <button
          type="button"
          aria-label={`Eliminar evento ${event.title}`}
          title="Eliminar evento"
          disabled={isRemoving}
          onClick={(mouseEvent) => {
            mouseEvent.stopPropagation();
            triggerAnimatedDelete();
          }}
          className="absolute top-3.5 right-3.5 z-20 hidden h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-[var(--text-secondary)] opacity-70 transition hover:text-red-600 focus-visible:opacity-100 group-hover:opacity-100 md:inline-flex"
        >
          <Trash weight="bold" aria-hidden="true" className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
