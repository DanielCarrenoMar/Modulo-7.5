import { formatBase20, toBase20, type AssignmentFieldDiff } from "@modulo7/shared";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "react-router";
import {
  assignmentDiffsByAssignmentQueryOptions,
  courseAssignmentsQueryOptions,
} from "../../lib/canvas/queries.ts";
import { usePat } from "../../lib/storage/preferences.ts";
import { BackLink } from "../../ui/BackLink.tsx";
import { Card } from "../../ui/Card.tsx";
import { EmptyState } from "../../ui/EmptyState.tsx";
import { ExternalRedirectCard } from "./component/ExternalRedirectCard.tsx";
import { SanitizedHtml } from "./component/SanitizedHtml.tsx";

function formatChangeText(change: AssignmentFieldDiff): string {
  if (change.field === "due_at") {
    const prev =
      typeof change.previousValue === "string"
        ? (Reflect.construct(Date, [change.previousValue]) as Date).toLocaleString("es-VE")
        : "Sin fecha";
    const curr =
      typeof change.currentValue === "string"
        ? (Reflect.construct(Date, [change.currentValue]) as Date).toLocaleString("es-VE")
        : "Sin fecha";
    return `Fecha límite: ${prev} → ${curr}`;
  }
  if (change.field === "points_possible") {
    return `Puntaje: ${change.previousValue ?? "Sin puntaje"} → ${change.currentValue ?? "Sin puntaje"}`;
  }
  return "Instrucciones actualizadas";
}

export function AssignmentDetailView() {
  const token = usePat() ?? "";
  const params = useParams();
  const courseId = Number(params.courseId);
  const assignmentId = Number(params.assignmentId);

  const assignmentsQuery = useQuery(courseAssignmentsQueryOptions(token, courseId));
  const diffsQuery = useQuery({
    ...assignmentDiffsByAssignmentQueryOptions(courseId, assignmentId),
    enabled:
      assignmentsQuery.isFetched && Number.isFinite(courseId) && Number.isFinite(assignmentId),
  });

  const assignment = assignmentsQuery.data?.find((item) => item.id === assignmentId);
  const diffs = diffsQuery.data ?? [];

  const base20Score = assignment
    ? toBase20(assignment.submission?.score, assignment.points_possible)
    : null;

  return (
    <section className="space-y-4">
      <BackLink to={`/courses/${courseId}`} label="Volver al curso" />

      {assignmentsQuery.isPending ? (
        <p className="text-sm text-[var(--text-secondary)]">Cargando detalle de la tarea...</p>
      ) : !assignment ? (
        <EmptyState title="No se encontró esta tarea" />
      ) : (
        <div className="space-y-4">
          <Card className="space-y-3">
            <h2 className="text-lg font-semibold text-[var(--text-primary)]">{assignment.name}</h2>
            <div className="flex flex-wrap gap-3 text-xs text-[var(--text-secondary)]">
              <span>Calificación: {formatBase20(base20Score)}</span>
              {assignment.due_at ? (
                <span>
                  Fecha límite:{" "}
                  {(Reflect.construct(Date, [assignment.due_at]) as Date).toLocaleString("es-VE")}
                </span>
              ) : null}
            </div>
            {assignment.description ? <SanitizedHtml html={assignment.description} /> : null}
          </Card>

          {diffs.length > 0 ? (
            <Card className="space-y-2.5">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Historial de cambios
              </h3>
              <ul className="space-y-2 text-xs text-[var(--text-secondary)]">
                {diffs.map((diff) => (
                  <li key={diff.id} className="space-y-1">
                    {diff.changes.map((change) => (
                      <p key={change.field}>{formatChangeText(change)}</p>
                    ))}
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}

          <ExternalRedirectCard
            title="Entregar en Módulo 7"
            description="Las entregas de tareas y exámenes supervisados se realizan directamente en la plataforma oficial de la UCAB."
            url={assignment.html_url}
            actionLabel="Abrir entrega en Módulo 7"
          />
        </div>
      )}
    </section>
  );
}
