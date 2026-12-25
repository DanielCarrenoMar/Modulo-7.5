import type { CanvasCourse, EvaluationCandidate } from "@modulo7/shared";
import { ArrowsClockwise, Sparkle } from "@phosphor-icons/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "../../../component/Button.tsx";
import { Card } from "../../../component/Card.tsx";
import { useAiProviderConfig } from "../../../lib/domain/aiConfig.ts";
import { useOfflineSyncEnabled } from "../../../lib/ui/preferences/preferencesStore.ts";
import { toast } from "../../../lib/ui/toast/toastStore.ts";
import { Spinner } from "../../auth/component/Spinner.tsx";
import { useScheduleData } from "../../schedule/scheduleService.ts";
import {
  buildCandidateFingerprint,
  countActiveEventsForCourseOrigin,
  loadCourseEvaluationCandidates,
  removeExtractedEventsForCourseOrigin,
  scanAndSaveCourseDocument,
} from "./autoExtractService.ts";
import {
  getCourseEvalAssociations,
  removeCourseEvalAssociation,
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
  const [isLoadingCandidates, setIsLoadingCandidates] = useState(false);
  const [busyCourseId, setBusyCourseId] = useState<number | null>(null);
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

  const coursesKey = useMemo(
    () => courses.map((course) => course.id).join(","),
    [courses],
  );

  // Option 3: automatic background extraction on mount / course list change.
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
      const currentAssociations = getCourseEvalAssociations();
      let updatedAnyCourse = false;
      const nextCandidatesMap: Record<number, EvaluationCandidate[]> = {};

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
            : [...candidates]
                .filter((candidate) => candidate.detectedDates.length > 0)
                .sort((left, right) => {
                  if (left.detectedDates.length !== right.detectedDates.length) {
                    return right.detectedDates.length - left.detectedDates.length;
                  }
                  return right.priorityScore - left.priorityScore;
                });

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

          for (const targetCandidate of candidatesToTry) {
            const scanResult = await scanAndSaveCourseDocument({
              course,
              candidate: targetCandidate,
              providerConfig: latestProviderConfigRef.current,
              scheduleBlocks: latestScheduleBlocksRef.current,
              courseColorById: latestCourseColorByIdRef.current,
            });
            if (scanResult.ok) {
              updatedAnyCourse = true;
              currentAssociations[course.id] = scanResult.association;
              break;
            }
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
      if (updatedAnyCourse) {
        latestOnEvaluationsSavedRef.current();
        toast.info("Se actualizaron evaluaciones automáticamente desde tus documentos.");
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [coursesKey, offlineSyncEnabled]);

  // Refresh candidates when opening the modal so every course shows its latest files.
  useEffect(() => {
    if (!isOpen || courses.length === 0) {
      return;
    }

    let cancelled = false;
    void (async () => {
      setIsLoadingCandidates(true);
      setAssociations(getCourseEvalAssociations());
      try {
        const entries = await Promise.all(
          courses.map(async (course) => {
            const candidates = await loadCourseEvaluationCandidates(course);
            return [course.id, candidates] as const;
          }),
        );
        if (!cancelled) {
          setCandidatesByCourseId((previous) => {
            const next = { ...previous };
            for (const [courseId, candidates] of entries) {
              next[courseId] = candidates;
            }
            return next;
          });
        }
      } finally {
        if (!cancelled) {
          setIsLoadingCandidates(false);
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

  async function applyDocumentSelection(
    course: CanvasCourse,
    nextCandidate: EvaluationCandidate | null,
    previousFileOrigin: string | null,
    deletePrevious: boolean,
  ): Promise<void> {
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
        return;
      }

      const scanResult = await scanAndSaveCourseDocument({
        course,
        candidate: nextCandidate,
        providerConfig,
        scheduleBlocks,
        courseColorById,
        removePreviousOrigin: deletePrevious ? previousFileOrigin : null,
      });

      if (!scanResult.ok) {
        setCourseErrors((previous) => ({ ...previous, [course.id]: scanResult.error }));
        return;
      }

      setAssociations(getCourseEvalAssociations());
      onEvaluationsSaved();
      toast.info(
        `${course.name}: ${scanResult.savedCount} evaluación(es) cargada(s) desde ${nextCandidate.title}.`,
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "No se pudo procesar el documento seleccionado.";
      setCourseErrors((previous) => ({ ...previous, [course.id]: message }));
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

    if (
      existingAssociation &&
      existingAssociation.fileOrigin !== (nextCandidate?.id ?? "")
    ) {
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
    await applyDocumentSelection(course, targetCandidate, null, false);
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button
          variant="primary"
          icon={<Sparkle className="h-4 w-4" weight="bold" />}
          onClick={handleOpenModal}
        >
          Eventos extraídos
        </Button>
      </div>

      {isOpen ? (
        // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
        <dialog
          open
          aria-modal="true"
          aria-labelledby="extracted-events-modal-title"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              setPendingSwitch(null);
              setIsOpen(false);
            }
          }}
          className="fixed inset-0 z-50 m-0 flex h-full w-full max-w-none items-center justify-center border-0 bg-black/50 px-4 py-6 backdrop-blur-xs"
        >
          <Card className="max-h-[90vh] w-full max-w-2xl space-y-4 overflow-y-auto">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2
                  id="extracted-events-modal-title"
                  className="text-lg font-bold text-[var(--text-primary)]"
                >
                  Eventos extraídos
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  Cada materia actualiza sus fechas automáticamente desde su documento asociado.
                  Puedes cambiarlo cuando quieras.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPendingSwitch(null);
                  setIsOpen(false);
                }}
                className="rounded-lg border border-[var(--surface-border)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                Cerrar
              </button>
            </div>

            {courses.length === 0 ? (
              <p className="text-xs text-[var(--text-secondary)]">
                No tienes materias favoritas sincronizadas todavía.
              </p>
            ) : (
              <div className="space-y-3">
                {isLoadingCandidates ? (
                  <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                    <Spinner />
                    <span>Actualizando documentos locales...</span>
                  </div>
                ) : null}

                <ul className="space-y-3">
                  {courses.map((course) => {
                    const color = courseColorById[course.id];
                    const association = associations[course.id] ?? null;
                    const candidates = candidatesByCourseId[course.id] ?? [];
                    const isBusy = busyCourseId === course.id;
                    const errorMessage = courseErrors[course.id];
                    const coursePendingSwitch =
                      pendingSwitch?.courseId === course.id ? pendingSwitch : null;
                    const selectValue =
                      association &&
                      candidates.some((candidate) => candidate.id === association.fileOrigin)
                        ? association.fileOrigin
                        : "";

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
                                ? `${association.documentTitle} · ${association.extractedCount} evaluación(es)`
                                : "Sin documento asociado"}
                            </p>
                          </div>

                          {association ? (
                            <button
                              type="button"
                              disabled={isBusy}
                              aria-label={`Reescanear ${course.name}`}
                              title="Reescanear documento"
                              onClick={() => {
                                void handleRescanCourse(course);
                              }}
                              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] transition hover:text-[var(--text-primary)] disabled:opacity-60"
                            >
                              {isBusy ? (
                                <Spinner />
                              ) : (
                                <ArrowsClockwise className="h-3.5 w-3.5" weight="bold" />
                              )}
                              <span>Reescanear</span>
                            </button>
                          ) : null}
                        </div>

                        <label className="block space-y-1 text-xs text-[var(--text-secondary)]">
                          <span>Documento de evaluaciones</span>
                          <select
                            aria-label={`Documento de evaluaciones para ${course.name}`}
                            disabled={isBusy}
                            value={selectValue}
                            onChange={(event) => {
                              void handleSelectChange(course, event.target.value);
                            }}
                            className="w-full rounded-lg border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] disabled:opacity-60"
                          >
                            <option value="">Sin documento asociado</option>
                            {candidates.map((candidate) => (
                              <option key={candidate.id} value={candidate.id}>
                                {candidate.title}
                                {candidate.detectedDates.length > 0
                                  ? ` (${candidate.detectedDates.length} fecha(s))`
                                  : ""}
                              </option>
                            ))}
                          </select>
                        </label>

                        {coursePendingSwitch ? (
                          <div className="space-y-2 rounded-lg border border-[var(--brand-secondary-border)] bg-[var(--surface-elevated)] p-2.5 text-xs">
                            <p className="text-[var(--text-primary)]">
                              Hay <strong>{coursePendingSwitch.previousEventCount}</strong>{" "}
                              evaluación(es) creadas desde{" "}
                              <strong>{coursePendingSwitch.previousDocumentTitle}</strong>. ¿Qué
                              deseas hacer con ellas?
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
              </div>
            )}
          </Card>
        </dialog>
      ) : null}
    </>
  );
}
