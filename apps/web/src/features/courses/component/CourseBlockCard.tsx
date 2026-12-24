import { Star } from "@phosphor-icons/react";
import type { CanvasCourse } from "@modulo7/shared";
import { useState } from "react";
import { Link } from "react-router";
import { useCachedImageUrl } from "../../../lib/sync/imageCache.ts";

interface CourseBlockCardProps {
  course: CanvasCourse;
  color: string;
  nrc?: string | null;
  isFavorite?: boolean;
}

export function CourseBlockCard({ course, color, nrc, isFavorite = false }: CourseBlockCardProps) {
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
      draggable={false}
      className="group block focus-visible:outline-none"
    >
      <article className="flex aspect-square w-full flex-col overflow-hidden border border-[var(--surface-border)] bg-[var(--surface-card)] transition duration-150 group-hover:border-[var(--brand-secondary)] group-focus-visible:border-[var(--brand-secondary)] group-focus-visible:ring-2 group-focus-visible:ring-inset group-focus-visible:ring-[var(--brand-secondary)]">
        <div
          data-testid={`course-block-header-${course.id}`}
          className="relative h-[58%] w-full shrink-0 overflow-hidden"
          style={{ backgroundColor: color }}
        >
          {imageUrl ? (
            <img
              src={imageUrl}
              data-original-src={course.image_download_url ?? undefined}
              alt={course.name}
              loading="lazy"
              draggable={false}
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

        <div className="flex flex-1 flex-col items-start justify-start gap-1 p-3.5 lg:p-4">
          <div className="flex w-full items-start justify-between gap-2">
            <p className="line-clamp-2 text-sm font-semibold leading-snug text-[var(--text-primary)]">
              {course.name}
            </p>
            {isFavorite ? (
              <span
                data-testid={`favorite-course-indicator-${course.id}`}
                aria-label="Materia favorita"
                title="Materia favorita"
                className="mt-0.5 inline-flex shrink-0 items-center justify-center text-amber-500 dark:text-amber-300"
              >
                <Star size={15} weight="fill" aria-hidden="true" />
              </span>
            ) : null}
          </div>
          {nrc ? (
            <span className="text-[11px] font-medium tabular-nums text-[var(--text-secondary)]">
              NRC {nrc}
            </span>
          ) : null}
        </div>
      </article>
    </Link>
  );
}
