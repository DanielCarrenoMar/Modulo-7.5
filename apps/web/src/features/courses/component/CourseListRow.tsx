import { CaretRight } from "@phosphor-icons/react";
import type { CanvasCourse } from "@modulo7/shared";
import { Link } from "react-router";

interface CourseListRowProps {
  course: CanvasCourse;
  color: string;
  nrc?: string | null;
}

export function CourseListRow({ course, color, nrc }: CourseListRowProps) {
  return (
    <Link
      to={`/courses/${course.id}`}
      draggable={false}
      className="group block rounded-2xl focus-visible:outline-none"
    >
      <article className="flex min-h-[3.75rem] items-stretch overflow-hidden rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-card)] shadow-sm transition duration-150 group-hover:-translate-y-0.5 group-hover:border-[var(--brand-secondary)] group-hover:shadow-md group-focus-visible:border-[var(--brand-secondary)] group-focus-visible:ring-2 group-focus-visible:ring-[var(--brand-secondary)] group-focus-visible:ring-offset-2 group-focus-visible:ring-offset-[var(--surface-bg)] group-active:translate-y-0">
        <span
          aria-hidden="true"
          data-testid={`course-color-bar-${course.id}`}
          className="w-1.5 shrink-0"
          style={{ backgroundColor: color }}
        />
        <div className="flex min-w-0 flex-1 items-center justify-between gap-3 px-4 py-3.5">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold leading-snug text-[var(--text-primary)]">
              {course.name}
            </p>
            {nrc ? (
              <span className="mt-0.5 block text-xs font-medium tabular-nums text-[var(--text-secondary)]">
                NRC {nrc}
              </span>
            ) : null}
          </div>
          <CaretRight
            size={16}
            weight="bold"
            aria-hidden="true"
            className="shrink-0 text-[var(--text-secondary)] transition duration-150 group-hover:translate-x-0.5 group-hover:text-[var(--brand-secondary)]"
          />
        </div>
      </article>
    </Link>
  );
}
