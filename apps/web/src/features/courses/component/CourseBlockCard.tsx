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
    <Link
      to={`/courses/${course.id}`}
      className="group block rounded-2xl focus-visible:outline-none"
    >
      <article className="flex h-[10.25rem] flex-col overflow-hidden rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-card)] shadow-sm transition duration-150 group-hover:-translate-y-0.5 group-hover:border-[var(--brand-secondary)] group-hover:shadow-md group-focus-visible:border-[var(--brand-secondary)] group-focus-visible:ring-2 group-focus-visible:ring-[var(--brand-secondary)] group-focus-visible:ring-offset-2 group-focus-visible:ring-offset-[var(--surface-bg)] group-active:translate-y-0">
        <div
          data-testid={`course-block-header-${course.id}`}
          className="relative h-24 w-full shrink-0 overflow-hidden"
          style={{ backgroundColor: color }}
        >
          {imageUrl ? (
            <img
              src={imageUrl}
              data-original-src={course.image_download_url ?? undefined}
              alt={course.name}
              loading="lazy"
              onError={() => {
                setFailedUrl(imageUrl);
              }}
              className="h-full w-full object-cover transition duration-200 group-hover:scale-[1.03]"
            />
          ) : (
            <div
              aria-hidden="true"
              className="h-full w-full bg-gradient-to-tr from-black/25 via-transparent to-white/15"
            />
          )}
          <span
            aria-hidden="true"
            className="absolute inset-x-0 bottom-0 h-1"
            style={{ backgroundColor: color }}
          />
        </div>

        <div className="flex flex-1 items-start p-3.5">
          <p className="line-clamp-2 text-sm font-semibold leading-snug text-[var(--text-primary)]">
            {course.name}
          </p>
        </div>
      </article>
    </Link>
  );
}
