import type { CanvasCourse } from "@modulo7/shared";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { favoriteCoursesQueryOptions, userColorsQueryOptions } from "../../lib/canvas/queries.ts";
import { useCoursesViewPreference, usePat } from "../../lib/storage/preferences.ts";
import { useCachedImageUrl } from "../../lib/sync/imageCache.ts";
import { EmptyState } from "../../ui/EmptyState.tsx";
import { resolveCourseColor } from "./courseVisuals.ts";

interface CourseItemProps {
  course: CanvasCourse;
  color: string;
}

function CourseBlockCard({ course, color }: CourseItemProps) {
  const resolvedImageUrl = useCachedImageUrl(course.image_download_url);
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

function CourseListRow({ course, color }: CourseItemProps) {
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

export function CoursesDashboardPage() {
  const token = usePat() ?? "";
  const navigate = useNavigate();
  const viewMode = useCoursesViewPreference();
  const favoritesQuery = useQuery(favoriteCoursesQueryOptions(token));
  const colorsQuery = useQuery(userColorsQueryOptions(token));
  const customColors = colorsQuery.data?.custom_colors;

  return (
    <section className="space-y-4">
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => {
            void navigate("/courses/all");
          }}
          className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface-card)] px-3 py-1.5 text-xs font-medium text-[var(--brand-secondary)] transition hover:border-[var(--brand-secondary)] hover:bg-[var(--surface-elevated)]"
        >
          Todas las materias
        </button>
      </div>

      {favoritesQuery.isPending ? (
        <p className="text-sm text-[var(--text-secondary)]">Cargando materias favoritas...</p>
      ) : favoritesQuery.isError ? (
        <EmptyState
          title="No se pudieron cargar tus materias"
          description="Verifica tu conexión o vuelve a intentar en unos segundos."
        />
      ) : favoritesQuery.data.length === 0 ? (
        <EmptyState
          title="Aún no tienes materias favoritas"
          description="Explora «Todas las materias» para seleccionar los cursos de tu semestre actual."
        />
      ) : viewMode === "list" ? (
        <ul data-testid="courses-list-view" className="space-y-3">
          {favoritesQuery.data.map((course) => (
            <li key={course.id}>
              <CourseListRow course={course} color={resolveCourseColor(course.id, customColors)} />
            </li>
          ))}
        </ul>
      ) : (
        <ul data-testid="courses-blocks-view" className="grid grid-cols-2 gap-3">
          {favoritesQuery.data.map((course) => (
            <li key={course.id}>
              <CourseBlockCard
                course={course}
                color={resolveCourseColor(course.id, customColors)}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
