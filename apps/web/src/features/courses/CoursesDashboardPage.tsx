import { monitorForElements } from "@atlaskit/pragmatic-drag-and-drop/element/adapter";
import { reorder } from "@atlaskit/pragmatic-drag-and-drop/reorder";
import type { CanvasCourse } from "@modulo7/shared";
import { ArrowsDownUp, Star } from "@phosphor-icons/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { createCanvasClient } from "../../lib/canvas/client.ts";
import {
  canvasQueryKeys,
  favoriteCoursesQueryOptions,
  userColorsQueryOptions,
} from "../../lib/canvas/queries.ts";
import { getNavigatorOnline } from "../../lib/pwa/connectivity.ts";
import {
  buildDashboardPositionsMap,
  clearPendingDashboardPositions,
  getPendingDashboardPositions,
  saveFavoriteCourses,
  savePendingDashboardPositions,
} from "../../lib/storage/db.ts";
import { useCoursesViewPreference, usePat } from "../../lib/storage/preferences.ts";
import { EmptyState } from "../../ui/EmptyState.tsx";
import { CourseBlockCard } from "./component/CourseBlockCard.tsx";
import { CourseListRow } from "./component/CourseListRow.tsx";
import { COURSE_DND_TYPE, DraggableCourseItem } from "./component/DraggableCourseItem.tsx";
import { resolveCourseColor } from "./courseVisuals.ts";

export function CoursesDashboardPage() {
  const token = usePat() ?? "";
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const viewMode = useCoursesViewPreference();
  const [isReorderMode, setIsReorderMode] = useState(false);
  const favoritesQuery = useQuery(favoriteCoursesQueryOptions(token));
  const colorsQuery = useQuery(userColorsQueryOptions(token));
  const customColors = colorsQuery.data?.custom_colors;

  const reorderMutation = useMutation({
    mutationFn: async (reorderedCourses: CanvasCourse[]) => {
      const positions = buildDashboardPositionsMap(reorderedCourses);
      if (!getNavigatorOnline()) {
        return { synced: false };
      }
      await createCanvasClient(token).updateDashboardPositions(positions);
      await clearPendingDashboardPositions();
      return { synced: true };
    },
    onMutate: async (reorderedCourses) => {
      await queryClient.cancelQueries({ queryKey: canvasQueryKeys.favoriteCourses(token) });
      queryClient.setQueryData<CanvasCourse[]>(
        canvasQueryKeys.favoriteCourses(token),
        reorderedCourses,
      );
      const positions = buildDashboardPositionsMap(reorderedCourses);
      await Promise.all([
        saveFavoriteCourses(reorderedCourses),
        savePendingDashboardPositions(positions),
      ]);
    },
  });

  const handleReorder = useCallback(
    (startIndex: number, finishIndex: number) => {
      const currentCourses = favoritesQuery.data;
      if (!currentCourses || startIndex === finishIndex) {
        return;
      }
      if (
        startIndex < 0 ||
        finishIndex < 0 ||
        startIndex >= currentCourses.length ||
        finishIndex >= currentCourses.length
      ) {
        return;
      }
      const reordered = reorder({
        list: currentCourses,
        startIndex,
        finishIndex,
      });
      reorderMutation.mutate(reordered);
    },
    [favoritesQuery.data, reorderMutation],
  );

  useEffect(() => {
    const currentCourses = favoritesQuery.data;
    if (!currentCourses || currentCourses.length < 2) {
      return;
    }

    return monitorForElements({
      canMonitor: ({ source }) => source.data.type === COURSE_DND_TYPE,
      onDrop: ({ source, location }) => {
        const target = location.current.dropTargets[0];
        if (!target) {
          return;
        }
        const sourceId = source.data.courseId;
        const targetId = target.data.courseId;
        if (typeof sourceId !== "number" || typeof targetId !== "number" || sourceId === targetId) {
          return;
        }
        const startIndex = currentCourses.findIndex((course) => course.id === sourceId);
        const finishIndex = currentCourses.findIndex((course) => course.id === targetId);
        handleReorder(startIndex, finishIndex);
      },
    });
  }, [favoritesQuery.data, handleReorder]);

  useEffect(() => {
    if (!token) {
      return;
    }
    const handleOnline = () => {
      void getPendingDashboardPositions().then((pending) => {
        if (pending) {
          void queryClient.invalidateQueries({ queryKey: canvasQueryKeys.favoriteCourses(token) });
        }
      });
    };
    window.addEventListener("online", handleOnline);
    return () => {
      window.removeEventListener("online", handleOnline);
    };
  }, [queryClient, token]);

  const courses = favoritesQuery.data ?? [];
  const canReorder = courses.length > 1;

  return (
    <section className="space-y-4">
      <div className="flex justify-end gap-2">
        {canReorder ? (
          <button
            type="button"
            aria-pressed={isReorderMode}
            onClick={() => setIsReorderMode((prev) => !prev)}
            aria-label={isReorderMode ? "Terminar de ordenar materias" : "Ordenar materias"}
            title={isReorderMode ? "Terminar de ordenar materias" : "Ordenar materias"}
            className={`inline-flex items-center justify-center rounded-xl border p-2 transition ${
              isReorderMode
                ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]"
                : "border-[var(--surface-border)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:border-[var(--brand-secondary)] hover:bg-[var(--surface-elevated)] hover:text-[var(--brand-secondary)]"
            }`}
          >
            <ArrowsDownUp size={18} aria-hidden="true" />
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => {
            void navigate("/courses/all");
          }}
          aria-label="Todas las materias"
          title="Todas las materias"
          className="inline-flex items-center justify-center rounded-xl border border-[var(--surface-border)] bg-[var(--surface-card)] p-2 text-[var(--brand-secondary)] transition hover:border-[var(--brand-secondary)] hover:bg-[var(--surface-elevated)]"
        >
          <Star size={18} aria-hidden="true" />
        </button>
      </div>

      {favoritesQuery.isPending ? (
        <p className="text-sm text-[var(--text-secondary)]">Cargando materias favoritas...</p>
      ) : favoritesQuery.isError ? (
        <EmptyState
          title="No se pudieron cargar tus materias"
          description="Verifica tu conexión o vuelve a intentar en unos segundos."
        />
      ) : courses.length === 0 ? (
        <EmptyState
          title="Aún no tienes materias favoritas"
          description="Explora «Todas las materias» para seleccionar los cursos de tu semestre actual."
        />
      ) : viewMode === "list" ? (
        <ul
          data-testid="courses-list-view"
          className="space-y-3 md:grid md:grid-cols-2 md:gap-3 md:space-y-0 xl:grid-cols-3"
        >
          {courses.map((course, index) => (
            <DraggableCourseItem
              key={course.id}
              courseId={course.id}
              courseName={course.name}
              index={index}
              total={courses.length}
              canReorder={canReorder}
              isReorderMode={isReorderMode}
              onMove={handleReorder}
            >
              <CourseListRow course={course} color={resolveCourseColor(course.id, customColors)} />
            </DraggableCourseItem>
          ))}
        </ul>
      ) : (
        <ul
          data-testid="courses-blocks-view"
          className="-mx-4 grid grid-cols-2 gap-0 sm:grid-cols-3 md:mx-0 lg:grid-cols-3 xl:grid-cols-4"
        >
          {courses.map((course, index) => (
            <DraggableCourseItem
              key={course.id}
              courseId={course.id}
              courseName={course.name}
              index={index}
              total={courses.length}
              canReorder={canReorder}
              isReorderMode={isReorderMode}
              onMove={handleReorder}
            >
              <CourseBlockCard
                course={course}
                color={resolveCourseColor(course.id, customColors)}
              />
            </DraggableCourseItem>
          ))}
        </ul>
      )}
    </section>
  );
}
