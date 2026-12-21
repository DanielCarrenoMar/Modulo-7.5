import { useCallback } from "react";
import { getNavigatorOnline } from "../../lib/platform/connectivity.ts";
import { usePat } from "../../lib/auth/canvasSession.ts";
import { toast } from "../../lib/ui/toast/toastStore.ts";
import { useUserColors } from "../../lib/canvas/canvasService.ts";
import { revalidateAllCourses } from "./coursesService.ts";
import { PageLayout } from "../../app/layout/PageLayout.tsx";
import { BackLink } from "../../component/BackLink.tsx";
import { PullToRefresh } from "../../component/PullToRefresh.tsx";
import { AllCoursesList } from "./component/AllCoursesList.tsx";

export function AllCoursesPage() {
  const token = usePat() ?? "";
  const colorsQuery = useUserColors(token);
  const customColors = colorsQuery.data?.custom_colors;

  const handleRefresh = useCallback(async () => {
    if (!token) {
      return;
    }
    if (!getNavigatorOnline()) {
      toast.info("Sin conexión. Mostrando materias guardadas.");
      return;
    }
    await revalidateAllCourses(token);
  }, [token]);

  return (
    <PageLayout title="Todas las materias" isSubmodule backTo="/">
      <PullToRefresh onRefresh={handleRefresh}>
        <section className="space-y-4">
          <div className="flex justify-end">
            <BackLink to="/" label="Volver" />
          </div>

          <AllCoursesList token={token} customColors={customColors} />
        </section>
      </PullToRefresh>
    </PageLayout>
  );
}
