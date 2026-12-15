import { Star } from "@phosphor-icons/react";
import type { CanvasCourse } from "@modulo7/shared";
import { useCallback, useEffect } from "react";
import { Link } from "react-router";
import { getNavigatorOnline } from "../../lib/platform/connectivity.ts";
import { usePat } from "../../lib/auth/canvasSession.ts";
import { pruneCoursesExpandedModules } from "../../lib/ui/preferences/preferencesService.ts";
import { toast } from "../../lib/ui/toast/toastStore.ts";
import { useFavoriteCourses, useUserColors } from "../../lib/canvas/canvasService.ts";
import {
  revalidateAllCourses,
  useAllCourses,
  useToggleFavoriteCourseMutation,
} from "./coursesService.ts";
import { BackLink } from "../../component/BackLink.tsx";
import { EmptyState } from "../../component/EmptyState.tsx";
import { LoadingState } from "../../component/LoadingState.tsx";
import { PullToRefresh } from "../../component/PullToRefresh.tsx";
import { resolveCourseColor } from "../../lib/domain/courseVisuals.ts";

export function AllCoursesPage() {
  const token = usePat() ?? "";

  const allCoursesQuery = useAllCourses(token);
  const favoriteCoursesQuery = useFavoriteCourses(token);
  const colorsQuery = useUserColors(token);
  const customColors = colorsQuery.data?.custom_colors;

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

  const toggleFavoriteMutation = useToggleFavoriteCourseMutation(token);

  function isCourseFavorite(course: CanvasCourse): boolean {
    if (favoriteIds !== null) {
      return favoriteIds.includes(course.id);
    }
    return Boolean(course.is_favorite);
  }

  const handleRefresh = useCallback(async () => {
    if (!token) {
      return;
    }
    if (!getNavigatorOnline()) {
      toast.info("Sin conexión. Mostrando materias guardadas.");
      return;
    }
    await revalidateAllCourses(token);
  }, [token]);

  return (
    <PullToRefresh onRefresh={handleRefresh}>
      <section className="space-y-4">
        <div className="flex justify-end">
          <BackLink to="/" label="Volver" />
        </div>

        {allCoursesQuery.isPending ? (
          <LoadingState label="Cargando listado de materias..." />
        ) : allCoursesQuery.isError ? (
          <EmptyState title="No se pudo cargar el listado de materias" />
        ) : allCoursesQuery.data.length === 0 ? (
          <EmptyState title="No hay materias activas registradas" />
        ) : (
          <ul className="space-y-3 md:grid md:grid-cols-2 md:gap-3 md:space-y-0 xl:grid-cols-3">
            {allCoursesQuery.data.map((course) => {
              const favorite = isCourseFavorite(course);
              const color = resolveCourseColor(course.id, customColors);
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
                      <p className="w-full truncate text-sm font-semibold leading-snug text-[var(--text-primary)]">
                        {course.name}
                      </p>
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
        )}
      </section>
    </PullToRefresh>
  );
}
