import type { CanvasCourse } from "@modulo7/shared";
import { Link } from "react-router";

interface CourseListRowProps {
  course: CanvasCourse;
  color: string;
}

export function CourseListRow({ course, color }: CourseListRowProps) {
  return (
    <Link to={`/courses/${course.id}`} className="group block">
      <article className="flex items-stretch overflow-hidden rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-card)] shadow-xs transition group-hover:border-[var(--brand-secondary)]">
        <span
          aria-hidden="true"
          data-testid={`course-color-bar-${course.id}`}
          className="w-1.5 shrink-0"
          style={{ backgroundColor: color }}
        />
        <div className="min-w-0 flex-1 px-4 py-3.5">
          <p className="text-sm font-semibold text-[var(--text-primary)]">{course.name}</p>
          <div className="mt-1 flex items-center gap-2 text-xs text-[var(--text-secondary)]">
            <span>{course.course_code}</span>
            {course.term?.name ? <span>• {course.term.name}</span> : null}
          </div>
        </div>
      </article>
    </Link>
  );
}
