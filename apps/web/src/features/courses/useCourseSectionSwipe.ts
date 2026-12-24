import { useCallback, useEffect, useRef, useState } from "react";

const LOCK_SLOP_PX = 10;
const SWIPE_COMMIT_DISTANCE_PX = 56;
const SWIPE_FLICK_DISTANCE_PX = 32;
const SWIPE_FLICK_MIN_MS = 16;
const SWIPE_FLICK_MAX_MS = 320;
const SWIPE_FLICK_VELOCITY_PX_MS = 0.35;
const DRAG_DAMPING = 0.65;
const MAX_DRAG_OFFSET_PX = 120;
const EDGE_RESISTANCE = 0.2;
const EDGE_MAX_OFFSET_PX = 28;
const ENTER_ANIMATION_MS = 240;

export type SectionEnterDirection = "from-left" | "from-right" | null;

export interface UseCourseSectionSwipeOptions<TSection extends string> {
  sections: readonly TSection[];
  currentSection: TSection;
  onNavigateSection: (section: TSection) => void;
  disabled?: boolean;
}

function isIgnoredSwipeTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) {
    return false;
  }
  return (
    target.closest(
      "input, textarea, select, [contenteditable='true'], [role='tablist'], header, nav, [role='dialog'], [aria-modal='true'], [data-swipe-ignore]",
    ) !== null
  );
}

function canAncestorScrollHorizontally(target: EventTarget | null, deltaX: number): boolean {
  let node: HTMLElement | null = target instanceof HTMLElement ? target : null;
  while (node && node !== document.body && node !== document.documentElement) {
    if (node.scrollWidth > node.clientWidth + 1) {
      const overflowX = window.getComputedStyle(node).overflowX;
      if (overflowX === "auto" || overflowX === "scroll") {
        if (deltaX > 0 && node.scrollLeft > 0) {
          return true;
        }
        if (deltaX < 0 && node.scrollLeft + node.clientWidth < node.scrollWidth - 1) {
          return true;
        }
      }
    }
    node = node.parentElement;
  }
  return false;
}

export function useCourseSectionSwipe<TSection extends string>({
  sections,
  currentSection,
  onNavigateSection,
  disabled = false,
}: UseCourseSectionSwipeOptions<TSection>) {
  const [dragOffsetX, setDragOffsetX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [enterDirection, setEnterDirection] = useState<SectionEnterDirection>(null);

  const sectionsRef = useRef(sections);
  const currentSectionRef = useRef(currentSection);
  const onNavigateSectionRef = useRef(onNavigateSection);
  const disabledRef = useRef(disabled);

  useEffect(() => {
    sectionsRef.current = sections;
    currentSectionRef.current = currentSection;
    onNavigateSectionRef.current = onNavigateSection;
    disabledRef.current = disabled;
  }, [sections, currentSection, onNavigateSection, disabled]);

  const trackingRef = useRef(false);
  const startXRef = useRef(0);
  const startYRef = useRef(0);
  const startTimeRef = useRef(0);
  const startTargetRef = useRef<EventTarget | null>(null);
  const axisLockRef = useRef<"horizontal" | "vertical" | null>(null);
  const lastDeltaXRef = useRef(0);
  const enterTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const resetGesture = useCallback(() => {
    trackingRef.current = false;
    axisLockRef.current = null;
    startTargetRef.current = null;
    lastDeltaXRef.current = 0;
    setIsDragging(false);
    setDragOffsetX(0);
  }, []);

  const triggerEnterAnimation = useCallback((direction: Exclude<SectionEnterDirection, null>) => {
    if (enterTimerRef.current !== null) {
      clearTimeout(enterTimerRef.current);
    }
    setEnterDirection(direction);
    enterTimerRef.current = setTimeout(() => {
      enterTimerRef.current = null;
      setEnterDirection(null);
    }, ENTER_ANIMATION_MS);
  }, []);

  useEffect(() => {
    const handleTouchStart = (event: TouchEvent) => {
      if (
        disabledRef.current ||
        sectionsRef.current.length <= 1 ||
        event.touches.length !== 1 ||
        isIgnoredSwipeTarget(event.target)
      ) {
        trackingRef.current = false;
        return;
      }
      const touch = event.touches[0];
      if (!touch) {
        return;
      }
      trackingRef.current = true;
      startXRef.current = touch.clientX;
      startYRef.current = touch.clientY;
      startTimeRef.current = Date.now();
      startTargetRef.current = event.target;
      axisLockRef.current = null;
      lastDeltaXRef.current = 0;
    };

    const handleTouchMove = (event: TouchEvent) => {
      if (!trackingRef.current || disabledRef.current || event.touches.length !== 1) {
        return;
      }
      const touch = event.touches[0];
      if (!touch) {
        return;
      }

      const deltaX = touch.clientX - startXRef.current;
      const deltaY = touch.clientY - startYRef.current;

      if (axisLockRef.current === null) {
        if (Math.abs(deltaX) < LOCK_SLOP_PX && Math.abs(deltaY) < LOCK_SLOP_PX) {
          return;
        }
        if (Math.abs(deltaY) >= Math.abs(deltaX)) {
          axisLockRef.current = "vertical";
          trackingRef.current = false;
          return;
        }
        if (canAncestorScrollHorizontally(startTargetRef.current, deltaX)) {
          axisLockRef.current = "vertical";
          trackingRef.current = false;
          return;
        }
        axisLockRef.current = "horizontal";
        setIsDragging(true);
      }

      if (axisLockRef.current !== "horizontal") {
        return;
      }

      lastDeltaXRef.current = deltaX;

      const activeSections = sectionsRef.current;
      const currentIndex = activeSections.indexOf(currentSectionRef.current);
      const canGoPrev = currentIndex > 0;
      const canGoNext = currentIndex >= 0 && currentIndex < activeSections.length - 1;
      const isAtEdge = (deltaX > 0 && !canGoPrev) || (deltaX < 0 && !canGoNext);

      const nextOffset = isAtEdge
        ? Math.sign(deltaX) * Math.min(EDGE_MAX_OFFSET_PX, Math.abs(deltaX) * EDGE_RESISTANCE)
        : Math.sign(deltaX) * Math.min(MAX_DRAG_OFFSET_PX, Math.abs(deltaX) * DRAG_DAMPING);

      setDragOffsetX(nextOffset);
    };

    const handleTouchEnd = (event: TouchEvent) => {
      if (!trackingRef.current) {
        return;
      }

      const wasHorizontal = axisLockRef.current === "horizontal";
      const changedTouch = event.changedTouches[0];
      const rawDeltaX = changedTouch
        ? changedTouch.clientX - startXRef.current
        : lastDeltaXRef.current;
      const elapsedMs = Date.now() - startTimeRef.current;

      resetGesture();

      if (!wasHorizontal || disabledRef.current) {
        return;
      }

      const absDeltaX = Math.abs(rawDeltaX);
      const isQuickFlick =
        elapsedMs >= SWIPE_FLICK_MIN_MS &&
        elapsedMs <= SWIPE_FLICK_MAX_MS &&
        absDeltaX >= SWIPE_FLICK_DISTANCE_PX &&
        absDeltaX / elapsedMs >= SWIPE_FLICK_VELOCITY_PX_MS;

      if (absDeltaX < SWIPE_COMMIT_DISTANCE_PX && !isQuickFlick) {
        return;
      }

      const activeSections = sectionsRef.current;
      const currentIndex = activeSections.indexOf(currentSectionRef.current);
      if (currentIndex < 0) {
        return;
      }

      if (rawDeltaX < 0 && currentIndex < activeSections.length - 1) {
        const nextSection = activeSections[currentIndex + 1];
        if (nextSection) {
          triggerEnterAnimation("from-right");
          onNavigateSectionRef.current(nextSection);
        }
      } else if (rawDeltaX > 0 && currentIndex > 0) {
        const prevSection = activeSections[currentIndex - 1];
        if (prevSection) {
          triggerEnterAnimation("from-left");
          onNavigateSectionRef.current(prevSection);
        }
      }
    };

    const handleTouchCancel = () => {
      if (!trackingRef.current) {
        return;
      }
      resetGesture();
    };

    document.addEventListener("touchstart", handleTouchStart, { passive: true });
    document.addEventListener("touchmove", handleTouchMove, { passive: true });
    document.addEventListener("touchend", handleTouchEnd, { passive: true });
    document.addEventListener("touchcancel", handleTouchCancel, { passive: true });

    return () => {
      document.removeEventListener("touchstart", handleTouchStart);
      document.removeEventListener("touchmove", handleTouchMove);
      document.removeEventListener("touchend", handleTouchEnd);
      document.removeEventListener("touchcancel", handleTouchCancel);
      if (enterTimerRef.current !== null) {
        clearTimeout(enterTimerRef.current);
      }
    };
  }, [resetGesture, triggerEnterAnimation]);

  return {
    dragOffsetX,
    isDragging,
    enterDirection,
  };
}
