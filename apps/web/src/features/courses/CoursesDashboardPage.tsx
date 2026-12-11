import { reorder } from "@atlaskit/pragmatic-drag-and-drop/reorder";
import type { CanvasCourse } from "@modulo7/shared";
import { Star } from "@phosphor-icons/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect } from "react";
import { useNavigate } from "react-router";
import { createCanvasClient } from "../../lib/canvas/client.ts";
import {
  canvasQueryKeys,
  favoriteCoursesQueryOptions,
  revalidateQueriesAndWait,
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
import { toast } from "../../lib/toast/toastStore.ts";
import { EmptyState } from "../../component/EmptyState.tsx";
import { LoadingState } from "../../component/LoadingState.tsx";
import { PullToRefresh } from "../../component/PullToRefresh.tsx";
import { CourseBlockCard } from "./component/CourseBlockCard.tsx";
import { CourseListRow } from "./component/CourseListRow.tsx";
import { DraggableCourseItem } from "./component/DraggableCourseItem.tsx";
import { resolveCourseColor } from "./courseVisuals.ts";
import { useLongPressDragReorder } from "./useLongPressDragReorder.ts";

export function CoursesDashboardPage() {
  const token = usePat() ?? "";
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const viewMode = useCoursesViewPreference();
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

  const handleReorderById = useCallback(
    (sourceId: number, targetId: number) => {
      const currentCourses = favoritesQuery.data;
      if (!currentCourses || sourceId === targetId) {
        return;
      }
      const startIndex = currentCourses.findIndex((course) => course.id === sourceId);
      const finishIndex = currentCourses.findIndex((course) => course.id === targetId);
      handleReorder(startIndex, finishIndex);
    },
    [favoritesQuery.data, handleReorder],
  );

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
  const {
    activeDragId,
    dragOverId,
    dragOffset,
    registerItem,
    handlePointerDown,
    handleClickCapture,
    handleContextMenu,
  } = useLongPressDragReorder({
    enabled: canReorder,
    onReorderById: handleReorderById,
  });

  const handleRefresh = useCallback(async () => {
    if (!token) {
      return;
    }
    if (!getNavigatorOnline()) {
      toast.info("Sin conexión. Mostrando materias guardadas.");
      return;
    }
    await revalidateQueriesAndWait(queryClient, [
      canvasQueryKeys.favoriteCourses(token),
      canvasQueryKeys.userColors(token),
    ]);
  }, [queryClient, token]);

  return (
    <PullToRefresh onRefresh={handleRefresh} disabled={activeDragId !== null}>
      <section className="space-y-4">
        <div className="flex justify-end gap-2">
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
          <LoadingState label="Cargando materias favoritas..." />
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
            {courses.map((course) => (
              <DraggableCourseItem
                key={course.id}
                courseId={course.id}
                canReorder={canReorder}
                isDragging={activeDragId === course.id}
                isDraggedOver={dragOverId === course.id}
                dragOffset={activeDragId === course.id ? dragOffset : null}
                registerItem={registerItem}
                onPointerDown={handlePointerDown}
                onClickCapture={handleClickCapture}
                onContextMenu={handleContextMenu}
              >
                <CourseListRow
                  course={course}
                  color={resolveCourseColor(course.id, customColors)}
                />
              </DraggableCourseItem>
            ))}
          </ul>
        ) : (
          <ul
            data-testid="courses-blocks-view"
            className="-mx-4 grid grid-cols-2 gap-0 sm:grid-cols-3 md:mx-0 lg:grid-cols-3 xl:grid-cols-4"
          >
            {courses.map((course) => (
              <DraggableCourseItem
                key={course.id}
                courseId={course.id}
                canReorder={canReorder}
                isDragging={activeDragId === course.id}
                isDraggedOver={dragOverId === course.id}
                dragOffset={activeDragId === course.id ? dragOffset : null}
                registerItem={registerItem}
                onPointerDown={handlePointerDown}
                onClickCapture={handleClickCapture}
                onContextMenu={handleContextMenu}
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
    </PullToRefresh>
  );
}
