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

function isAtScrollTop(target: Element | null, boundary: HTMLElement): boolean {
  let node: Element | null = target;
  while (node && node !== boundary) {
    if (node instanceof HTMLElement && node.scrollTop > 0) {
      const overflowY = window.getComputedStyle(node).overflowY;
      if (overflowY === "auto" || overflowY === "scroll" || overflowY === "overlay") {
        return false;
      }
    }
    node = node.parentElement;
  }
  return boundary.scrollTop <= 0;
}

function isIgnoredDragTarget(target: Element | null): boolean {
  return Boolean(target?.closest("[data-sheet-drag-ignore], input, textarea, select, button, a"));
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
  const onCloseRef = useRef(onClose);
  const dragStartYRef = useRef<number | null>(null);
  const dragStartXRef = useRef(0);
  const dragStartTimeRef = useRef(0);
  const dragOffsetRef = useRef(0);
  const dragFromHandleRef = useRef(false);
  const isDraggingRef = useRef(false);
  const isScrollGestureRef = useRef(false);
  const activePointerIdRef = useRef<number | null>(null);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) {
      dragStartYRef.current = null;
      dragOffsetRef.current = 0;
      dragFromHandleRef.current = false;
      isDraggingRef.current = false;
      isScrollGestureRef.current = false;
      activePointerIdRef.current = null;
      return;
    }

    const previousBodyOverflow = document.body.style.overflow;
    const previousHtmlOverscroll = document.documentElement.style.overscrollBehavior;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overscrollBehavior = "none";

    const panel = panelRef.current;
    if (!panel) {
      return () => {
        document.body.style.overflow = previousBodyOverflow;
        document.documentElement.style.overscrollBehavior = previousHtmlOverscroll;
      };
    }
    const panelEl: HTMLDivElement = panel;

    function resetDragState() {
      dragStartYRef.current = null;
      dragOffsetRef.current = 0;
      dragFromHandleRef.current = false;
      isDraggingRef.current = false;
      isScrollGestureRef.current = false;
      setIsDragging(false);
      setDragOffsetY(0);
    }

    function handleTouchStart(event: TouchEvent) {
      const touch = event.touches[0];
      if (event.touches.length !== 1 || !touch) {
        resetDragState();
        return;
      }
      const target = event.target instanceof Element ? event.target : null;
      const fromHandle = Boolean(target?.closest("[data-sheet-drag-handle]"));
      if (!fromHandle && isIgnoredDragTarget(target)) {
        return;
      }
      if (!fromHandle && !isAtScrollTop(target, panelEl)) {
        return;
      }
      dragStartYRef.current = touch.clientY;
      dragStartXRef.current = touch.clientX;
      dragStartTimeRef.current = Date.now();
      dragOffsetRef.current = 0;
      dragFromHandleRef.current = fromHandle;
      isDraggingRef.current = false;
      isScrollGestureRef.current = false;
    }

    function handleTouchMove(event: TouchEvent) {
      const touch = event.touches[0];
      if (
        dragStartYRef.current === null ||
        isScrollGestureRef.current ||
        event.touches.length !== 1 ||
        !touch
      ) {
        return;
      }
      const deltaY = touch.clientY - dragStartYRef.current;
      const deltaX = touch.clientX - dragStartXRef.current;

      if (!isDraggingRef.current) {
        const target = event.target instanceof Element ? event.target : null;
        if (!dragFromHandleRef.current && !isAtScrollTop(target, panelEl)) {
          isScrollGestureRef.current = true;
          return;
        }
        if (deltaY < 0) {
          isScrollGestureRef.current = true;
          return;
        }
        if (Math.abs(deltaX) > Math.abs(deltaY) && Math.abs(deltaX) >= DRAG_SLOP_PX) {
          isScrollGestureRef.current = true;
          return;
        }
        if (deltaY < DRAG_SLOP_PX) {
          return;
        }
        isDraggingRef.current = true;
        setIsDragging(true);
      }

      if (event.cancelable) {
        event.preventDefault();
      }
      const nextOffset = Math.max(0, deltaY);
      dragOffsetRef.current = nextOffset;
      setDragOffsetY(nextOffset);
    }

    function handleTouchEnd(allowDismiss: boolean) {
      if (dragStartYRef.current === null) {
        return;
      }
      const offset = dragOffsetRef.current;
      const elapsedMs = Math.max(1, Date.now() - dragStartTimeRef.current);
      const velocity = offset / elapsedMs;
      const shouldClose =
        allowDismiss &&
        (offset >= DISMISS_DISTANCE_PX ||
          (offset >= DISMISS_FLICK_DISTANCE_PX && velocity >= DISMISS_FLICK_VELOCITY));

      resetDragState();

      if (shouldClose) {
        onCloseRef.current();
      }
    }

    const onTouchEnd = () => handleTouchEnd(true);
    const onTouchCancel = () => handleTouchEnd(false);

    panel.addEventListener("touchstart", handleTouchStart, { passive: true });
    panel.addEventListener("touchmove", handleTouchMove, { passive: false });
    panel.addEventListener("touchend", onTouchEnd, { passive: true });
    panel.addEventListener("touchcancel", onTouchCancel, { passive: true });

    return () => {
      panel.removeEventListener("touchstart", handleTouchStart);
      panel.removeEventListener("touchmove", handleTouchMove);
      panel.removeEventListener("touchend", onTouchEnd);
      panel.removeEventListener("touchcancel", onTouchCancel);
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
    if (event.pointerType === "touch") {
      return;
    }
    if (event.pointerType === "mouse" && event.button !== 0) {
      return;
    }
    const target = event.target instanceof Element ? event.target : null;
    const fromHandle = Boolean(target?.closest("[data-sheet-drag-handle]"));
    if (!fromHandle && isIgnoredDragTarget(target)) {
      return;
    }
    if (!fromHandle && panelRef.current && !isAtScrollTop(target, panelRef.current)) {
      return;
    }
    dragStartYRef.current = event.clientY;
    dragStartTimeRef.current = Date.now();
    dragOffsetRef.current = 0;
    dragFromHandleRef.current = fromHandle;
    isDraggingRef.current = false;
    activePointerIdRef.current = event.pointerId;
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    if (
      event.pointerType === "touch" ||
      dragStartYRef.current === null ||
      activePointerIdRef.current !== event.pointerId
    ) {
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
    if (!isDraggingRef.current && deltaY < DRAG_SLOP_PX) {
      return;
    }
    if (!isDraggingRef.current) {
      isDraggingRef.current = true;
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
    if (
      event.pointerType === "touch" ||
      dragStartYRef.current === null ||
      activePointerIdRef.current !== event.pointerId
    ) {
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
    dragFromHandleRef.current = false;
    isDraggingRef.current = false;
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
          data-sheet-drag-handle="true"
          className="flex cursor-grab touch-none justify-center pt-2.5 pb-2 select-none active:cursor-grabbing"
        >
          <span className="h-1 w-10 rounded-full bg-[var(--surface-border)]" />
        </div>
        {children}
      </div>
    </dialog>
  );
}
