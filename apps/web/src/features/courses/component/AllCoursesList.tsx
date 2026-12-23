import { Star } from "@phosphor-icons/react";
import type { CanvasCourse } from "@modulo7/shared";
import { useEffect } from "react";
import { Link } from "react-router";
import { useFavoriteCourses } from "../../../lib/canvas/canvasService.ts";
import { resolveCourseColor } from "../../../lib/domain/courseVisuals.ts";
import { pruneCoursesExpandedModules } from "../../../lib/ui/preferences/preferencesService.ts";
import { EmptyState } from "../../../component/EmptyState.tsx";
import { LoadingState } from "../../../component/LoadingState.tsx";
import { resolveCourseDisplayNrc, useScheduleData } from "../../schedule/scheduleService.ts";
import { useAllCourses, useToggleFavoriteCourseMutation } from "../coursesService.ts";

interface AllCoursesListProps {
  token: string;
  customColors?: Record<string, string>;
}

export function AllCoursesList({ token, customColors }: AllCoursesListProps) {
  const allCoursesQuery = useAllCourses(token);
  const favoriteCoursesQuery = useFavoriteCourses(token);
  const scheduleQuery = useScheduleData();
  const toggleFavoriteMutation = useToggleFavoriteCourseMutation(token);

  useEffect(() => {
    if (!allCoursesQuery.isSuccess || !allCoursesQuery.data) {
      return;
    }
    void pruneCoursesExpandedModules(
      allCoursesQuery.data.map((course) => course.id),
      token,
    );
  }, [allCoursesQuery.data, allCoursesQuery.isSuccess, token]);

  const favoriteIds = favoriteCoursesQuery.data
    ? favoriteCoursesQuery.data.map((course) => course.id)
    : null;

  function isCourseFavorite(course: CanvasCourse): boolean {
    if (favoriteIds !== null) {
      return favoriteIds.includes(course.id);
    }
    return Boolean(course.is_favorite);
  }

  if (allCoursesQuery.isPending) {
    return <LoadingState label="Cargando listado de materias..." />;
  }

  if (allCoursesQuery.isError) {
    return <EmptyState title="No se pudo cargar el listado de materias" />;
  }

  if (allCoursesQuery.data.length === 0) {
    return <EmptyState title="No hay materias activas registradas" />;
  }

  return (
    <ul className="space-y-3 md:grid md:grid-cols-2 md:gap-3 md:space-y-0 xl:grid-cols-3">
      {allCoursesQuery.data.map((course) => {
        const favorite = isCourseFavorite(course);
        const color = resolveCourseColor(course.id, customColors);
        const nrc = resolveCourseDisplayNrc(course, scheduleQuery.data?.blocks);
        return (
          <li key={course.id}>
            <article className="flex min-h-[3.75rem] items-stretch overflow-hidden rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-card)] shadow-sm transition duration-150 hover:border-[var(--brand-secondary)] hover:shadow-md">
              <span
                aria-hidden="true"
                className="w-1.5 shrink-0"
                style={{ backgroundColor: color }}
              />
              <Link
                to={`/courses/${course.id}`}
                className="flex min-w-0 flex-1 items-center px-4 py-3.5 transition hover:bg-[var(--surface-elevated)]/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--brand-secondary)]"
              >
                <div className="min-w-0 w-full">
                  <p className="truncate text-sm font-semibold leading-snug text-[var(--text-primary)]">
                    {course.name}
                  </p>
                  {nrc ? (
                    <span className="mt-0.5 block text-xs font-medium tabular-nums text-[var(--text-secondary)]">
                      NRC {nrc}
                    </span>
                  ) : null}
                </div>
              </Link>
              <div className="flex shrink-0 items-center pl-2 pr-3">
                <button
                  type="button"
                  aria-pressed={favorite}
                  aria-label={
                    favorite
                      ? `Quitar ${course.name} de favoritos`
                      : `Marcar ${course.name} como favorita`
                  }
                  onClick={() => {
                    toggleFavoriteMutation.mutate({ course, nextFavorite: !favorite });
                  }}
                  className={`flex min-h-11 min-w-11 items-center justify-center rounded-xl border transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-secondary)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--surface-card)] ${
                    favorite
                      ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-[var(--brand-primary-fg)] hover:bg-[var(--brand-primary-hover)]"
                      : "border-[var(--surface-border)] bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:border-[var(--brand-secondary)] hover:text-[var(--brand-secondary)]"
                  }`}
                >
                  <Star size={18} weight={favorite ? "fill" : "regular"} aria-hidden="true" />
                </button>
              </div>
            </article>
          </li>
        );
      })}
    </ul>
  );
}
