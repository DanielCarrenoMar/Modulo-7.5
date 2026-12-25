import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";

const DISMISS_DISTANCE_PX = 80;
const DISMISS_FLICK_DISTANCE_PX = 30;
const DISMISS_FLICK_VELOCITY = 0.45;
const DRAG_SLOP_PX = 6;

export interface BottomSheetDialogProps {
  isOpen: boolean;
  ariaLabel: string;
  closeAriaLabel?: string;
  onClose: () => void;
  className?: string;
  children: ReactNode;
}

/** Shared bottom-sheet modal dialog (slides from bottom on mobile, centered on sm+). */
export function BottomSheetDialog({
  isOpen,
  ariaLabel,
  closeAriaLabel = "Cerrar",
  onClose,
  className = "",
  children,
}: BottomSheetDialogProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const dragStartYRef = useRef<number | null>(null);
  const dragStartTimeRef = useRef(0);
  const dragOffsetRef = useRef(0);
  const activePointerIdRef = useRef<number | null>(null);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      dragStartYRef.current = null;
      dragOffsetRef.current = 0;
      activePointerIdRef.current = null;
      return;
    }

    const previousBodyOverflow = document.body.style.overflow;
    const previousHtmlOverscroll = document.documentElement.style.overscrollBehavior;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overscrollBehavior = "none";

    return () => {
      document.body.style.overflow = previousBodyOverflow;
      document.documentElement.style.overscrollBehavior = previousHtmlOverscroll;
    };
  }, [isOpen]);

  const [prevIsOpen, setPrevIsOpen] = useState(isOpen);
  if (prevIsOpen !== isOpen) {
    setPrevIsOpen(isOpen);
    if (!isOpen) {
      setDragOffsetY(0);
      setIsDragging(false);
    }
  }

  if (!isOpen) {
    return null;
  }

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType === "mouse" && event.button !== 0) {
      return;
    }
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest("[data-sheet-drag-ignore], input, textarea, select, button, a")) {
      return;
    }
    if (panelRef.current && panelRef.current.scrollTop > 0) {
      return;
    }
    dragStartYRef.current = event.clientY;
    dragStartTimeRef.current = Date.now();
    dragOffsetRef.current = 0;
    activePointerIdRef.current = event.pointerId;
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    if (dragStartYRef.current === null || activePointerIdRef.current !== event.pointerId) {
      return;
    }
    const deltaY = event.clientY - dragStartYRef.current;
    if (deltaY <= 0) {
      if (dragOffsetRef.current !== 0) {
        dragOffsetRef.current = 0;
        setDragOffsetY(0);
      }
      return;
    }
    if (!isDragging && deltaY < DRAG_SLOP_PX) {
      return;
    }
    if (!isDragging) {
      setIsDragging(true);
      try {
        event.currentTarget.setPointerCapture?.(event.pointerId);
      } catch {
        // Ignore if pointer capture is unsupported
      }
    }
    dragOffsetRef.current = deltaY;
    setDragOffsetY(deltaY);
  }

  function finishDrag(event: PointerEvent<HTMLDivElement>, allowDismiss: boolean) {
    if (dragStartYRef.current === null || activePointerIdRef.current !== event.pointerId) {
      return;
    }
    const offset = dragOffsetRef.current;
    const elapsedMs = Math.max(1, Date.now() - dragStartTimeRef.current);
    const velocity = offset / elapsedMs;
    const shouldClose =
      allowDismiss &&
      (offset >= DISMISS_DISTANCE_PX ||
        (offset >= DISMISS_FLICK_DISTANCE_PX && velocity >= DISMISS_FLICK_VELOCITY));

    try {
      if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
        event.currentTarget.releasePointerCapture?.(event.pointerId);
      }
    } catch {
      // Ignore if pointer capture is unsupported
    }

    dragStartYRef.current = null;
    dragOffsetRef.current = 0;
    activePointerIdRef.current = null;
    setIsDragging(false);
    setDragOffsetY(0);

    if (shouldClose) {
      onClose();
    }
  }

  return (
    <dialog
      open
      aria-modal="true"
      aria-label={ariaLabel}
      data-pull-to-refresh-ignore="true"
      className="fixed inset-0 z-50 m-0 flex h-full max-h-none w-full max-w-none items-end justify-center overscroll-none border-0 bg-transparent p-0 sm:items-center sm:p-4"
    >
      <button
        type="button"
        aria-label={closeAriaLabel}
        onClick={onClose}
        className="fixed inset-0 touch-none bg-black/45"
      />
      <div
        ref={panelRef}
        data-testid="bottom-sheet-panel"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(event) => {
          finishDrag(event, true);
        }}
        onPointerCancel={(event) => {
          finishDrag(event, false);
        }}
        style={{
          transform: dragOffsetY > 0 ? `translateY(${dragOffsetY}px)` : undefined,
          transition: isDragging ? "none" : "transform 180ms ease-out",
        }}
        className={`relative z-10 w-full max-w-md overscroll-contain rounded-t-3xl bg-[var(--surface-card)] text-[var(--text-primary)] shadow-2xl sm:rounded-3xl ${className}`.trim()}
      >
        <div
          aria-hidden="true"
          className="flex cursor-grab justify-center pt-2.5 pb-1 active:cursor-grabbing"
        >
          <span className="h-1 w-10 rounded-full bg-[var(--surface-border)]" />
        </div>
        {children}
      </div>
    </dialog>
  );
}
