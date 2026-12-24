import { Star } from "@phosphor-icons/react";
import type { CanvasCourse } from "@modulo7/shared";
import { useId, useState } from "react";
import { Link } from "react-router";
import { isLightCourseColor } from "../../../lib/domain/courseVisuals.ts";
import { useCachedImageUrl } from "../../../lib/sync/imageCache.ts";

interface CourseTabCardProps {
  course: CanvasCourse;
  color: string;
  isFavorite?: boolean;
}

export function CourseTabCard({ course, color, isFavorite = false }: CourseTabCardProps) {
  const rawId = useId();
  const safeId = rawId.replace(/[^a-zA-Z0-9_-]/g, "");
  const sheenId = `tab-card-sheen-${safeId}`;
  const clipId = `tab-card-clip-${safeId}`;

  const resolvedImageUrl = useCachedImageUrl(course.image_download_url, {
    courseId: course.id,
    isCourseCover: true,
  });
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const imageFailed = Boolean(resolvedImageUrl && failedUrl === resolvedImageUrl);
  const imageUrl = !imageFailed && resolvedImageUrl ? resolvedImageUrl : null;

  const subtitle =
    course.course_code && course.course_code.trim() !== course.name.trim()
      ? course.course_code.trim()
      : null;
  const isLightColor = isLightCourseColor(color);

  const pocketPath =
    "M 0,48 Q 0,24 24,24 L 52,24 C 82,24 92,62 122,62 L 176,62 Q 200,62 200,86 L 200,148 Q 200,172 176,172 L 24,172 Q 0,172 0,148 Z";

  return (
    <Link
      to={`/courses/${course.id}`}
      draggable={false}
      className="group block rounded-[24px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-secondary)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--surface-bg)]"
    >
      <article className="relative aspect-[1.16/1] min-h-[9.25rem] w-full select-none overflow-hidden rounded-[24px] shadow-[0_10px_24px_-8px_rgba(0,0,0,0.18)] transition duration-200 group-hover:-translate-y-0.5 group-hover:shadow-[0_14px_28px_-8px_rgba(0,0,0,0.22)] group-active:translate-y-0 dark:shadow-[0_12px_26px_-8px_rgba(0,0,0,0.48)]">
        {/* Outer colored frame */}
        <div
          data-testid={`course-tab-frame-${course.id}`}
          aria-hidden="true"
          className="absolute inset-0"
          style={{ backgroundColor: color }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-br from-white/12 via-transparent to-black/10"
        />

        {/* Inset backing sheet visible at top-right (shows course cover photo when available) */}
        <div
          aria-hidden={!imageUrl}
          className="pointer-events-none absolute inset-x-[9px] top-[9px] bottom-[34%] overflow-hidden rounded-[16px] transition duration-200 group-hover:translate-y-[-1px]"
          style={{
            backgroundColor: `color-mix(in srgb, ${color} 18%, white)`,
          }}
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
              className="h-full w-full object-cover"
            />
          ) : null}
        </div>

        {/* Front tabbed pocket with soft 3D matte lighting */}
        <svg
          aria-hidden="true"
          viewBox="0 0 200 172"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-0 z-10 h-full w-full drop-shadow-[0_-4px_10px_rgba(0,0,0,0.12)]"
        >
          <defs>
            <linearGradient id={sheenId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="white" stopOpacity="0.28" />
              <stop offset="42%" stopColor="white" stopOpacity="0.12" />
              <stop offset="100%" stopColor="black" stopOpacity="0.06" />
            </linearGradient>
            <clipPath id={clipId}>
              <path d={pocketPath} />
            </clipPath>
          </defs>
          <path d={pocketPath} fill={color} />
          <path d={pocketPath} fill={`url(#${sheenId})`} />
          <path
            d={pocketPath}
            fill="none"
            stroke="white"
            strokeOpacity="0.34"
            strokeWidth="2.5"
            clipPath={`url(#${clipId})`}
          />
        </svg>

        {isFavorite ? (
          <span
            data-testid={`favorite-course-indicator-${course.id}`}
            aria-label="Materia favorita"
            title="Materia favorita"
            className={`pointer-events-none absolute right-3.5 top-[41%] z-20 inline-flex items-center justify-center sm:right-4 ${
              isLightColor
                ? "text-amber-500 drop-shadow-[0_1px_1px_rgba(0,0,0,0.15)]"
                : "text-amber-300 drop-shadow-[0_1px_2px_rgba(0,0,0,0.35)]"
            }`}
          >
            <Star size={18} weight="fill" aria-hidden="true" />
          </span>
        ) : null}

        {/* Content layer inside the front pocket */}
        <div className="relative z-20 flex h-full flex-col justify-end px-3.5 pb-3.5 pt-[38%] sm:px-4 sm:pb-4">
          <div className="min-w-0">
            {subtitle ? (
              <p
                className={`truncate text-[11px] font-medium leading-tight ${
                  isLightColor
                    ? "text-slate-900/75"
                    : "text-white/85 drop-shadow-[0_1px_1px_rgba(0,0,0,0.1)]"
                }`}
              >
                {subtitle}
              </p>
            ) : null}
            <p
              className={`mt-0.5 line-clamp-2 text-sm font-bold leading-snug sm:text-[15px] ${
                isLightColor
                  ? "text-slate-900"
                  : "text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.12)]"
              }`}
            >
              {course.name}
            </p>
          </div>
        </div>
      </article>
    </Link>
  );
}
