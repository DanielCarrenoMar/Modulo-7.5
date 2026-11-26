import { formatBase20, toBase20 } from "@modulo7/shared";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router";
import {
  allCoursesQueryOptions,
  favoriteAssignmentsQueryOptions,
} from "../../lib/canvas/queries.ts";
import { usePat } from "../../lib/storage/preferences.ts";
import { Card } from "../../ui/Card.tsx";
import { EmptyState } from "../../ui/EmptyState.tsx";

function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

export function SearchPage() {
  const token = usePat() ?? "";
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const location = useLocation();

  useEffect(() => {
    const input = inputRef.current;
    if (!input) {
      return;
    }
    input.focus();
    input.select();
  }, [location.key]);

  const allCoursesQuery = useQuery(allCoursesQueryOptions(token));
  const favoriteAssignmentsQuery = useQuery(favoriteAssignmentsQueryOptions(token));

  const trimmedQuery = query.trim();
  const normalizedQuery = normalizeText(trimmedQuery);

  const courses = allCoursesQuery.data ?? [];
  const assignments = favoriteAssignmentsQuery.data?.assignments ?? [];
  const courseNameById = favoriteAssignmentsQuery.data?.courseNameById ?? {};

  const matchingCourses = normalizedQuery
    ? courses.filter((course) => {
        const haystack = normalizeText(
          `${course.name} ${course.course_code ?? ""} ${course.term?.name ?? ""}`,
        );
        return haystack.includes(normalizedQuery);
      })
    : [];

  const matchingAssignments = normalizedQuery
    ? assignments.filter((assignment) => {
        const courseName = courseNameById[assignment.course_id] ?? "";
        const haystack = normalizeText(`${assignment.name} ${courseName}`);
        return haystack.includes(normalizedQuery);
      })
    : [];

  const isLoading = allCoursesQuery.isPending || favoriteAssignmentsQuery.isPending;
  const totalResults = matchingCourses.length + matchingAssignments.length;

  return (
    <section className="space-y-4">
      <div className="relative">
        <label htmlFor="global-search-input" className="sr-only">
          Búsqueda general
        </label>
        <input
          ref={inputRef}
          id="global-search-input"
          type="search"
          autoFocus
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
          }}
          placeholder="Buscar materias, tareas o entregas..."
          className="w-full rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--brand-primary)] focus:ring-2 focus:ring-[var(--brand-primary)]/20 focus:outline-none"
        />
      </div>

      {!trimmedQuery ? (
        <EmptyState
          title="Búsqueda general"
          description="Escribe el nombre o código de una materia, o el título de una tarea para encontrarlo rápidamente."
        />
      ) : isLoading && totalResults === 0 ? (
        <p className="text-sm text-[var(--text-secondary)]">Buscando...</p>
      ) : totalResults === 0 ? (
        <EmptyState
          title="Sin resultados"
          description={`No encontramos materias ni tareas que coincidan con «${trimmedQuery}».`}
        />
      ) : (
        <div className="space-y-5">
          {matchingCourses.length > 0 ? (
            <div className="space-y-2.5">
              <h2 className="text-xs font-semibold tracking-wide text-[var(--text-secondary)] uppercase">
                Materias ({matchingCourses.length})
              </h2>
              <ul className="space-y-3">
                {matchingCourses.map((course) => (
                  <li key={course.id}>
                    <Link to={`/courses/${course.id}`} className="block">
                      <Card className="transition hover:border-[var(--brand-secondary)]">
                        <p className="text-sm font-semibold text-[var(--text-primary)]">
                          {course.name}
                        </p>
                        <div className="mt-1 flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                          <span>{course.course_code}</span>
                          {course.term?.name ? <span>• {course.term.name}</span> : null}
                        </div>
                      </Card>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {matchingAssignments.length > 0 ? (
            <div className="space-y-2.5">
              <h2 className="text-xs font-semibold tracking-wide text-[var(--text-secondary)] uppercase">
                Tareas y entregas ({matchingAssignments.length})
              </h2>
              <ul className="space-y-3">
                {matchingAssignments.map((assignment) => {
                  const courseName =
                    courseNameById[assignment.course_id] ?? `Curso ${assignment.course_id}`;
                  const base20 = toBase20(assignment.submission?.score, assignment.points_possible);

                  return (
                    <li key={assignment.id}>
                      <Link
                        to={`/courses/${assignment.course_id}/assignments/${assignment.id}`}
                        className="block"
                      >
                        <Card className="transition hover:border-[var(--brand-secondary)]">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-[var(--text-primary)]">
                                {assignment.name}
                              </p>
                              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                                {courseName}
                              </p>
                            </div>
                            {base20 !== null ? (
                              <span className="shrink-0 rounded-xl border border-[var(--brand-secondary-border)] bg-[var(--brand-secondary-soft)] px-2.5 py-1 text-xs font-bold text-[var(--brand-secondary)]">
                                {formatBase20(base20)}
                              </span>
                            ) : null}
                          </div>
                        </Card>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}
