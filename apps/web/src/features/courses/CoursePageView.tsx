import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router";
import { coursePageQueryOptions } from "../../lib/canvas/queries.ts";
import { usePat } from "../../lib/storage/preferences.ts";
import { Card } from "../../ui/Card.tsx";
import { EmptyState } from "../../ui/EmptyState.tsx";
import { SanitizedHtml } from "../../ui/SanitizedHtml.tsx";

export function CoursePageView() {
  const token = usePat() ?? "";
  const params = useParams();
  const courseId = Number(params.courseId);
  const pageUrl = params.pageUrl ?? "";

  const pageQuery = useQuery(coursePageQueryOptions(token, courseId, pageUrl));

  return (
    <section className="space-y-4">
      <Link
        to={`/courses/${courseId}`}
        className="inline-block text-xs font-medium text-[var(--brand-secondary)] hover:underline"
      >
        ← Volver al curso
      </Link>

      {pageQuery.isPending ? (
        <p className="text-sm text-[var(--text-secondary)]">Cargando página...</p>
      ) : pageQuery.isError || !pageQuery.data ? (
        <EmptyState title="No se pudo cargar esta página" />
      ) : (
        <Card className="space-y-3">
          <h2 className="text-lg font-semibold text-[var(--text-primary)]">
            {pageQuery.data.title}
          </h2>
          <SanitizedHtml html={pageQuery.data.body} />
        </Card>
      )}
    </section>
  );
}
