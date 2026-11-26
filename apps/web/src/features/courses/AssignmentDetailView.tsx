import { formatBase20, toBase20 } from "@modulo7/shared";
import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router";
import { courseAssignmentsQueryOptions } from "../../lib/canvas/queries.ts";
import { usePat } from "../../lib/storage/preferences.ts";
import { Card } from "../../ui/Card.tsx";
import { EmptyState } from "../../ui/EmptyState.tsx";
import { ExternalRedirectCard } from "../../ui/ExternalRedirectCard.tsx";
import { SanitizedHtml } from "../../ui/SanitizedHtml.tsx";

export function AssignmentDetailView() {
  const token = usePat() ?? "";
  const params = useParams();
  const courseId = Number(params.courseId);
  const assignmentId = Number(params.assignmentId);

  const assignmentsQuery = useQuery(courseAssignmentsQueryOptions(token, courseId));
  const assignment = assignmentsQuery.data?.find((item) => item.id === assignmentId);

  const base20Score = assignment
    ? toBase20(assignment.submission?.score, assignment.points_possible)
    : null;

  return (
    <section className="space-y-4">
      <Link
        to={`/courses/${courseId}`}
        className="inline-block text-xs font-medium text-[var(--brand-secondary)] hover:underline"
      >
        ← Volver al curso
      </Link>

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
