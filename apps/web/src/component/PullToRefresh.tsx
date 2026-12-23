import { ArrowDown, ArrowsClockwise } from "@phosphor-icons/react";
import { useEffect, useRef, useState, type ReactNode } from "react";

const PULL_SLOP_PX = 8;
const PULL_RESISTANCE = 0.45;
const REFRESH_THRESHOLD_PX = 60;
const MAX_PULL_PX = 104;
const REFRESHING_HOLD_PX = 48;

export interface PullToRefreshProps {
  onRefresh: () => Promise<void> | void;
  disabled?: boolean;
  children: ReactNode;
}

function getWindowScrollTop(): number {
  return window.scrollY || document.documentElement.scrollTop || 0;
}

export function PullToRefresh({ onRefresh, disabled = false, children }: PullToRefreshProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const onRefreshRef = useRef(onRefresh);
  const disabledRef = useRef(disabled);

  useEffect(() => {
    onRefreshRef.current = onRefresh;
    disabledRef.current = disabled;
  }, [onRefresh, disabled]);

  const startXRef = useRef(0);
  const startYRef = useRef(0);
  const trackingRef = useRef(false);
  const pullingRef = useRef(false);
  const pullDistanceRef = useRef(0);
  const isRefreshingRef = useRef(false);

  const [pullDistance, setPullDistance] = useState(0);
  const [isPulling, setIsPulling] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);

  useEffect(() => {
    const element = containerRef.current;
    if (!element) {
      return;
    }

    const handleTouchStart = (event: TouchEvent) => {
      if (
        disabledRef.current ||
        isRefreshingRef.current ||
        event.touches.length !== 1 ||
        getWindowScrollTop() > 0 ||
        (event.target instanceof Element &&
          event.target.closest("[data-pull-to-refresh-ignore]") !== null)
      ) {
        trackingRef.current = false;
        return;
      }
      const touch = event.touches[0];
      if (!touch) {
        return;
      }
      startXRef.current = touch.clientX;
      startYRef.current = touch.clientY;
      trackingRef.current = true;
      pullingRef.current = false;
    };

    const handleTouchMove = (event: TouchEvent) => {
      if (
        !trackingRef.current ||
        event.touches.length !== 1 ||
        disabledRef.current ||
        isRefreshingRef.current
      ) {
        return;
      }
      const touch = event.touches[0];
      if (!touch) {
        return;
      }
      if (!pullingRef.current && getWindowScrollTop() > 0) {
        trackingRef.current = false;
        return;
      }

      const deltaX = touch.clientX - startXRef.current;
      const deltaY = touch.clientY - startYRef.current;

      if (!pullingRef.current) {
        if (
          (Math.abs(deltaX) > PULL_SLOP_PX && Math.abs(deltaX) > Math.abs(deltaY)) ||
          deltaY < -PULL_SLOP_PX
        ) {
          trackingRef.current = false;
          return;
        }
        if (deltaY <= PULL_SLOP_PX) {
          return;
        }
        pullingRef.current = true;
        setIsPulling(true);
      }

      const nextDistance = Math.max(
        0,
        Math.min(MAX_PULL_PX, (deltaY - PULL_SLOP_PX) * PULL_RESISTANCE),
      );
      if (nextDistance > 0 && event.cancelable) {
        event.preventDefault();
      }
      pullDistanceRef.current = nextDistance;
      setPullDistance(nextDistance);
    };

    const finishTouch = () => {
      if (!trackingRef.current) {
        return;
      }
      trackingRef.current = false;
      const wasPulling = pullingRef.current;
      pullingRef.current = false;
      setIsPulling(false);

      const distance = pullDistanceRef.current;
      pullDistanceRef.current = 0;

      if (
        wasPulling &&
        distance >= REFRESH_THRESHOLD_PX &&
        !isRefreshingRef.current &&
        !disabledRef.current
      ) {
        isRefreshingRef.current = true;
        setIsRefreshing(true);
        setPullDistance(REFRESHING_HOLD_PX);
        void Promise.resolve(onRefreshRef.current())
          .catch(() => undefined)
          .finally(() => {
            isRefreshingRef.current = false;
            setIsRefreshing(false);
            setPullDistance(0);
          });
        return;
      }

      setPullDistance(0);
    };

    element.addEventListener("touchstart", handleTouchStart, { passive: true });
    element.addEventListener("touchmove", handleTouchMove, { passive: false });
    element.addEventListener("touchend", finishTouch, { passive: true });
    element.addEventListener("touchcancel", finishTouch, { passive: true });

    return () => {
      element.removeEventListener("touchstart", handleTouchStart);
      element.removeEventListener("touchmove", handleTouchMove);
      element.removeEventListener("touchend", finishTouch);
      element.removeEventListener("touchcancel", finishTouch);
    };
  }, []);

  const isVisible = isRefreshing || pullDistance > 0;
  const readyToRefresh = pullDistance >= REFRESH_THRESHOLD_PX;
  const indicatorHeight = isRefreshing ? REFRESHING_HOLD_PX : pullDistance;
  const statusLabel = isRefreshing
    ? "Sincronizando..."
    : readyToRefresh
      ? "Suelta para sincronizar"
      : "Desliza para sincronizar";

  return (
    <div ref={containerRef} className="overscroll-y-contain">
      <div
        aria-hidden={!isVisible}
        style={{
          height: `${indicatorHeight}px`,
          transition: isPulling ? "none" : "height 200ms ease, opacity 200ms ease",
        }}
        className={`flex items-center justify-center overflow-hidden text-xs font-medium text-[var(--text-secondary)] ${
          isVisible ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
      >
        <div className="inline-flex items-center gap-2">
          {isRefreshing ? (
            <>
              <ArrowsClockwise
                className="h-4 w-4 animate-spin text-[var(--brand-primary)]"
                weight="bold"
                aria-hidden="true"
              />
              <output aria-live="polite">{statusLabel}</output>
            </>
          ) : (
            <>
              <ArrowDown
                className={`h-4 w-4 transition-transform duration-150 ${
                  readyToRefresh ? "rotate-180 text-[var(--brand-primary)]" : ""
                }`}
                weight="bold"
                aria-hidden="true"
              />
              <span>{statusLabel}</span>
            </>
          )}
        </div>
      </div>
      {children}
    </div>
  );
}
