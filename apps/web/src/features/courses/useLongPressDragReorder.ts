import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";

const LONG_PRESS_DELAY_MS = 120;
const MOVE_TOLERANCE_PX = 8;

interface DragSession {
  courseId: number;
  pointerId: number;
  startX: number;
  startY: number;
  timerId: number | null;
  isDragging: boolean;
}

export interface DragOriginRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface UseLongPressDragReorderOptions {
  enabled: boolean;
  onReorderById: (sourceId: number, targetId: number) => void;
}

export function useLongPressDragReorder({
  enabled,
  onReorderById,
}: UseLongPressDragReorderOptions) {
  const [activeDragId, setActiveDragId] = useState<number | null>(null);
  const [dragOverId, setDragOverId] = useState<number | null>(null);
  const [dragOffset, setDragOffset] = useState<{ x: number; y: number } | null>(null);
  const [dragOriginRect, setDragOriginRect] = useState<DragOriginRect | null>(null);

  const itemRefs = useRef<Map<number, HTMLLIElement>>(new Map());
  const sessionRef = useRef<DragSession | null>(null);
  const dragOverIdRef = useRef<number | null>(null);
  const suppressClickRef = useRef(false);
  const onReorderByIdRef = useRef(onReorderById);
  useEffect(() => {
    onReorderByIdRef.current = onReorderById;
  }, [onReorderById]);

  const clearSession = useCallback(() => {
    const session = sessionRef.current;
    if (session?.timerId !== null && session?.timerId !== undefined) {
      window.clearTimeout(session.timerId);
    }
    sessionRef.current = null;
    dragOverIdRef.current = null;
    setActiveDragId(null);
    setDragOverId(null);
    setDragOffset(null);
    setDragOriginRect(null);
  }, []);

  const findTargetCourseId = useCallback((clientX: number, clientY: number, sourceId: number) => {
    for (const [id, element] of itemRefs.current.entries()) {
      if (id === sourceId) {
        continue;
      }
      const rect = element.getBoundingClientRect();
      if (
        rect.width > 0 &&
        rect.height > 0 &&
        clientX >= rect.left &&
        clientX <= rect.right &&
        clientY >= rect.top &&
        clientY <= rect.bottom
      ) {
        return id;
      }
    }
    return null;
  }, []);

  const registerItem = useCallback((courseId: number, element: HTMLLIElement | null) => {
    if (element) {
      itemRefs.current.set(courseId, element);
    } else {
      itemRefs.current.delete(courseId);
    }
  }, []);

  const [prevEnabled, setPrevEnabled] = useState(enabled);
  if (prevEnabled !== enabled) {
    setPrevEnabled(enabled);
    if (!enabled) {
      setActiveDragId(null);
      setDragOverId(null);
      setDragOffset(null);
      setDragOriginRect(null);
    }
  }

  useEffect(() => {
    if (!enabled) {
      const session = sessionRef.current;
      if (session?.timerId !== null && session?.timerId !== undefined) {
        window.clearTimeout(session.timerId);
      }
      sessionRef.current = null;
      dragOverIdRef.current = null;
      return;
    }

    const handlePointerMove = (event: PointerEvent) => {
      const session = sessionRef.current;
      if (!session || event.pointerId !== session.pointerId) {
        return;
      }

      const dx = event.clientX - session.startX;
      const dy = event.clientY - session.startY;

      if (!session.isDragging) {
        if (Math.hypot(dx, dy) > MOVE_TOLERANCE_PX) {
          clearSession();
        }
        return;
      }

      event.preventDefault();
      setDragOffset({ x: dx, y: dy });

      const targetId = findTargetCourseId(event.clientX, event.clientY, session.courseId);
      if (targetId !== dragOverIdRef.current) {
        dragOverIdRef.current = targetId;
        setDragOverId(targetId);
      }
    };

    const handlePointerUp = (event: PointerEvent) => {
      const session = sessionRef.current;
      if (!session || event.pointerId !== session.pointerId) {
        return;
      }

      if (session.isDragging) {
        const targetId =
          findTargetCourseId(event.clientX, event.clientY, session.courseId) ??
          dragOverIdRef.current;
        const sourceId = session.courseId;
        clearSession();
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 0);
        if (targetId !== null && targetId !== sourceId) {
          onReorderByIdRef.current(sourceId, targetId);
        }
        return;
      }

      clearSession();
    };

    const handlePointerCancel = (event: PointerEvent) => {
      const session = sessionRef.current;
      if (!session || event.pointerId !== session.pointerId) {
        return;
      }
      clearSession();
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 0);
    };

    const handleTouchMove = (event: TouchEvent) => {
      // Prevent mobile browsers from hijacking an active drag for native scroll (which fires pointercancel).
      if (sessionRef.current?.isDragging && event.cancelable) {
        event.preventDefault();
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && sessionRef.current?.isDragging) {
        clearSession();
        suppressClickRef.current = false;
      }
    };

    window.addEventListener("pointermove", handlePointerMove, { passive: false });
    window.addEventListener("touchmove", handleTouchMove, { passive: false });
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerCancel);
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("touchmove", handleTouchMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerCancel);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [clearSession, enabled, findTargetCourseId]);

  useEffect(() => clearSession, [clearSession]);

  const handlePointerDown = useCallback(
    (courseId: number, event: ReactPointerEvent<HTMLLIElement>) => {
      if (!enabled) {
        return;
      }
      if (event.pointerType === "mouse" && event.button !== 0) {
        return;
      }

      clearSession();
      suppressClickRef.current = false;

      const pointerId = event.pointerId;
      const startX = event.clientX;
      const startY = event.clientY;

      const timerId = window.setTimeout(() => {
        const session = sessionRef.current;
        if (!session || session.courseId !== courseId || session.pointerId !== pointerId) {
          return;
        }
        session.isDragging = true;
        session.timerId = null;
        suppressClickRef.current = true;
        setActiveDragId(courseId);
        setDragOffset({ x: 0, y: 0 });
        const rect = itemRefs.current.get(courseId)?.getBoundingClientRect();
        setDragOriginRect(
          rect && rect.width > 0 && rect.height > 0
            ? {
                left: rect.left,
                top: rect.top,
                width: rect.width,
                height: rect.height,
              }
            : null,
        );

        if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
          navigator.vibrate(15);
        }

        try {
          itemRefs.current.get(courseId)?.setPointerCapture?.(pointerId);
        } catch {
          // Synthetic pointer events in tests may not have an active pointer capture target.
        }
      }, LONG_PRESS_DELAY_MS);

      sessionRef.current = {
        courseId,
        pointerId,
        startX,
        startY,
        timerId,
        isDragging: false,
      };
    },
    [clearSession, enabled],
  );

  const handleClickCapture = useCallback((event: ReactMouseEvent<HTMLLIElement>) => {
    if (!suppressClickRef.current) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    suppressClickRef.current = false;
  }, []);

  const handleContextMenu = useCallback((event: ReactMouseEvent<HTMLLIElement>) => {
    if (sessionRef.current?.isDragging || suppressClickRef.current) {
      event.preventDefault();
    }
  }, []);

  return {
    activeDragId,
    dragOverId,
    dragOffset,
    dragOriginRect,
    registerItem,
    handlePointerDown,
    handleClickCapture,
    handleContextMenu,
  };
}
