import { Star } from "@phosphor-icons/react";
import type { CanvasCourse } from "@modulo7/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect } from "react";
import { Link } from "react-router";
import { createCanvasClient } from "../../lib/canvas/client.ts";
import {
  allCoursesQueryOptions,
  canvasQueryKeys,
  favoriteCoursesQueryOptions,
  revalidateQueriesAndWait,
  userColorsQueryOptions,
} from "../../lib/canvas/queries.ts";
import { getNavigatorOnline } from "../../lib/pwa/connectivity.ts";
import { pruneExpandedModulesForCourses } from "../../lib/state/globalState.ts";
import { setCourseFavoriteStatus } from "../../lib/storage/db.ts";
import { usePat } from "../../lib/storage/preferences.ts";
import { toast } from "../../lib/toast/toastStore.ts";
import { BackLink } from "../../component/BackLink.tsx";
import { EmptyState } from "../../component/EmptyState.tsx";
import { LoadingState } from "../../component/LoadingState.tsx";
import { PullToRefresh } from "../../component/PullToRefresh.tsx";
import { resolveCourseColor } from "./courseVisuals.ts";

interface ToggleFavoriteVariables {
  course: CanvasCourse;
  nextFavorite: boolean;
}

export function AllCoursesPage() {
  const token = usePat() ?? "";
  const queryClient = useQueryClient();

  const allCoursesQuery = useQuery(allCoursesQueryOptions(token));
  const favoriteCoursesQuery = useQuery(favoriteCoursesQueryOptions(token));
  const colorsQuery = useQuery(userColorsQueryOptions(token));
  const customColors = colorsQuery.data?.custom_colors;

  useEffect(() => {
    if (!allCoursesQuery.isSuccess || !allCoursesQuery.data) {
      return;
    }
    pruneExpandedModulesForCourses(allCoursesQuery.data.map((course) => course.id));
  }, [allCoursesQuery.data, allCoursesQuery.isSuccess]);

  const favoriteIds = favoriteCoursesQuery.data
    ? favoriteCoursesQuery.data.map((course) => course.id)
    : null;

  const toggleFavoriteMutation = useMutation({
    mutationFn: async ({ course, nextFavorite }: ToggleFavoriteVariables) => {
      const client = createCanvasClient(token);
      const updated = nextFavorite
        ? await client.addFavoriteCourse(course.id)
        : await client.removeFavoriteCourse(course.id);
      await setCourseFavoriteStatus(course, nextFavorite);
      return updated;
    },
    onMutate: async ({ course, nextFavorite }) => {
      await queryClient.cancelQueries({ queryKey: canvasQueryKeys.favoriteCourses(token) });
      await queryClient.cancelQueries({ queryKey: canvasQueryKeys.allCourses(token) });

      const previousFavorites = queryClient.getQueryData<CanvasCourse[]>(
        canvasQueryKeys.favoriteCourses(token),
      );
      const previousAllCourses = queryClient.getQueryData<CanvasCourse[]>(
        canvasQueryKeys.allCourses(token),
      );

      queryClient.setQueryData<CanvasCourse[]>(
        canvasQueryKeys.favoriteCourses(token),
        (current = []) => {
          if (nextFavorite) {
            if (current.some((item) => item.id === course.id)) {
              return current;
            }
            return [...current, { ...course, is_favorite: true }];
          }
          return current.filter((item) => item.id !== course.id);
        },
      );

      queryClient.setQueryData<CanvasCourse[]>(canvasQueryKeys.allCourses(token), (current = []) =>
        current.map((item) =>
          item.id === course.id ? { ...item, is_favorite: nextFavorite } : item,
        ),
      );

      return { previousFavorites, previousAllCourses };
    },
    onError: (_error, _variables, context) => {
      if (context?.previousFavorites !== undefined) {
        queryClient.setQueryData(canvasQueryKeys.favoriteCourses(token), context.previousFavorites);
      }
      if (context?.previousAllCourses !== undefined) {
        queryClient.setQueryData(canvasQueryKeys.allCourses(token), context.previousAllCourses);
      }
      toast.error("No se pudo actualizar favoritos en Módulo 7. Intenta de nuevo.");
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: canvasQueryKeys.favoriteCourses(token) });
      void queryClient.invalidateQueries({ queryKey: canvasQueryKeys.favoriteAssignments(token) });
    },
  });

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
    await revalidateQueriesAndWait(queryClient, [
      canvasQueryKeys.allCourses(token),
      canvasQueryKeys.favoriteCourses(token),
      canvasQueryKeys.userColors(token),
    ]);
  }, [queryClient, token]);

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
