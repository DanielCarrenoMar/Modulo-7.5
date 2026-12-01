import { CaretRight } from "@phosphor-icons/react";
import type { CanvasCourse } from "@modulo7/shared";
import { Link } from "react-router";
import { useState } from "react";
import { useCachedImageUrl } from "../../../lib/sync/imageCache.ts";

interface CourseListRowProps {
  course: CanvasCourse;
  color: string;
}

export function CourseListRow({ course, color }: CourseListRowProps) {
  return (
    <Link
      to={`/courses/${course.id}`}
      className="group block rounded-xl focus-visible:outline-none"
    >
      <article className="flex min-h-[6.25rem] items-stretch overflow-hidden rounded-xl border border-[var(--surface-border)] bg-[var(--surface-card)] shadow-sm transition duration-150 group-hover:-translate-y-0.5 group-hover:border-[var(--brand-secondary)] group-hover:shadow-md group-focus-visible:border-[var(--brand-secondary)] group-focus-visible:ring-2 group-focus-visible:ring-[var(--brand-secondary)] group-focus-visible:ring-offset-2 group-focus-visible:ring-offset-[var(--surface-bg)] group-active:translate-y-0">
        <CourseListThumbnail course={course} color={color} />
        <span
          aria-hidden="true"
          className="w-1.5 shrink-0"
          style={{ backgroundColor: color }}
        />
        <div className="flex min-w-0 flex-1 items-center justify-between gap-3 px-4 py-4">
          <p className="min-w-0 flex-1 truncate text-sm font-semibold leading-snug text-[var(--text-primary)]">
            {course.name}
          </p>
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

export function CourseListThumbnail({
  course,
  color,
  className = "w-20",
}: {
  course: CanvasCourse;
  color: string;
  className?: string;
}) {
  const resolvedImageUrl = useCachedImageUrl(course.image_download_url, {
    courseId: course.id,
    isCourseCover: true,
  });
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const imageUrl =
    resolvedImageUrl && failedUrl !== resolvedImageUrl
      ? resolvedImageUrl
      : null;

  return (
    <div
      aria-hidden="true"
      className={`relative ${className} shrink-0 overflow-hidden`}
      style={{ backgroundColor: color }}
    >
      {imageUrl ? (
        <img
          src={imageUrl}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => setFailedUrl(imageUrl)}
          className="absolute inset-0 h-full w-full object-cover"
        />
      ) : null}
    </div>
  );
}
