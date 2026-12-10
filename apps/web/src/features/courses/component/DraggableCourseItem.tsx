import {
  draggable,
  dropTargetForElements,
} from "@atlaskit/pragmatic-drag-and-drop/element/adapter";
import { ArrowDown, ArrowUp } from "@phosphor-icons/react";
import { useEffect, useRef, useState, type ReactNode } from "react";

export const COURSE_DND_TYPE = "modulo7-course-card";

interface DraggableCourseItemProps {
  courseId: number;
  courseName: string;
  index: number;
  total: number;
  canReorder: boolean;
  isReorderMode: boolean;
  onMove: (fromIndex: number, toIndex: number) => void;
  children: ReactNode;
}

export function DraggableCourseItem({
  courseId,
  courseName,
  index,
  total,
  canReorder,
  isReorderMode,
  onMove,
  children,
}: DraggableCourseItemProps) {
  const itemRef = useRef<HTMLLIElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isDraggedOver, setIsDraggedOver] = useState(false);

  useEffect(() => {
    const element = itemRef.current;
    if (!element || !canReorder) {
      setIsDragging(false);
      setIsDraggedOver(false);
      return;
    }

    const cleanupDraggable = draggable({
      element,
      getInitialData: () => ({ type: COURSE_DND_TYPE, courseId }),
      onDragStart: () => setIsDragging(true),
      onDrop: () => setIsDragging(false),
    });

    const cleanupDropTarget = dropTargetForElements({
      element,
      canDrop: ({ source }) =>
        source.data.type === COURSE_DND_TYPE && source.data.courseId !== courseId,
      getData: () => ({ type: COURSE_DND_TYPE, courseId }),
      onDragEnter: () => setIsDraggedOver(true),
      onDragLeave: () => setIsDraggedOver(false),
      onDrop: () => setIsDraggedOver(false),
    });

    return () => {
      cleanupDraggable();
      cleanupDropTarget();
    };
  }, [canReorder, courseId]);

  return (
    <li
      ref={itemRef}
      data-testid={`course-item-${courseId}`}
      className={`relative transition duration-150 ${
        canReorder ? "cursor-grab active:cursor-grabbing" : ""
      } ${isDragging ? "scale-[0.98] opacity-40" : ""} ${
        isDraggedOver ? "z-10 scale-[1.01] ring-2 ring-[var(--brand-secondary)]" : ""
      }`}
    >
      {children}
      {isReorderMode ? (
        <div className="absolute right-2 top-2 z-20 flex items-center gap-1 rounded-lg border border-[var(--surface-border)] bg-[var(--surface-card)]/95 p-1 shadow-sm backdrop-blur-sm">
          <button
            type="button"
            disabled={index === 0}
            aria-label={`Mover ${courseName} antes`}
            onClick={() => onMove(index, index - 1)}
            className="rounded-md p-1 text-[var(--text-primary)] transition hover:bg-[var(--surface-elevated)] disabled:opacity-30"
          >
            <ArrowUp size={14} weight="bold" aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={index === total - 1}
            aria-label={`Mover ${courseName} después`}
            onClick={() => onMove(index, index + 1)}
            className="rounded-md p-1 text-[var(--text-primary)] transition hover:bg-[var(--surface-elevated)] disabled:opacity-30"
          >
            <ArrowDown size={14} weight="bold" aria-hidden="true" />
          </button>
        </div>
      ) : null}
    </li>
  );
}
