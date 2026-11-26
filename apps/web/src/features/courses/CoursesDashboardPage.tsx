import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router";
import { favoriteCoursesQueryOptions } from "../../lib/canvas/queries.ts";
import { usePat } from "../../lib/storage/preferences.ts";
import { Card } from "../../ui/Card.tsx";
import { EmptyState } from "../../ui/EmptyState.tsx";

export function CoursesDashboardPage() {
  const token = usePat() ?? "";
  const navigate = useNavigate();
  const favoritesQuery = useQuery(favoriteCoursesQueryOptions(token));

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-[var(--text-primary)]">Mis materias</h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Cursos marcados como favoritos en Módulo 7
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            void navigate("/courses/all");
          }}
          className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface-card)] px-3 py-1.5 text-xs font-medium text-sky-600 hover:bg-slate-50 dark:text-sky-400 dark:hover:bg-zinc-900"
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
      ) : (
        <ul className="space-y-3">
          {favoritesQuery.data.map((course) => (
            <li key={course.id}>
              <Link to={`/courses/${course.id}`} className="block">
                <Card className="transition hover:border-sky-400 dark:hover:border-sky-700">
                  <p className="text-sm font-semibold text-[var(--text-primary)]">{course.name}</p>
                  <div className="mt-1 flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                    <span>{course.course_code}</span>
                    {course.term?.name ? <span>• {course.term.name}</span> : null}
                  </div>
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
