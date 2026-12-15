import type {
  CSSProperties,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
} from "react";

interface DraggableCourseItemProps {
  courseId: number;
  canReorder: boolean;
  isDragging: boolean;
  isDraggedOver: boolean;
  dragOffset: { x: number; y: number } | null;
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
  registerItem,
  onPointerDown,
  onClickCapture,
  onContextMenu,
  children,
}: DraggableCourseItemProps) {
  const dragStyle: CSSProperties = {
    ...(canReorder ? { WebkitTouchCallout: "none" } : {}),
    ...(isDragging && dragOffset
      ? { transform: `translate3d(${dragOffset.x}px, ${dragOffset.y}px, 0) scale(1.02)` }
      : {}),
  };

  return (
    <li
      ref={(element) => registerItem(courseId, element)}
      data-testid={`course-item-${courseId}`}
      data-dragging={isDragging ? "true" : undefined}
      onPointerDown={(event) => onPointerDown(courseId, event)}
      onClickCapture={onClickCapture}
      onContextMenu={onContextMenu}
      style={dragStyle}
      className={`relative select-none rounded-[20px] ${
        isDragging
          ? "z-30 cursor-grabbing touch-none opacity-90 shadow-xl"
          : "transition duration-150"
      } ${isDraggedOver ? "z-10 scale-[1.01] ring-2 ring-[var(--brand-secondary)]" : ""}`}
    >
      {children}
    </li>
  );
}
