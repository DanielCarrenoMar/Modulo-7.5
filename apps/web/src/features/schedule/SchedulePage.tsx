import {
  cloneDefaultScheduleCustomization,
  matchCoursesToScheduleBlocks,
  SCHEDULE_DAY_LABELS,
  type CustomScheduleBlock,
  type ScheduleCustomization,
  type ScheduleDayOfWeek,
} from "@modulo7/shared";
import { PaintBrush, Plus, ShareNetwork, UploadSimple, Warning, X } from "@phosphor-icons/react";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PageLayout } from "../../app/layout/PageLayout.tsx";
import { Button } from "../../component/Button.tsx";
import { Card } from "../../component/Card.tsx";
import { LoadingState } from "../../component/LoadingState.tsx";
import { usePat } from "../../lib/auth/canvasSession.ts";
import { useFavoriteCourses, useUserColors } from "../../lib/canvas/canvasService.ts";
import { resolveCourseColor } from "../../lib/domain/courseVisuals.ts";
import { useIsOnline } from "../../lib/platform/connectivity.ts";
import {
  useCourseColorsPreference,
  useServerSyncEnabled,
} from "../../lib/ui/preferences/preferencesStore.ts";
import { toast } from "../../lib/ui/toast/toastStore.ts";
import { useAllCourses } from "../courses/coursesService.ts";
import {
  CustomScheduleBlockModal,
  type CustomScheduleBlockInitialSlot,
} from "./component/CustomScheduleBlockModal.tsx";
import { ScheduleCustomizationPanel } from "./component/ScheduleCustomizationPanel.tsx";
import { SchedulePdfImportPanel } from "./component/SchedulePdfImportPanel.tsx";
import { WeeklyScheduleGrid, type ScheduleSlotSelection } from "./component/WeeklyScheduleGrid.tsx";
import { exportScheduleToPngBlob, shareOrDownloadSchedulePng } from "./scheduleImageExporter.ts";
import {
  useCurrentScheduleTime,
  useDeleteCustomScheduleBlockMutation,
  useSaveCustomScheduleBlockMutation,
  useSaveScheduleCustomizationMutation,
  useScheduleData,
} from "./scheduleService.ts";
import { SCHEDULE_QUERY_KEY, syncScheduleWithWorker } from "./scheduleSync.ts";

export function SchedulePage() {
  const token = usePat() ?? "";
  const queryClient = useQueryClient();
  const isOnline = useIsOnline();
  const serverSyncEnabled = useServerSyncEnabled();
  const scheduleQuery = useScheduleData();
  const favoritesQuery = useFavoriteCourses(token);
  const allCoursesQuery = useAllCourses(token);
  const colorsQuery = useUserColors(token);
  const localCourseColors = useCourseColorsPreference();
  const currentTime = useCurrentScheduleTime();

  useEffect(() => {
    if (import.meta.env.MODE === "test" || !token || !isOnline || !serverSyncEnabled) {
      return;
    }

    let cancelled = false;
    const pullLatestSchedule = () => {
      void syncScheduleWithWorker(token).then((snapshot) => {
        if (!cancelled) {
          queryClient.setQueryData(SCHEDULE_QUERY_KEY, snapshot);
        }
      });
    };

    pullLatestSchedule();
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        pullLatestSchedule();
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [token, isOnline, serverSyncEnabled, queryClient]);

  const saveCustomBlockMutation = useSaveCustomScheduleBlockMutation(token);
  const deleteCustomBlockMutation = useDeleteCustomScheduleBlockMutation(token);
  const saveCustomizationMutation = useSaveScheduleCustomizationMutation(token);

  const [showReplacePanel, setShowReplacePanel] = useState(false);
  const [showCustomizationPanel, setShowCustomizationPanel] = useState(false);
  const [customBlockModalOpen, setCustomBlockModalOpen] = useState(false);
  const [editingCustomBlock, setEditingCustomBlock] = useState<CustomScheduleBlock | null>(null);
  const [initialSlot, setInitialSlot] = useState<CustomScheduleBlockInitialSlot | null>(null);
  const [isCreatingBlockMode, setIsCreatingBlockMode] = useState(false);
  const [selectionStart, setSelectionStart] = useState<ScheduleSlotSelection | null>(null);
  const [isExportingPng, setIsExportingPng] = useState(false);
  const gridRef = useRef<HTMLDivElement | null>(null);

  const meta = scheduleQuery.data?.meta ?? null;
  const blocks = useMemo(() => scheduleQuery.data?.blocks ?? [], [scheduleQuery.data?.blocks]);
  const customBlocks = scheduleQuery.data?.customBlocks ?? [];
  const customization = scheduleQuery.data?.customization ?? cloneDefaultScheduleCustomization();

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

  const customColors = colorsQuery.data?.custom_colors;
  const getCourseColor = useCallback(
    (courseId: number) => resolveCourseColor(courseId, customColors, localCourseColors),
    [customColors, localCourseColors],
  );

  const hasPdfSchedule = Boolean(meta && blocks.length > 0);
  const hasAnyGridBlocks = matchResult.matchedBlocks.length > 0 || customBlocks.length > 0;
  const isLoading = scheduleQuery.isLoading;

  const formatHour = (hour: number) => `${String(hour).padStart(2, "0")}:00`;

  const toggleCustomizationPanel = () => {
    setShowCustomizationPanel((prev) => {
      const next = !prev;
      if (next) {
        setShowReplacePanel(false);
        setIsCreatingBlockMode(false);
        setSelectionStart(null);
      }
      return next;
    });
  };

  const startCreatingBlockSelection = () => {
    setShowReplacePanel(false);
    setShowCustomizationPanel(false);
    setEditingCustomBlock(null);
    setInitialSlot(null);
    setSelectionStart(null);
    setIsCreatingBlockMode(true);
  };

  const cancelCreatingBlockSelection = () => {
    setIsCreatingBlockMode(false);
    setSelectionStart(null);
  };

  const handleSelectSlot = (dayOfWeek: ScheduleDayOfWeek, hour: number) => {
    if (!selectionStart || selectionStart.dayOfWeek !== dayOfWeek) {
      setSelectionStart({ dayOfWeek, hour });
      return;
    }

    const startHour = Math.min(selectionStart.hour, hour);
    const endHour = Math.min(23, Math.max(selectionStart.hour, hour) + 1);
    const startTime = formatHour(startHour);
    const endTime = endHour <= startHour ? "23:59" : formatHour(endHour);

    setIsCreatingBlockMode(false);
    setSelectionStart(null);
    setEditingCustomBlock(null);
    setInitialSlot({ dayOfWeek, startTime, endTime });
    setCustomBlockModalOpen(true);
  };

  const openNewCustomBlockModal = () => {
    setShowCustomizationPanel(false);
    setEditingCustomBlock(null);
    setInitialSlot(null);
    setCustomBlockModalOpen(true);
  };

  const openEditCustomBlockModal = (block: CustomScheduleBlock) => {
    setShowCustomizationPanel(false);
    setEditingCustomBlock(block);
    setInitialSlot(null);
    setCustomBlockModalOpen(true);
  };

  const handleSaveCustomBlock = (block: CustomScheduleBlock) => {
    saveCustomBlockMutation.mutate(block, {
      onSuccess: () => {
        setCustomBlockModalOpen(false);
        setEditingCustomBlock(null);
        setInitialSlot(null);
      },
    });
  };

  const handleDeleteCustomBlock = (blockId: string) => {
    deleteCustomBlockMutation.mutate(blockId, {
      onSuccess: () => {
        setCustomBlockModalOpen(false);
        setEditingCustomBlock(null);
        setInitialSlot(null);
      },
    });
  };

  const handleCustomizationChange = (next: ScheduleCustomization) => {
    saveCustomizationMutation.mutate(next);
  };

  const handleSharePng = async () => {
    if (isExportingPng) {
      return;
    }
    setIsExportingPng(true);
    try {
      const { blob } = await exportScheduleToPngBlob({
        blocks: matchResult.matchedBlocks,
        customBlocks,
        customization,
        getCourseColor,
        sourceElement: gridRef.current,
      });
      const result = await shareOrDownloadSchedulePng(blob, "horario.png");
      if (result === "downloaded") {
        toast.info("Horario descargado como imagen PNG.");
      }
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "No se pudo exportar el horario como PNG.",
      );
    } finally {
      setIsExportingPng(false);
    }
  };

  return (
    <PageLayout title="Horario" contentWidth="wide" hideBottomNav={showCustomizationPanel}>
      {isLoading ? (
        <LoadingState label="Cargando horario..." />
      ) : (
        <div className={showCustomizationPanel ? "lg:flex lg:items-start lg:gap-5" : undefined}>
          <div className={`min-w-0 flex-1 ${showCustomizationPanel ? "pb-40 lg:pb-0" : ""}`}>
            {!hasPdfSchedule && customBlocks.length === 0 ? (
              <div className="mx-auto max-w-xl space-y-4 py-4">
                <SchedulePdfImportPanel />
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <Button
                    variant="primary"
                    icon={<Plus weight="bold" className="h-4 w-4" />}
                    onClick={openNewCustomBlockModal}
                  >
                    Crear bloque
                  </Button>
                  <Button
                    variant="secondary"
                    icon={<PaintBrush weight="bold" className="h-4 w-4" />}
                    onClick={toggleCustomizationPanel}
                  >
                    Personalizar
                  </Button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={isExportingPng || !hasAnyGridBlocks}
                    aria-label="Compartir horario como PNG"
                    title="Compartir horario"
                    onClick={() => {
                      void handleSharePng();
                    }}
                    className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[var(--surface-border)] bg-[var(--surface-card)] text-[var(--text-primary)] transition hover:border-[var(--text-primary)] hover:bg-[var(--text-primary)] hover:text-[var(--surface-card)] disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:border-[var(--surface-border)] disabled:hover:bg-[var(--surface-card)] disabled:hover:text-[var(--text-primary)]"
                  >
                    <ShareNetwork weight="bold" aria-hidden="true" className="h-4 w-4" />
                  </button>

                  <button
                    type="button"
                    aria-label="Personalizar horario"
                    aria-pressed={showCustomizationPanel}
                    title="Personalizar horario"
                    onClick={toggleCustomizationPanel}
                    className={`inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full border transition ${
                      showCustomizationPanel
                        ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]"
                        : "border-[var(--surface-border)] bg-[var(--surface-card)] text-[var(--text-primary)] hover:border-[var(--text-primary)] hover:bg-[var(--text-primary)] hover:text-[var(--surface-card)]"
                    }`}
                  >
                    <PaintBrush weight="bold" aria-hidden="true" className="h-4 w-4" />
                  </button>

                  <Button
                    variant="secondary"
                    icon={<UploadSimple weight="bold" className="h-4 w-4" />}
                    onClick={() => {
                      setShowCustomizationPanel(false);
                      setShowReplacePanel((prev) => !prev);
                    }}
                  >
                    {showReplacePanel ? "Cerrar" : meta ? "Reemplazar" : "Importar PDF"}
                  </Button>

                  <Button
                    variant="primary"
                    icon={
                      isCreatingBlockMode ? (
                        <X weight="bold" className="h-4 w-4" />
                      ) : (
                        <Plus weight="bold" className="h-4 w-4" />
                      )
                    }
                    onClick={
                      isCreatingBlockMode
                        ? cancelCreatingBlockSelection
                        : startCreatingBlockSelection
                    }
                  >
                    {isCreatingBlockMode ? "Cancelar" : "Crear Bloque"}
                  </Button>
                </div>

                {isCreatingBlockMode ? (
                  <output
                    data-testid="schedule-create-block-banner"
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--brand-primary)]/40 bg-[var(--brand-secondary-soft)]/40 px-3.5 py-2 text-xs text-[var(--text-primary)]"
                  >
                    <span>
                      {selectionStart
                        ? `Inicio seleccionado: ${SCHEDULE_DAY_LABELS[selectionStart.dayOfWeek]} ${formatHour(selectionStart.hour)}. Pulsa la hora de fin.`
                        : "Pulsa una hora en el calendario para elegir el inicio del nuevo bloque."}
                    </span>
                  </output>
                ) : null}

                {showReplacePanel ? (
                  <SchedulePdfImportPanel
                    hasExistingSchedule={hasPdfSchedule}
                    onImported={() => {
                      setShowReplacePanel(false);
                    }}
                  />
                ) : null}

                {!hasAnyGridBlocks && meta ? (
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
                        <span className="font-medium text-[var(--text-primary)]">
                          {meta.fileName}
                        </span>
                        , pero ninguno coincidió con los NRCs o nombres de tus cursos de Módulo 7.
                      </p>
                    </div>
                  </Card>
                ) : (
                  <WeeklyScheduleGrid
                    gridRef={gridRef}
                    blocks={matchResult.matchedBlocks}
                    customBlocks={customBlocks}
                    currentTime={currentTime}
                    customization={customization}
                    getCourseColor={getCourseColor}
                    onSelectCustomBlock={openEditCustomBlockModal}
                    selectionMode={isCreatingBlockMode}
                    selectionStart={selectionStart}
                    onSelectSlot={handleSelectSlot}
                  />
                )}
              </div>
            )}
          </div>

          {showCustomizationPanel ? (
            <ScheduleCustomizationPanel
              customization={customization}
              onChange={handleCustomizationChange}
              onClose={() => setShowCustomizationPanel(false)}
            />
          ) : null}
        </div>
      )}

      <CustomScheduleBlockModal
        isOpen={customBlockModalOpen}
        initialBlock={editingCustomBlock}
        initialSlot={initialSlot}
        isSaving={saveCustomBlockMutation.isPending || deleteCustomBlockMutation.isPending}
        onClose={() => {
          setCustomBlockModalOpen(false);
          setEditingCustomBlock(null);
          setInitialSlot(null);
        }}
        onSave={handleSaveCustomBlock}
        onDelete={handleDeleteCustomBlock}
      />
    </PageLayout>
  );
}
