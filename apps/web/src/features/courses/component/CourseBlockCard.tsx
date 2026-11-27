import type { CanvasCourse } from "@modulo7/shared";
import { useState } from "react";
import { Link } from "react-router";
import { useCachedImageUrl } from "../../../lib/sync/imageCache.ts";

interface CourseBlockCardProps {
  course: CanvasCourse;
  color: string;
}

export function CourseBlockCard({ course, color }: CourseBlockCardProps) {
  const resolvedImageUrl = useCachedImageUrl(course.image_download_url, {
    courseId: course.id,
    isCourseCover: true,
  });
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const imageFailed = Boolean(resolvedImageUrl && failedUrl === resolvedImageUrl);

  const imageUrl = !imageFailed && resolvedImageUrl ? resolvedImageUrl : null;

  return (
    <Link to={`/courses/${course.id}`} className="group block h-full">
      <article className="flex h-full flex-col overflow-hidden rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-card)] shadow-xs transition group-hover:border-[var(--brand-secondary)]">
        <div
          data-testid={`course-block-header-${course.id}`}
          className="relative h-24 w-full shrink-0 overflow-hidden"
          style={{ backgroundColor: color }}
        >
          {imageUrl ? (
            <>
              <img
                src={imageUrl}
                data-original-src={course.image_download_url ?? undefined}
                alt={course.name}
                loading="lazy"
                onError={() => {
                  setFailedUrl(imageUrl);
                }}
                className="h-full w-full object-cover"
              />
              <span
                aria-hidden="true"
                className="absolute inset-x-0 bottom-0 h-1"
                style={{ backgroundColor: color }}
              />
            </>
          ) : (
            <div
              aria-hidden="true"
              className="flex h-full w-full items-end bg-gradient-to-tr from-black/25 via-transparent to-white/15 p-2.5"
            >
              <span className="truncate rounded-md bg-black/20 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-white/95 backdrop-blur-[2px]">
                {course.course_code}
              </span>
            </div>
          )}
        </div>

        <div className="flex flex-1 flex-col justify-between p-3">
          <p className="line-clamp-2 text-sm font-semibold leading-snug text-[var(--text-primary)]">
            {course.name}
          </p>
          <div className="mt-1.5 flex items-center gap-1.5 truncate text-xs text-[var(--text-secondary)]">
            <span className="truncate">{course.course_code}</span>
            {course.term?.name ? <span className="shrink-0">• {course.term.name}</span> : null}
          </div>
        </div>
      </article>
    </Link>
  );
}
