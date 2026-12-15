import { DotsThree } from "@phosphor-icons/react";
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
  const subtitle =
    course.course_code && course.course_code.trim() !== course.name.trim()
      ? course.course_code.trim()
      : null;

  return (
    <Link
      to={`/courses/${course.id}`}
      draggable={false}
      className="group block rounded-[20px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-secondary)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--surface-bg)]"
    >
      <article className="relative aspect-[1.42/1] w-full select-none drop-shadow-[0_6px_14px_rgba(0,0,0,0.12)] transition duration-200 group-hover:-translate-y-0.5 group-hover:drop-shadow-[0_10px_20px_rgba(0,0,0,0.16)] group-active:translate-y-0 dark:drop-shadow-[0_8px_18px_rgba(0,0,0,0.42)]">
        {/* Back folder flap with top-left tab */}
        <svg
          aria-hidden="true"
          viewBox="0 0 220 155"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-0 h-full w-full"
        >
          <path
            d="M 0,20 Q 0,0 20,0 L 74,0 C 89,0 93,14 108,14 L 200,14 Q 220,14 220,34 L 220,136 L 0,136 Z"
            fill={color}
          />
          <path
            d="M 0,20 Q 0,0 20,0 L 74,0 C 89,0 93,14 108,14 L 200,14 Q 220,14 220,34 L 220,136 L 0,136 Z"
            fill="white"
            fillOpacity="0.22"
          />
        </svg>

        {/* Peeking paper sheets tucked inside the folder */}
        <div
          aria-hidden={!imageUrl}
          className="pointer-events-none absolute inset-x-[7.5%] top-[19%] bottom-[44%] z-[5]"
        >
          {/* Left sheet */}
          <div className="absolute left-0 top-[10%] h-[92%] w-[38%] -rotate-[3.5deg] rounded-[9px] bg-white shadow-[0_2px_6px_rgba(0,0,0,0.14)] transition duration-200 group-hover:-translate-y-1" />
          {/* Middle sheet */}
          <div className="absolute left-[29%] top-[14%] h-[90%] w-[38%] -rotate-[1.5deg] rounded-[9px] bg-white/95 shadow-[0_2px_6px_rgba(0,0,0,0.12)] transition duration-200 group-hover:-translate-y-1.5" />
          {/* Right sheet (shows course cover photo when available) */}
          <div className="absolute right-0 top-[6%] h-[94%] w-[42%] overflow-hidden rounded-[9px] bg-white p-[2px] shadow-[0_2px_7px_rgba(0,0,0,0.14)] transition duration-200 group-hover:-translate-y-1">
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
                className="h-full w-full rounded-[7px] object-cover"
              />
            ) : (
              <div className="h-full w-full rounded-[7px] bg-gradient-to-b from-white to-slate-50" />
            )}
          </div>
        </div>

        {/* Front folder pocket */}
        <div
          data-testid={`course-block-header-${course.id}`}
          className="absolute inset-x-0 bottom-0 top-[44%] z-10 flex flex-col justify-center overflow-hidden rounded-b-[20px] rounded-t-[4px] border-t border-white/25 px-3.5 py-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.28)] sm:px-4"
          style={{ backgroundColor: color }}
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-b from-white/10 via-transparent to-black/15"
          />

          <div className="relative flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <p className="line-clamp-2 text-[13px] font-bold leading-tight text-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.18)] sm:text-sm">
                {course.name}
              </p>
              {subtitle ? (
                <p className="mt-0.5 truncate text-[11px] font-medium leading-tight text-white/80 drop-shadow-[0_1px_1px_rgba(0,0,0,0.14)]">
                  {subtitle}
                </p>
              ) : null}
            </div>

            <DotsThree
              size={22}
              weight="bold"
              aria-hidden="true"
              className="shrink-0 text-white/90 drop-shadow-[0_1px_1px_rgba(0,0,0,0.15)] transition duration-150 group-hover:text-white"
            />
          </div>
        </div>
      </article>
    </Link>
  );
}
