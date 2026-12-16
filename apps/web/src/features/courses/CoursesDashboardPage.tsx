import { reorder } from "@atlaskit/pragmatic-drag-and-drop/reorder";
import { useCallback, useEffect, useState } from "react";
import { getNavigatorOnline } from "../../lib/platform/connectivity.ts";
import { getPendingDashboardPositions } from "../../lib/sync/db.ts";
import { usePat } from "../../lib/auth/canvasSession.ts";
import { useCoursesViewPreference } from "../../lib/ui/preferences/preferencesStore.ts";
import { toast } from "../../lib/ui/toast/toastStore.ts";
import { useFavoriteCourses, useUserColors } from "../../lib/canvas/canvasService.ts";
import {
  invalidateFavoriteCourses,
  revalidateAllCourses,
  revalidateFavoriteCoursesAndColors,
  useReorderCoursesMutation,
} from "./coursesService.ts";
import { EmptyState } from "../../component/EmptyState.tsx";
import { LoadingState } from "../../component/LoadingState.tsx";
import { PullToRefresh } from "../../component/PullToRefresh.tsx";
import { AllCoursesList } from "./component/AllCoursesList.tsx";
import { CourseBlockCard } from "./component/CourseBlockCard.tsx";
import { CourseListRow } from "./component/CourseListRow.tsx";
import { CourseTabCard } from "./component/CourseTabCard.tsx";
import { DraggableCourseItem } from "./component/DraggableCourseItem.tsx";
import { resolveCourseColor } from "../../lib/domain/courseVisuals.ts";
import { useLongPressDragReorder } from "./useLongPressDragReorder.ts";

type CourseFilter = "all" | "favorites";

const COURSE_FILTER_OPTIONS: ReadonlyArray<{ value: CourseFilter; label: string }> = [
  { value: "all", label: "Todos" },
  { value: "favorites", label: "Favoritos" },
];

export function CoursesDashboardPage() {
  const token = usePat() ?? "";
  const [courseFilter, setCourseFilter] = useState<CourseFilter>("favorites");
  const viewMode = useCoursesViewPreference();
  const favoritesQuery = useFavoriteCourses(token);
  const colorsQuery = useUserColors(token);
  const customColors = colorsQuery.data?.custom_colors;

  const reorderMutation = useReorderCoursesMutation(token);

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
          void invalidateFavoriteCourses(token);
        }
      });
    };
    window.addEventListener("online", handleOnline);
    return () => {
      window.removeEventListener("online", handleOnline);
    };
  }, [token]);

  const courses = favoritesQuery.data ?? [];
  const canReorder = courseFilter === "favorites" && courses.length > 1;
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
    if (courseFilter === "all") {
      await revalidateAllCourses(token);
      return;
    }
    await revalidateFavoriteCoursesAndColors(token);
  }, [courseFilter, token]);

  return (
    <PullToRefresh onRefresh={handleRefresh} disabled={activeDragId !== null}>
      <section className="space-y-4">
        <div
          role="group"
          aria-label="Filtrar materias"
          className="flex flex-wrap items-center gap-2"
        >
          {COURSE_FILTER_OPTIONS.map((option) => {
            const isActive = courseFilter === option.value;
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={isActive}
                onClick={() => {
                  setCourseFilter(option.value);
                }}
                className={`inline-flex items-center justify-center rounded-full border px-3.5 py-1.5 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-secondary)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--surface-bg)] ${
                  isActive
                    ? "border-[var(--brand-secondary-border)] bg-[var(--brand-secondary-soft)] text-[var(--brand-secondary)]"
                    : "border-[var(--surface-border)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:border-[var(--brand-secondary)]/50 hover:text-[var(--text-primary)]"
                }`}
              >
                {option.label}
              </button>
            );
          })}
        </div>

        {courseFilter === "all" ? (
          <AllCoursesList token={token} customColors={customColors} />
        ) : favoritesQuery.isPending ? (
          <LoadingState label="Cargando materias favoritas..." />
        ) : favoritesQuery.isError ? (
          <EmptyState
            title="No se pudieron cargar tus materias"
            description="Verifica tu conexión o vuelve a intentar en unos segundos."
          />
        ) : courses.length === 0 ? (
          <EmptyState
            title="Aún no tienes materias favoritas"
            description="Explora «Todos» para seleccionar los cursos de tu semestre actual."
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
        ) : viewMode === "tabs" ? (
          <ul
            data-testid="courses-tabs-view"
            className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4"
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
                <CourseTabCard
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
