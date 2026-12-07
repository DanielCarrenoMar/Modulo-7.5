import type { CalendarDeadlineEvent } from "@modulo7/shared";
import { Trash } from "@phosphor-icons/react";
import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from "react";
import { Link } from "react-router";
import { Card } from "../../../ui/Card.tsx";

interface SwipeableCalendarEventCardProps {
  event: CalendarDeadlineEvent;
  formattedDueDate: string;
  daysRemainingLabel: string | null;
  onDelete: (event: CalendarDeadlineEvent) => void;
}

const REVEAL_OFFSET_PX = 76;
const REVEAL_THRESHOLD_PX = 36;
const FULL_DELETE_THRESHOLD_PX = 128;
const MAX_SWIPE_PX = 160;
const DRAG_ACTIVATION_PX = 8;
const SLIDE_OUT_DURATION_MS = 240;

export function SwipeableCalendarEventCard({
  event,
  formattedDueDate,
  daysRemainingLabel,
  onDelete,
}: SwipeableCalendarEventCardProps) {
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
        className="absolute inset-0 flex items-center justify-end rounded-2xl bg-red-600 pr-4"
      >
        <button
          type="button"
          aria-label={`Eliminar ${event.title}`}
          tabIndex={offsetX === 0 || isRemoving ? -1 : 0}
          disabled={isRemoving}
          onClick={triggerAnimatedDelete}
          className="inline-flex h-11 w-11 items-center justify-center rounded-xl text-white transition hover:bg-red-700"
        >
          <Trash weight="bold" aria-hidden="true" className="h-5 w-5" />
        </button>
      </div>

      <div
        className={`relative z-10 md:h-full ${isDragging ? "" : "transition-transform duration-200 ease-out"} ${isRemoving ? "pointer-events-none" : ""}`}
        style={{
          transform: isRemoving ? "translate3d(-100%, 0, 0)" : `translate3d(${offsetX}px, 0, 0)`,
        }}
      >
        <Link
          to={`/calendar/events/${encodeURIComponent(event.uid)}`}
          onClick={handleLinkClick}
          className="block rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand-primary)] md:h-full"
        >
          <Card className="flex flex-col gap-2.5 transition hover:border-[var(--brand-primary)]/60 md:h-full">
            <div className="flex-1">
              <div className="flex items-start justify-between gap-2 md:pr-8">
                <p className="text-sm font-semibold text-[var(--text-primary)]">{event.title}</p>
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
          </Card>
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
          className="absolute top-3 right-3 z-20 hidden h-8 w-8 items-center justify-center rounded-lg border border-[var(--surface-border)] bg-[var(--surface-elevated)] text-[var(--text-secondary)] opacity-70 transition hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-600 focus-visible:opacity-100 group-hover:opacity-100 md:inline-flex"
        >
          <Trash weight="bold" aria-hidden="true" className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
