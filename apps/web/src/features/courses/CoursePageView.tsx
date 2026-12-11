import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { useParams } from "react-router";
import {
  canvasQueryKeys,
  coursePageQueryOptions,
  revalidateQueriesAndWait,
} from "../../lib/canvas/queries.ts";
import { getNavigatorOnline } from "../../lib/pwa/connectivity.ts";
import { usePat } from "../../lib/storage/preferences.ts";
import { toast } from "../../lib/toast/toastStore.ts";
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

  const queryClient = useQueryClient();

  const pageQuery = useQuery(coursePageQueryOptions(token, courseId, pageUrl));

  const handleRefresh = useCallback(async () => {
    if (!token || !Number.isFinite(courseId) || courseId <= 0 || !pageUrl) {
      return;
    }
    if (!getNavigatorOnline()) {
      toast.info("Sin conexión. Mostrando página guardada.");
      return;
    }
    await revalidateQueriesAndWait(queryClient, [
      canvasQueryKeys.coursePage(token, courseId, pageUrl),
    ]);
  }, [courseId, pageUrl, queryClient, token]);

  return (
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
  );
}
