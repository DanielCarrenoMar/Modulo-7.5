import { matchCoursesToScheduleBlocks } from "@modulo7/shared";
import { UploadSimple, Warning } from "@phosphor-icons/react";
import { useMemo, useState } from "react";
import { PageLayout } from "../../app/layout/PageLayout.tsx";
import { Card } from "../../component/Card.tsx";
import { LoadingState } from "../../component/LoadingState.tsx";
import { usePat } from "../../lib/auth/canvasSession.ts";
import { useFavoriteCourses } from "../../lib/canvas/canvasService.ts";
import { useAllCourses } from "../courses/coursesService.ts";
import { SchedulePdfImportPanel } from "./component/SchedulePdfImportPanel.tsx";
import { WeeklyScheduleGrid } from "./component/WeeklyScheduleGrid.tsx";
import { useCurrentScheduleTime, useScheduleData } from "./scheduleService.ts";

export function SchedulePage() {
  const token = usePat() ?? "";
  const scheduleQuery = useScheduleData();
  const favoritesQuery = useFavoriteCourses(token);
  const allCoursesQuery = useAllCourses(token);
  const currentTime = useCurrentScheduleTime();
  const [showReplacePanel, setShowReplacePanel] = useState(false);

  const meta = scheduleQuery.data?.meta ?? null;
  const blocks = scheduleQuery.data?.blocks ?? [];

  const targetCourses = useMemo(() => {
    const favorites = favoritesQuery.data ?? [];
    if (favorites.length > 0) {
      return favorites;
    }
    return allCoursesQuery.data ?? [];
  }, [favoritesQuery.data, allCoursesQuery.data]);

  const matchResult = useMemo(
    () => matchCoursesToScheduleBlocks(targetCourses, blocks),
    [targetCourses, blocks],
  );

  const isLoading = scheduleQuery.isLoading;

  return (
    <PageLayout title="Horario" contentWidth="wide">
      {isLoading ? (
        <LoadingState label="Cargando horario..." />
      ) : !meta || blocks.length === 0 ? (
        <div className="mx-auto max-w-xl py-4">
          <SchedulePdfImportPanel />
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-card)] px-4 py-2.5">
            <div className="min-w-0 text-xs text-[var(--text-secondary)]">
              <span className="font-semibold text-[var(--text-primary)]">{meta.fileName}</span>
              <span className="mx-1.5">·</span>
              <span>
                {matchResult.matchedCourseCount} materias vinculadas ({matchResult.matchedBlocks.length}{" "}
                bloques)
              </span>
            </div>

            <button
              type="button"
              onClick={() => {
                setShowReplacePanel((prev) => !prev);
              }}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] transition hover:border-[var(--brand-secondary)] hover:text-[var(--brand-secondary)]"
            >
              <UploadSimple weight="bold" aria-hidden="true" className="h-3.5 w-3.5" />
              <span>{showReplacePanel ? "Cerrar" : "Reemplazar PDF"}</span>
            </button>
          </div>

          {showReplacePanel ? (
            <SchedulePdfImportPanel
              hasExistingSchedule
              onImported={() => {
                setShowReplacePanel(false);
              }}
            />
          ) : null}

          {matchResult.matchedBlocks.length === 0 ? (
            <Card className="flex items-start gap-3">
              <Warning
                weight="fill"
                aria-hidden="true"
                className="mt-0.5 h-5 w-5 shrink-0 text-[var(--brand-secondary)]"
              />
              <div className="space-y-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                <p className="font-semibold text-[var(--text-primary)]">
                  No se encontraron coincidencias con tus materias actuales
                </p>
                <p>
                  Se cargaron {meta.totalBlocks} bloques ({meta.uniqueNrcs} NRCs) desde{" "}
                  <span className="font-medium text-[var(--text-primary)]">{meta.fileName}</span>,
                  pero ninguno coincidió con los NRCs o nombres de tus cursos de Módulo 7.
                </p>
              </div>
            </Card>
          ) : (
            <WeeklyScheduleGrid blocks={matchResult.matchedBlocks} currentTime={currentTime} />
          )}
        </div>
      )}
    </PageLayout>
  );
}
