import {
  convertScoreStatisticsToBase20,
  formatBase20,
  toBase20,
  type AssignmentFieldDiff,
} from "@modulo7/shared";
import { useQuery } from "@tanstack/react-query";
import { favoriteAssignmentsQueryOptions } from "../../lib/canvas/queries.ts";
import { usePat } from "../../lib/storage/preferences.ts";
import { Card } from "../../ui/Card.tsx";
import { EmptyState } from "../../ui/EmptyState.tsx";

function formatDiffDate(value: string | number | null): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    return "Sin fecha";
  }
  const parsed = Date.parse(value);
  if (Number.isNaN(parsed)) {
    return value;
  }
  return (Reflect.construct(Date, [parsed]) as Date).toLocaleString("es-VE");
}

function formatDiffChangeLine(change: AssignmentFieldDiff): string {
  if (change.field === "due_at") {
    return `Fecha límite: ${formatDiffDate(change.previousValue)} → ${formatDiffDate(change.currentValue)}`;
  }
  if (change.field === "points_possible") {
    const prev = change.previousValue ?? "Sin puntaje";
    const curr = change.currentValue ?? "Sin puntaje";
    return `Puntaje: ${prev} → ${curr}`;
  }
  return "Instrucciones actualizadas";
}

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

  const diffItems = assignmentsQuery.data?.diffs ?? [];
  const courseNameById = assignmentsQuery.data?.courseNameById ?? {};
  const hasContent = gradedItems.length > 0 || diffItems.length > 0;

  return (
    <section className="space-y-4">
      {assignmentsQuery.isPending ? (
        <p className="text-sm text-[var(--text-secondary)]">Cargando novedades...</p>
      ) : !hasContent ? (
        <EmptyState
          title="Sin calificaciones publicadas"
          description="Las notas publicadas de tus materias favoritas aparecerán aquí en escala base 20."
        />
      ) : (
        <div className="space-y-4">
          {diffItems.length > 0 ? (
            <ul className="space-y-3">
              {diffItems.map((diff) => {
                const courseName = courseNameById[diff.courseId] ?? `Curso ${diff.courseId}`;
                return (
                  <li key={diff.id}>
                    <Card className="space-y-2 border-[var(--brand-secondary-border)]">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-semibold text-[var(--text-primary)]">
                            {diff.assignmentName}
                          </p>
                          <p className="text-xs text-[var(--text-secondary)]">{courseName}</p>
                        </div>
                        <span className="shrink-0 rounded-lg border border-[var(--brand-secondary-border)] bg-[var(--brand-secondary-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--brand-secondary)]">
                          Cambio en tarea
                        </span>
                      </div>
                      <ul className="space-y-1 text-xs text-[var(--text-secondary)]">
                        {diff.changes.map((change) => (
                          <li key={change.field}>{formatDiffChangeLine(change)}</li>
                        ))}
                      </ul>
                    </Card>
                  </li>
                );
              })}
            </ul>
          ) : null}

          {gradedItems.length > 0 ? (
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
          ) : null}
        </div>
      )}
    </section>
  );
}
