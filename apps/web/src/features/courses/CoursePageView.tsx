import { useCallback } from "react";
import { useParams } from "react-router";
import { getNavigatorOnline } from "../../lib/platform/connectivity.ts";
import { usePat } from "../../lib/auth/canvasSession.ts";
import { toast } from "../../lib/ui/toast/toastStore.ts";
import { revalidateCoursePage, useCoursePage } from "./coursesService.ts";
import { PageLayout } from "../../app/layout/PageLayout.tsx";
import { Card } from "../../component/Card.tsx";
import { EmptyState } from "../../component/EmptyState.tsx";
import { LoadingState } from "../../component/LoadingState.tsx";
import { PullToRefresh } from "../../component/PullToRefresh.tsx";
import { SanitizedHtml } from "./component/SanitizedHtml.tsx";

export function CoursePageView() {
  const token = usePat() ?? "";
  const params = useParams();
  const courseId = Number(params.courseId);
  const pageUrl = params.pageUrl ?? "";

  const pageQuery = useCoursePage(token, courseId, pageUrl);

  const handleRefresh = useCallback(async () => {
    if (!token || !Number.isFinite(courseId) || courseId <= 0 || !pageUrl) {
      return;
    }
    if (!getNavigatorOnline()) {
      toast.info("Sin conexión. Mostrando página guardada.");
      return;
    }
    await revalidateCoursePage(token, courseId, pageUrl);
  }, [courseId, pageUrl, token]);

  return (
    <PageLayout
      title="Página"
      isSubmodule
      backTo={Number.isInteger(courseId) && courseId > 0 ? `/courses/${courseId}` : "/"}
      contentWidth="medium"
      searchCourseId={Number.isInteger(courseId) && courseId > 0 ? courseId : null}
    >
      <PullToRefresh onRefresh={handleRefresh}>
        <section className="space-y-4">
          {pageQuery.isPending ? (
            <LoadingState label="Cargando página..." />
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
      </PullToRefresh>
    </PageLayout>
  );
}
