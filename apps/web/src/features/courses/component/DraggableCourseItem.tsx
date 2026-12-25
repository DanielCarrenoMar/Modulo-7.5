import type {
  CSSProperties,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
} from "react";
import { createPortal } from "react-dom";
import type { DragOriginRect } from "../useLongPressDragReorder.ts";

interface DraggableCourseItemProps {
  courseId: number;
  canReorder: boolean;
  isDragging: boolean;
  isDraggedOver: boolean;
  dragOffset: { x: number; y: number } | null;
  dragOriginRect: DragOriginRect | null;
  registerItem: (courseId: number, element: HTMLLIElement | null) => void;
  onPointerDown: (courseId: number, event: ReactPointerEvent<HTMLLIElement>) => void;
  onClickCapture: (event: ReactMouseEvent<HTMLLIElement>) => void;
  onContextMenu: (event: ReactMouseEvent<HTMLLIElement>) => void;
  children: ReactNode;
}

export function DraggableCourseItem({
  courseId,
  canReorder,
  isDragging,
  isDraggedOver,
  dragOffset,
  dragOriginRect,
  registerItem,
  onPointerDown,
  onClickCapture,
  onContextMenu,
  children,
}: DraggableCourseItemProps) {
  const itemStyle: CSSProperties = canReorder ? { WebkitTouchCallout: "none" } : {};
  const showOverlay =
    isDragging && dragOffset !== null && dragOriginRect !== null && typeof document !== "undefined";

  return (
    <>
      {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
      <li
        ref={(element) => registerItem(courseId, element)}
        data-testid={`course-item-${courseId}`}
        data-dragging={isDragging ? "true" : undefined}
        onPointerDown={(event) => onPointerDown(courseId, event)}
        onClickCapture={onClickCapture}
        onContextMenu={onContextMenu}
        style={itemStyle}
        className={`relative select-none rounded-[20px] ${
          isDragging ? "cursor-grabbing touch-none opacity-35" : "transition duration-150"
        } ${isDraggedOver ? "z-10 scale-[1.01] ring-2 ring-[var(--brand-secondary)]" : ""}`}
      >
        {children}
      </li>

      {showOverlay
        ? createPortal(
            <div
              aria-hidden="true"
              data-testid="course-drag-overlay"
              style={{
                left: `${dragOriginRect.left}px`,
                top: `${dragOriginRect.top}px`,
                width: `${dragOriginRect.width}px`,
                height: `${dragOriginRect.height}px`,
                transform: `translate3d(${dragOffset.x}px, ${dragOffset.y}px, 0) scale(1.02)`,
              }}
              className="pointer-events-none fixed z-30 select-none rounded-[20px] opacity-90 shadow-xl"
            >
              {children}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
