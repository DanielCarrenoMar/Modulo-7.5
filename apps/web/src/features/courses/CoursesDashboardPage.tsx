import { Star } from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { favoriteCoursesQueryOptions, userColorsQueryOptions } from "../../lib/canvas/queries.ts";
import { useCoursesViewPreference, usePat } from "../../lib/storage/preferences.ts";
import { EmptyState } from "../../ui/EmptyState.tsx";
import { CourseBlockCard } from "./component/CourseBlockCard.tsx";
import { CourseListRow } from "./component/CourseListRow.tsx";
import { resolveCourseColor } from "./courseVisuals.ts";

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
      ) : favoritesQuery.data.length === 0 ? (
        <EmptyState
          title="Aún no tienes materias favoritas"
          description="Explora «Todas las materias» para seleccionar los cursos de tu semestre actual."
        />
      ) : viewMode === "list" ? (
        <ul
          data-testid="courses-list-view"
          className="space-y-3 md:grid md:grid-cols-2 md:gap-3 md:space-y-0 xl:grid-cols-3"
        >
          {favoritesQuery.data.map((course) => (
            <li key={course.id}>
              <CourseListRow course={course} color={resolveCourseColor(course.id, customColors)} />
            </li>
          ))}
        </ul>
      ) : (
        <ul
          data-testid="courses-blocks-view"
          className="-mx-4 grid grid-cols-2 gap-0 sm:grid-cols-3 md:mx-0 lg:grid-cols-3 xl:grid-cols-4"
        >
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
