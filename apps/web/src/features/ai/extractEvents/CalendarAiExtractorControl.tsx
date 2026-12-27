import type { CanvasCourse, EvaluationCandidate } from "@modulo7/shared";
import { ArrowsClockwise, CalendarCheck, X } from "@phosphor-icons/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { BottomSheetDialog } from "../../../component/BottomSheetDialog.tsx";
import { Button } from "../../../component/Button.tsx";
import { getStoredPat } from "../../../lib/auth/canvasSession.ts";
import { useAiProviderConfig } from "../../../lib/domain/aiConfig.ts";
import { getNavigatorOnline } from "../../../lib/platform/connectivity.ts";
import { syncCalendarEventsWithWorker } from "../../../lib/sync/calendarSync.ts";
import { useHeaderActivity } from "../../../lib/ui/headerActivity/headerActivityStore.ts";
import { useOfflineSyncEnabled } from "../../../lib/ui/preferences/preferencesStore.ts";
import { toast } from "../../../lib/ui/toast/toastStore.ts";
import { Spinner } from "../../auth/component/Spinner.tsx";
import { useScheduleData } from "../../schedule/scheduleService.ts";
import {
  buildCandidateFingerprint,
  countActiveEventsForCourseOrigin,
  hasOnlyPastDetectedDates,
  loadCourseEvaluationCandidates,
  removeExtractedEventsForCourseOrigin,
  scanAndSaveCourseDocument,
} from "./autoExtractService.ts";
import {
  getCourseEvalAssociations,
  removeCourseEvalAssociation,
  saveCourseEvalAssociation,
  type CourseEvalDocumentAssociation,
} from "./autoExtractStore.ts";

export interface CalendarAiExtractorControlProps {
  courses: readonly CanvasCourse[];
  courseColorById: Readonly<Record<number, string>>;
  onEvaluationsSaved: () => void;
}

interface PendingDocumentSwitch {
  courseId: number;
  previousFileOrigin: string;
  previousDocumentTitle: string;
  nextCandidate: EvaluationCandidate | null; // null = unlink document
  previousEventCount: number;
}

function getPrioritizedCandidates(
  candidates: readonly EvaluationCandidate[],
): EvaluationCandidate[] {
  return [...candidates]
    .filter((candidate) => candidate.detectedDates.length > 0)
    .sort((left, right) => {
      if (left.detectedDates.length !== right.detectedDates.length) {
        return right.detectedDates.length - left.detectedDates.length;
      }
      return right.priorityScore - left.priorityScore;
    });
}

export function CalendarAiExtractorControl({
  courses,
  courseColorById,
  onEvaluationsSaved,
}: CalendarAiExtractorControlProps) {
  const providerConfig = useAiProviderConfig();
  const offlineSyncEnabled = useOfflineSyncEnabled();
  const scheduleQuery = useScheduleData();
  const scheduleBlocks = useMemo(() => scheduleQuery.data?.blocks ?? [], [scheduleQuery.data]);

  const [isOpen, setIsOpen] = useState(false);
  const [associations, setAssociations] = useState<Record<number, CourseEvalDocumentAssociation>>(
    () => getCourseEvalAssociations(),
  );
  const [candidatesByCourseId, setCandidatesByCourseId] = useState<
    Record<number, EvaluationCandidate[]>
  >({});
  const [loadingCourseIds, setLoadingCourseIds] = useState<Record<number, boolean>>({});
  const [noFutureEvalCourseIds, setNoFutureEvalCourseIds] = useState<Record<number, boolean>>({});
  const [busyCourseId, setBusyCourseId] = useState<number | null>(null);
  const [isRescanningAll, setIsRescanningAll] = useState(false);

  useHeaderActivity(
    isRescanningAll
      ? {
          title: "Sincronizando eventos",
          group: "event-extraction",
        }
      : null,
  );
  const [courseErrors, setCourseErrors] = useState<Record<number, string>>({});
  const [pendingSwitch, setPendingSwitch] = useState<PendingDocumentSwitch | null>(null);
  const autoScanRanKeyRef = useRef<string>("");
  const latestProviderConfigRef = useRef(providerConfig);
  const latestScheduleBlocksRef = useRef(scheduleBlocks);
  const latestCourseColorByIdRef = useRef(courseColorById);
  const latestOnEvaluationsSavedRef = useRef(onEvaluationsSaved);
  const latestCoursesRef = useRef(courses);

  useEffect(() => {
    latestProviderConfigRef.current = providerConfig;
    latestScheduleBlocksRef.current = scheduleBlocks;
    latestCourseColorByIdRef.current = courseColorById;
    latestOnEvaluationsSavedRef.current = onEvaluationsSaved;
    latestCoursesRef.current = courses;
  });

  const coursesKey = useMemo(() => courses.map((course) => course.id).join(","), [courses]);

  // Automatic background extraction on mount / course list change.
  useEffect(() => {
    if (!coursesKey || !offlineSyncEnabled) {
      return;
    }
    const runKey = `${coursesKey}|${latestProviderConfigRef.current?.provider ?? "none"}`;
    if (autoScanRanKeyRef.current === runKey) {
      return;
    }
    autoScanRanKeyRef.current = runKey;

    let cancelled = false;

    void (async () => {
      setIsRescanningAll(true);

      const pat = getStoredPat();
      if (pat && getNavigatorOnline()) {
        try {
          await syncCalendarEventsWithWorker(pat);
        } catch {
          // Keep automatic extraction resilient if remote sync fails
        }
        if (cancelled) {
          return;
        }
      }

      const currentAssociations = getCourseEvalAssociations();
      let updatedAnyCourse = false;
      const nextCandidatesMap: Record<number, EvaluationCandidate[]> = {};
      const nextNoFutureMap: Record<number, boolean> = {};

      for (const course of latestCoursesRef.current) {
        if (cancelled) {
          return;
        }
        try {
          const candidates = await loadCourseEvaluationCandidates(course);
          if (cancelled) {
            return;
          }
          nextCandidatesMap[course.id] = candidates;

          const existingAssociation = currentAssociations[course.id];
          const candidatesToTry = existingAssociation
            ? candidates.filter((candidate) => candidate.id === existingAssociation.fileOrigin)
            : getPrioritizedCandidates(candidates);

          if (candidatesToTry.length === 0) {
            continue;
          }

          if (existingAssociation) {
            const targetCandidate = candidatesToTry[0]!;
            const fingerprint = buildCandidateFingerprint(targetCandidate);
            if (existingAssociation.sourceFingerprint === fingerprint) {
              continue;
            }
          }

          let sawNoFutureForCourse = false;
          let succeededForCourse = false;
          for (const targetCandidate of candidatesToTry) {
            const scanResult = await scanAndSaveCourseDocument({
              course,
              candidate: targetCandidate,
              providerConfig: latestProviderConfigRef.current,
              scheduleBlocks: latestScheduleBlocksRef.current,
              courseColorById: latestCourseColorByIdRef.current,
              enrichTitleAndDescription: Boolean(latestProviderConfigRef.current),
            });
            if (scanResult.ok) {
              succeededForCourse = true;
              if (!scanResult.keptExistingPastEvents) {
                updatedAnyCourse = true;
              }
              currentAssociations[course.id] = scanResult.association;
              nextNoFutureMap[course.id] = false;
              break;
            }
            if (scanResult.reason === "no_future_evaluations") {
              sawNoFutureForCourse = true;
            }
          }

          if (!succeededForCourse && sawNoFutureForCourse) {
            Reflect.deleteProperty(currentAssociations, course.id);
            nextNoFutureMap[course.id] = true;
          }
        } catch {
          // Silent background scan: keep calendar responsive
        }
      }

      if (cancelled) {
        return;
      }
      setCandidatesByCourseId((previous) => ({ ...previous, ...nextCandidatesMap }));
      setAssociations({ ...currentAssociations });
      setNoFutureEvalCourseIds((previous) => ({ ...previous, ...nextNoFutureMap }));
      if (updatedAnyCourse) {
        latestOnEvaluationsSavedRef.current();
        toast.info("Se actualizaron evaluaciones automáticamente desde tus documentos.");
      }
    })().finally(() => {
      if (!cancelled) {
        setIsRescanningAll(false);
      }
    });

    return () => {
      cancelled = true;
      setIsRescanningAll(false);
    };
  }, [coursesKey, offlineSyncEnabled]);

  // Sequential refresh when opening the modal so each course's documents appear as they load.
  useEffect(() => {
    if (!isOpen || courses.length === 0) {
      return;
    }

    let cancelled = false;

    void (async () => {
      const initialLoading: Record<number, boolean> = {};
      for (const course of courses) {
        initialLoading[course.id] = true;
      }
      setLoadingCourseIds(initialLoading);
      setAssociations(getCourseEvalAssociations());

      for (const course of courses) {
        if (cancelled) {
          return;
        }
        try {
          const candidates = await loadCourseEvaluationCandidates(course);
          if (cancelled) {
            return;
          }
          setCandidatesByCourseId((previous) => ({
            ...previous,
            [course.id]: candidates,
          }));

          const currentAssociations = getCourseEvalAssociations();
          const association = currentAssociations[course.id] ?? null;
          if (association) {
            const activeCount = await countActiveEventsForCourseOrigin(
              course.id,
              association.fileOrigin,
            );
            if (cancelled) {
              return;
            }
            if (activeCount > 0) {
              if (association.extractedCount !== activeCount) {
                const syncedAssociation: CourseEvalDocumentAssociation = {
                  ...association,
                  extractedCount: activeCount,
                };
                saveCourseEvalAssociation(syncedAssociation);
                setAssociations(getCourseEvalAssociations());
              }
              setNoFutureEvalCourseIds((previous) => ({ ...previous, [course.id]: false }));
            } else {
              const assocCandidate = candidates.find(
                (candidate) => candidate.id === association.fileOrigin,
              );
              if (assocCandidate && hasOnlyPastDetectedDates(assocCandidate)) {
                removeCourseEvalAssociation(course.id);
                setAssociations(getCourseEvalAssociations());
                setNoFutureEvalCourseIds((previous) => ({ ...previous, [course.id]: true }));
              }
            }
          } else {
            const withDates = candidates.filter((candidate) => candidate.detectedDates.length > 0);
            if (
              withDates.length > 0 &&
              withDates.every((candidate) => hasOnlyPastDetectedDates(candidate))
            ) {
              setNoFutureEvalCourseIds((previous) => ({ ...previous, [course.id]: true }));
            }
          }
        } finally {
          if (!cancelled) {
            setLoadingCourseIds((previous) => {
              const next = { ...previous };
              Reflect.deleteProperty(next, course.id);
              return next;
            });
          }
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isOpen, courses]);

  function handleOpenModal(): void {
    if (!offlineSyncEnabled) {
      toast.info(
        "Solo se tienen en cuenta documentos guardados localmente. Te recomendamos activar la sincronización local.",
      );
    }
    setPendingSwitch(null);
    setCourseErrors({});
    setIsOpen(true);
  }

  function handleCloseModal(): void {
    setPendingSwitch(null);
    setIsOpen(false);
  }

  async function applyDocumentSelection(
    course: CanvasCourse,
    nextCandidate: EvaluationCandidate | null,
    previousFileOrigin: string | null,
    deletePrevious: boolean,
    options?: { enrichTitleAndDescription?: boolean; suppressToast?: boolean },
  ): Promise<{ updated: boolean }> {
    setBusyCourseId(course.id);
    setCourseErrors((previous) => {
      const next = { ...previous };
      Reflect.deleteProperty(next, course.id);
      return next;
    });
    setPendingSwitch(null);

    try {
      if (!nextCandidate) {
        if (deletePrevious && previousFileOrigin) {
          await removeExtractedEventsForCourseOrigin(
            course.id,
            previousFileOrigin,
            courseColorById,
          );
          onEvaluationsSaved();
        }
        removeCourseEvalAssociation(course.id);
        setAssociations(getCourseEvalAssociations());
        setNoFutureEvalCourseIds((previous) => ({ ...previous, [course.id]: false }));
        return { updated: Boolean(deletePrevious && previousFileOrigin) };
      }

      const scanResult = await scanAndSaveCourseDocument({
        course,
        candidate: nextCandidate,
        providerConfig,
        scheduleBlocks,
        courseColorById,
        removePreviousOrigin: deletePrevious ? previousFileOrigin : null,
        enrichTitleAndDescription: options?.enrichTitleAndDescription,
      });

      if (!scanResult.ok) {
        if (scanResult.reason === "no_future_evaluations") {
          setAssociations(getCourseEvalAssociations());
          setNoFutureEvalCourseIds((previous) => ({ ...previous, [course.id]: true }));
          if (deletePrevious && previousFileOrigin) {
            onEvaluationsSaved();
          }
          return { updated: Boolean(deletePrevious && previousFileOrigin) };
        }
        setCourseErrors((previous) => ({ ...previous, [course.id]: scanResult.error }));
        return { updated: false };
      }

      setAssociations(getCourseEvalAssociations());
      setNoFutureEvalCourseIds((previous) => ({ ...previous, [course.id]: false }));
      if (!scanResult.keptExistingPastEvents || (deletePrevious && previousFileOrigin)) {
        onEvaluationsSaved();
      }
      if (!options?.suppressToast) {
        if (scanResult.keptExistingPastEvents) {
          toast.info(
            `${course.name}: se conservaron ${scanResult.savedCount} evaluación(es) asociada(s) (sin fechas posteriores a hoy).`,
          );
        } else if (options?.enrichTitleAndDescription && providerConfig) {
          toast.info(
            `${course.name}: ${scanResult.savedCount} evaluación(es) reescaneada(s) y enriquecida(s) con IA.`,
          );
        } else {
          toast.info(
            `${course.name}: ${scanResult.savedCount} evaluación(es) cargada(s) desde ${nextCandidate.title}.`,
          );
        }
      }
      return { updated: !scanResult.keptExistingPastEvents };
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "No se pudo procesar el documento seleccionado.";
      setCourseErrors((previous) => ({ ...previous, [course.id]: message }));
      return { updated: false };
    } finally {
      setBusyCourseId(null);
    }
  }

  async function handleSelectChange(course: CanvasCourse, selectedCandidateId: string) {
    const existingAssociation = associations[course.id] ?? null;
    const candidates = candidatesByCourseId[course.id] ?? [];
    const nextCandidate = selectedCandidateId
      ? (candidates.find((candidate) => candidate.id === selectedCandidateId) ?? null)
      : null;

    if (existingAssociation && existingAssociation.fileOrigin !== (nextCandidate?.id ?? "")) {
      const activeCount = await countActiveEventsForCourseOrigin(
        course.id,
        existingAssociation.fileOrigin,
      );
      if (activeCount > 0) {
        setPendingSwitch({
          courseId: course.id,
          previousFileOrigin: existingAssociation.fileOrigin,
          previousDocumentTitle: existingAssociation.documentTitle,
          nextCandidate,
          previousEventCount: activeCount,
        });
        return;
      }
    }

    await applyDocumentSelection(
      course,
      nextCandidate,
      existingAssociation?.fileOrigin ?? null,
      false,
    );
  }

  async function handleRescanCourse(course: CanvasCourse): Promise<void> {
    const existingAssociation = associations[course.id];
    if (!existingAssociation) {
      return;
    }
    const candidates =
      candidatesByCourseId[course.id] ?? (await loadCourseEvaluationCandidates(course));
    setCandidatesByCourseId((previous) => ({ ...previous, [course.id]: candidates }));
    const targetCandidate = candidates.find(
      (candidate) => candidate.id === existingAssociation.fileOrigin,
    );
    if (!targetCandidate) {
      setCourseErrors((previous) => ({
        ...previous,
        [course.id]: "El documento asociado ya no está disponible localmente.",
      }));
      return;
    }
    await applyDocumentSelection(course, targetCandidate, null, false, {
      enrichTitleAndDescription: Boolean(providerConfig),
    });
  }

  async function handleRescanAll(): Promise<void> {
    if (isRescanningAll || busyCourseId !== null || courses.length === 0) {
      return;
    }
    setIsRescanningAll(true);
    setPendingSwitch(null);
    setCourseErrors({});

    let updatedCourses = 0;

    try {
      for (const course of courses) {
        setBusyCourseId(course.id);
        try {
          const candidates = await loadCourseEvaluationCandidates(course);
          setCandidatesByCourseId((previous) => ({ ...previous, [course.id]: candidates }));

          const currentAssociations = getCourseEvalAssociations();
          const existingAssociation = currentAssociations[course.id] ?? null;
          const candidatesToTry = existingAssociation
            ? candidates.filter((candidate) => candidate.id === existingAssociation.fileOrigin)
            : getPrioritizedCandidates(candidates);

          if (existingAssociation && candidatesToTry.length === 0) {
            setCourseErrors((previous) => ({
              ...previous,
              [course.id]: "El documento asociado ya no está disponible localmente.",
            }));
            continue;
          }

          if (candidatesToTry.length === 0) {
            continue;
          }

          let sawNoFutureForCourse = false;
          let succeededForCourse = false;
          let lastError: string | null = null;

          for (const targetCandidate of candidatesToTry) {
            const scanResult = await scanAndSaveCourseDocument({
              course,
              candidate: targetCandidate,
              providerConfig,
              scheduleBlocks,
              courseColorById,
              enrichTitleAndDescription: Boolean(providerConfig),
            });

            if (scanResult.ok) {
              succeededForCourse = true;
              if (!scanResult.keptExistingPastEvents) {
                updatedCourses += 1;
              }
              setAssociations(getCourseEvalAssociations());
              setNoFutureEvalCourseIds((previous) => ({ ...previous, [course.id]: false }));
              break;
            }

            if (scanResult.reason === "no_future_evaluations") {
              sawNoFutureForCourse = true;
            } else {
              lastError = scanResult.error;
            }
          }

          if (!succeededForCourse) {
            if (sawNoFutureForCourse) {
              setAssociations(getCourseEvalAssociations());
              setNoFutureEvalCourseIds((previous) => ({ ...previous, [course.id]: true }));
            } else if (lastError && existingAssociation) {
              setCourseErrors((previous) => ({ ...previous, [course.id]: lastError }));
            }
          }
        } catch (error) {
          const message =
            error instanceof Error ? error.message : "No se pudo reescanear esta materia.";
          setCourseErrors((previous) => ({ ...previous, [course.id]: message }));
        }
      }

      if (updatedCourses > 0) {
        onEvaluationsSaved();
        toast.info(
          providerConfig
            ? `Se reescanearon y enriquecieron con IA las evaluaciones de ${updatedCourses} materia(s).`
            : `Se reescanearon las evaluaciones de ${updatedCourses} materia(s).`,
        );
      } else {
        toast.info("Reescaneo completado sin nuevos eventos posteriores a hoy.");
      }
    } finally {
      setBusyCourseId(null);
      setIsRescanningAll(false);
    }
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button
          variant="primary"
          icon={<CalendarCheck className="h-4 w-4" weight="bold" />}
          onClick={handleOpenModal}
        >
          Eventos extraídos
        </Button>
      </div>

      <BottomSheetDialog
        isOpen={isOpen}
        ariaLabel="Eventos extraídos"
        closeAriaLabel="Cerrar eventos extraídos"
        onClose={handleCloseModal}
        className="max-h-[90vh] max-w-none overflow-y-auto px-5 pt-2 pb-6 sm:max-w-2xl"
      >
        <div className="space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-2">
              <h2
                id="extracted-events-modal-title"
                className="text-lg font-bold text-[var(--text-primary)]"
              >
                Eventos extraídos
              </h2>
              <button
                type="button"
                disabled={isRescanningAll || busyCourseId !== null || courses.length === 0}
                onClick={() => {
                  void handleRescanAll();
                }}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] transition hover:border-[var(--brand-primary)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isRescanningAll ? (
                  <Spinner />
                ) : (
                  <ArrowsClockwise className="h-3.5 w-3.5" weight="bold" aria-hidden="true" />
                )}
                <span>{isRescanningAll ? "Reescaneando..." : "Reescanear todo"}</span>
              </button>
            </div>
            <button
              type="button"
              onClick={handleCloseModal}
              aria-label="Cerrar"
              className="rounded-xl p-1.5 text-[var(--text-secondary)] transition hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
            >
              <X weight="bold" className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {courses.length === 0 ? (
            <p className="text-xs text-[var(--text-secondary)]">
              No tienes materias favoritas sincronizadas todavía.
            </p>
          ) : (
            <ul className="space-y-3">
              {courses.map((course) => {
                const color = courseColorById[course.id];
                const association = associations[course.id] ?? null;
                const candidates = candidatesByCourseId[course.id] ?? [];
                const isCourseLoading = Boolean(loadingCourseIds[course.id]);
                const isBusy = busyCourseId === course.id;
                const isNoFutureEvals = Boolean(noFutureEvalCourseIds[course.id]);
                const errorMessage = courseErrors[course.id];
                const coursePendingSwitch =
                  pendingSwitch?.courseId === course.id ? pendingSwitch : null;

                const hasAssocInCandidates =
                  association !== null &&
                  candidates.some((candidate) => candidate.id === association.fileOrigin);
                const selectValue =
                  association !== null && (hasAssocInCandidates || isCourseLoading)
                    ? association.fileOrigin
                    : "";
                const showLoadingIndicator = isCourseLoading || isBusy;

                return (
                  <li
                    key={course.id}
                    className="space-y-2.5 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-card)] p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="flex items-center gap-2 truncate text-sm font-semibold text-[var(--text-primary)]">
                          {color ? (
                            <span
                              aria-hidden="true"
                              className="h-2.5 w-2.5 shrink-0 rounded-full"
                              style={{ backgroundColor: color }}
                            />
                          ) : null}
                          <span className="truncate">{course.name}</span>
                        </p>
                        <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                          {association
                            ? `${association.documentTitle} (${association.extractedCount === 1 ? "1 evaluación" : `${association.extractedCount} evaluaciones`})`
                            : isNoFutureEvals
                              ? "Sin evaluaciones posteriores a hoy"
                              : "Sin documento asociado"}
                        </p>
                      </div>

                      {association ? (
                        <button
                          type="button"
                          disabled={isBusy || isRescanningAll || isCourseLoading}
                          aria-label={`Reescanear ${course.name}`}
                          title={
                            providerConfig
                              ? "Reescanear y enriquecer con IA"
                              : "Reescanear documento"
                          }
                          onClick={() => {
                            void handleRescanCourse(course);
                          }}
                          className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] transition hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          {isBusy ? (
                            <Spinner />
                          ) : (
                            <ArrowsClockwise className="h-3.5 w-3.5" weight="bold" />
                          )}
                          <span>{isBusy ? "Reescaneando..." : "Reescanear"}</span>
                        </button>
                      ) : null}
                    </div>

                    <div className="relative">
                      <select
                        aria-label={`Documento de evaluaciones para ${course.name}`}
                        disabled={isBusy || isRescanningAll || isCourseLoading}
                        value={selectValue}
                        onChange={(event) => {
                          void handleSelectChange(course, event.target.value);
                        }}
                        className={`w-full rounded-lg border border-[var(--surface-border)] bg-[var(--surface-elevated)] py-1.5 pl-2.5 text-xs text-[var(--text-primary)] disabled:opacity-60 ${
                          showLoadingIndicator ? "appearance-none pr-8" : "pr-2.5"
                        }`}
                      >
                        <option value="">
                          {!association && isNoFutureEvals
                            ? "Sin evaluaciones posteriores a hoy"
                            : "Sin documento asociado"}
                        </option>
                        {association && !hasAssocInCandidates && isCourseLoading ? (
                          <option value={association.fileOrigin}>
                            {association.documentTitle}
                          </option>
                        ) : null}
                        {candidates.map((candidate) => (
                          <option key={candidate.id} value={candidate.id}>
                            {candidate.title}
                            {candidate.detectedDates.length > 0
                              ? ` (${candidate.detectedDates.length} fecha(s))`
                              : ""}
                          </option>
                        ))}
                      </select>
                      {showLoadingIndicator ? (
                        <span
                          aria-hidden="true"
                          data-testid={`course-selector-loading-${course.id}`}
                          className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-[var(--text-secondary)]"
                        >
                          <Spinner />
                        </span>
                      ) : null}
                    </div>

                    {coursePendingSwitch ? (
                      <div className="space-y-2 rounded-lg border border-[var(--brand-secondary-border)] bg-[var(--surface-elevated)] p-2.5 text-xs">
                        <p className="text-[var(--text-primary)]">
                          Hay <strong>{coursePendingSwitch.previousEventCount}</strong>{" "}
                          evaluación(es) creadas desde{" "}
                          <strong>{coursePendingSwitch.previousDocumentTitle}</strong>. ¿Qué deseas
                          hacer con ellas?
                        </p>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => {
                              void applyDocumentSelection(
                                course,
                                coursePendingSwitch.nextCandidate,
                                coursePendingSwitch.previousFileOrigin,
                                true,
                              );
                            }}
                            className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-red-700 disabled:opacity-60"
                          >
                            Eliminar anteriores
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => {
                              void applyDocumentSelection(
                                course,
                                coursePendingSwitch.nextCandidate,
                                coursePendingSwitch.previousFileOrigin,
                                false,
                              );
                            }}
                            className="rounded-lg bg-[var(--brand-primary)] px-3 py-1.5 text-xs font-semibold text-[var(--brand-primary-fg)] transition hover:bg-[var(--brand-primary-hover)] disabled:opacity-60"
                          >
                            Conservar anteriores
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => {
                              setPendingSwitch(null);
                            }}
                            className="rounded-lg border border-[var(--surface-border)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                          >
                            Cancelar
                          </button>
                        </div>
                      </div>
                    ) : null}

                    {errorMessage ? (
                      <p role="alert" className="text-xs text-red-600">
                        {errorMessage}
                      </p>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </BottomSheetDialog>
    </>
  );
}
