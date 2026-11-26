import type { CanvasCourse } from "@modulo7/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { createCanvasClient } from "../../lib/canvas/client.ts";
import {
  allCoursesQueryOptions,
  canvasQueryKeys,
  favoriteCoursesQueryOptions,
} from "../../lib/canvas/queries.ts";
import { usePat } from "../../lib/storage/preferences.ts";
import { Card } from "../../ui/Card.tsx";
import { EmptyState } from "../../ui/EmptyState.tsx";

interface ToggleFavoriteVariables {
  course: CanvasCourse;
  nextFavorite: boolean;
}

export function AllCoursesPage() {
  const token = usePat() ?? "";
  const queryClient = useQueryClient();
  const [syncError, setSyncError] = useState<string | null>(null);

  const allCoursesQuery = useQuery(allCoursesQueryOptions(token));
  const favoriteCoursesQuery = useQuery(favoriteCoursesQueryOptions(token));

  const favoriteIds = favoriteCoursesQuery.data
    ? favoriteCoursesQuery.data.map((course) => course.id)
    : null;

  const toggleFavoriteMutation = useMutation({
    mutationFn: async ({ course, nextFavorite }: ToggleFavoriteVariables) => {
      const client = createCanvasClient(token);
      if (nextFavorite) {
        return client.addFavoriteCourse(course.id);
      }
      return client.removeFavoriteCourse(course.id);
    },
    onMutate: async ({ course, nextFavorite }) => {
      setSyncError(null);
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
      setSyncError("No se pudo actualizar favoritos en Módulo 7. Intenta de nuevo.");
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

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-[var(--text-primary)]">Todas las materias</h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Activa o desactiva la estrella para sincronizar tus cursos con Canvas
          </p>
        </div>
        <Link
          to="/"
          className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface-card)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:border-[var(--brand-secondary)] hover:text-[var(--text-primary)]"
        >
          Volver
        </Link>
      </div>

      {syncError ? (
        <p
          role="alert"
          className="rounded-xl border border-[var(--danger-border)] bg-[var(--danger-soft)] px-3 py-2 text-xs font-medium text-[var(--danger)]"
        >
          {syncError}
        </p>
      ) : null}

      {allCoursesQuery.isPending ? (
        <p className="text-sm text-[var(--text-secondary)]">Cargando listado de materias...</p>
      ) : allCoursesQuery.isError ? (
        <EmptyState title="No se pudo cargar el listado de materias" />
      ) : allCoursesQuery.data.length === 0 ? (
        <EmptyState title="No hay materias activas registradas" />
      ) : (
        <ul className="space-y-3">
          {allCoursesQuery.data.map((course) => {
            const favorite = isCourseFavorite(course);
            return (
              <li key={course.id}>
                <Card className="flex items-center justify-between gap-3">
                  <Link to={`/courses/${course.id}`} className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
                      {course.name}
                    </p>
                    <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                      {course.course_code}
                      {course.term?.name ? ` • ${course.term.name}` : ""}
                    </p>
                  </Link>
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
                    className={`shrink-0 rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                      favorite
                        ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]"
                        : "border-[var(--surface-border)] bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:border-[var(--brand-secondary)]"
                    }`}
                  >
                    {favorite ? "★" : "☆"}
                  </button>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
