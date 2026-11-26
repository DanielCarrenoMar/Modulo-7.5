import { convertScoreStatisticsToBase20, formatBase20, toBase20 } from "@modulo7/shared";
import { useQuery } from "@tanstack/react-query";
import { favoriteAssignmentsQueryOptions } from "../../lib/canvas/queries.ts";
import { usePat } from "../../lib/storage/preferences.ts";
import { Card } from "../../ui/Card.tsx";
import { EmptyState } from "../../ui/EmptyState.tsx";

export function ActivityFeedPage() {
  const token = usePat() ?? "";
  const assignmentsQuery = useQuery(favoriteAssignmentsQueryOptions(token));

  const gradedItems = (assignmentsQuery.data?.assignments ?? [])
    .filter(
      (assignment) =>
        assignment.submission?.workflow_state === "graded" || assignment.submission?.score != null,
    )
    .sort((left, right) => {
      const leftTime = Date.parse(left.submission?.graded_at ?? left.updated_at);
      const rightTime = Date.parse(right.submission?.graded_at ?? right.updated_at);
      return (Number.isNaN(rightTime) ? 0 : rightTime) - (Number.isNaN(leftTime) ? 0 : leftTime);
    });

  const courseNameById = assignmentsQuery.data?.courseNameById ?? {};

  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-[var(--text-primary)]">Novedades</h2>
        <p className="text-xs text-[var(--text-secondary)]">
          Calificaciones recientes convertidas a escala base 20
        </p>
      </div>

      {assignmentsQuery.isPending ? (
        <p className="text-sm text-[var(--text-secondary)]">Cargando novedades...</p>
      ) : gradedItems.length === 0 ? (
        <EmptyState
          title="Sin calificaciones publicadas"
          description="Las notas publicadas de tus materias favoritas aparecerán aquí en escala base 20."
        />
      ) : (
        <ul className="space-y-3">
          {gradedItems.map((assignment) => {
            const base20 = toBase20(assignment.submission?.score, assignment.points_possible);
            const stats = convertScoreStatisticsToBase20(
              assignment.score_statistics,
              assignment.points_possible,
            );
            const courseName =
              courseNameById[assignment.course_id] ?? `Curso ${assignment.course_id}`;

            return (
              <li key={assignment.id}>
                <Card className="space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-[var(--text-primary)]">
                        {assignment.name}
                      </p>
                      <p className="text-xs text-[var(--text-secondary)]">{courseName}</p>
                    </div>
                    <span className="shrink-0 rounded-xl border border-[var(--brand-secondary-border)] bg-[var(--brand-secondary-soft)] px-2.5 py-1 text-xs font-bold text-[var(--brand-secondary)]">
                      {formatBase20(base20)}
                    </span>
                  </div>

                  {stats ? (
                    <div className="grid grid-cols-3 gap-2 rounded-xl bg-[var(--surface-elevated)] p-2.5 text-center text-xs">
                      <div>
                        <p className="text-[var(--text-secondary)]">Mínima</p>
                        <p className="font-semibold text-[var(--text-primary)]">
                          {stats.min.toFixed(2)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[var(--text-secondary)]">Promedio</p>
                        <p className="font-semibold text-[var(--text-primary)]">
                          {stats.mean.toFixed(2)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[var(--text-secondary)]">Máxima</p>
                        <p className="font-semibold text-[var(--text-primary)]">
                          {stats.max.toFixed(2)}
                        </p>
                      </div>
                    </div>
                  ) : null}
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
