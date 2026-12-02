import {
  aiEvaluationsToCalendarEvents,
  generateIcsCalendar,
  normalizeDateOnlyToUtcMinus4,
  type AiProviderConfig,
  type CanvasCourse,
  type EvaluationCandidate,
  type LocalAiEvaluation,
  type StructuredExtractionResult,
} from "@modulo7/shared";
import { useState } from "react";
import type {
  AiExtractionDocument,
  AiExtractionRequestOptions,
} from "../../lib/ai/providers.ts";
import { syncCalendarEventsOnWorker } from "../../lib/push/pushApi.ts";
import { mergeAiEvaluations } from "../../lib/storage/db.ts";
import { getStoredPat, getStoredPushPreferences } from "../../lib/storage/preferences.ts";
import { Card } from "../../ui/Card.tsx";
import { FileItemRow } from "../../ui/FileItemRow.tsx";

export interface AiEvaluationExtractorModalProps {
  courseId?: number;
  courseName?: string;
  courseColor?: string;
  courses?: readonly CanvasCourse[];
  courseColorById?: Readonly<Record<number, string>>;
  candidates: EvaluationCandidate[];
  providerConfig: AiProviderConfig;
  extractEvaluations: (
    config: AiProviderConfig,
    documents: AiExtractionDocument[],
    options?: Pick<AiExtractionRequestOptions, "courseName">,
  ) => Promise<StructuredExtractionResult>;
  onSaved?: (evaluations: LocalAiEvaluation[]) => void;
  onClose?: () => void;
}

interface EditableEvaluationDraft {
  id: string;
  courseId: number;
  courseName: string;
  title: string;
  date: string;
  weightPercent: number | null;
  notes: string;
}

function buildEvaluationId(courseId: number, index: number, title: string): string {
  const slug = title
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${courseId}-${index + 1}-${slug || "eval"}`;
}

function triggerTemporaryIcsDownload(icsContent: string, filename: string): void {
  const blob = Reflect.construct(Blob, [
    [icsContent],
    { type: "text/calendar;charset=utf-8" },
  ]) as Blob;
  const blobUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.setAttribute("href", blobUrl);
  anchor.setAttribute("download", filename);
  anchor.click();
  URL.revokeObjectURL(blobUrl);
}

function getDefaultSelectedCandidateIds(candidates: readonly EvaluationCandidate[]): string[] {
  const bestByCourseId = new Map<number, EvaluationCandidate>();
  for (const candidate of candidates) {
    if (candidate.detectedDates.length === 0) {
      continue;
    }
    const currentBest = bestByCourseId.get(candidate.courseId);
    if (!currentBest || candidate.detectedDates.length > currentBest.detectedDates.length) {
      bestByCourseId.set(candidate.courseId, candidate);
    }
  }
  return Array.from(bestByCourseId.values(), (candidate) => candidate.id);
}

interface SelectableFileCandidateRowProps {
  candidate: EvaluationCandidate;
  checked: boolean;
  onToggle: () => void;
}

function SelectableFileCandidateRow({
  candidate,
  checked,
  onToggle,
}: SelectableFileCandidateRowProps) {
  return (
    <li>
      <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-card)] px-3 py-2.5 transition hover:border-[var(--brand-secondary-border)]">
        <input type="checkbox" checked={checked} onChange={onToggle} className="shrink-0" />
        <FileItemRow
          as="div"
          title={candidate.title}
          className="flex min-w-0 flex-1 items-center justify-between gap-2 text-sm text-[var(--text-primary)]"
          trailing={
            <span className="shrink-0 text-xs font-medium text-[var(--text-secondary)]">
              {`${candidate.detectedDates.length} fecha(s)`}
            </span>
          }
        />
      </label>
    </li>
  );
}

export function AiEvaluationExtractorModal({
  courseId,
  courseName,
  courseColor,
  courses,
  courseColorById,
  candidates,
  providerConfig,
  extractEvaluations,
  onSaved,
  onClose,
}: AiEvaluationExtractorModalProps) {
  const visibleCandidates = candidates.filter((candidate) => candidate.detectedDates.length > 0);
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    getDefaultSelectedCandidateIds(visibleCandidates),
  );
  const [step, setStep] = useState<"select" | "review">("select");
  const [isExtracting, setIsExtracting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<EditableEvaluationDraft[]>([]);

  const courseNameById = new Map<number, string>();
  if (courseId !== undefined && courseName) {
    courseNameById.set(courseId, courseName);
  }
  for (const course of courses ?? []) {
    courseNameById.set(course.id, course.name);
  }

  const resolvedColorById: Record<number, string> = { ...(courseColorById ?? {}) };
  if (courseId !== undefined && courseColor) {
    resolvedColorById[courseId] = courseColor;
  }

  const groupedCandidates: Array<{
    courseId: number;
    courseName: string;
    items: EvaluationCandidate[];
  }> = [];
  const seenCourseIds = new Set<number>();
  const orderedCourseIds =
    courses && courses.length > 0
      ? courses.map((course) => course.id)
      : visibleCandidates.map((candidate) => candidate.courseId);

  for (const id of orderedCourseIds) {
    if (seenCourseIds.has(id)) {
      continue;
    }
    seenCourseIds.add(id);
    const items = visibleCandidates.filter((candidate) => candidate.courseId === id);
    if (items.length > 0) {
      groupedCandidates.push({
        courseId: id,
        courseName: courseNameById.get(id) ?? `Materia ${id}`,
        items,
      });
    }
  }
  // Include any candidate whose courseId was not in courses
  for (const candidate of visibleCandidates) {
    if (!seenCourseIds.has(candidate.courseId)) {
      seenCourseIds.add(candidate.courseId);
      groupedCandidates.push({
        courseId: candidate.courseId,
        courseName: courseNameById.get(candidate.courseId) ?? `Materia ${candidate.courseId}`,
        items: visibleCandidates.filter((item) => item.courseId === candidate.courseId),
      });
    }
  }

  const headerSubtitle =
    courseName ??
    (courses && courses.length > 0
      ? `${courses.length} materia(s) favorita(s)`
      : "Evaluaciones detectadas");

  function toggleCandidate(candidateId: string): void {
    setSelectedIds((previous) =>
      previous.includes(candidateId)
        ? previous.filter((id) => id !== candidateId)
        : [...previous, candidateId],
    );
  }

  async function handleExtract(): Promise<void> {
    const selectedCandidates = visibleCandidates.filter((candidate) =>
      selectedIds.includes(candidate.id),
    );
    if (selectedCandidates.length === 0 || isExtracting) {
      return;
    }

    setErrorMessage(null);
    setIsExtracting(true);
    try {
      const candidatesByCourse = new Map<number, EvaluationCandidate[]>();
      for (const candidate of selectedCandidates) {
        const list = candidatesByCourse.get(candidate.courseId) ?? [];
        list.push(candidate);
        candidatesByCourse.set(candidate.courseId, list);
      }

      const nextDrafts: EditableEvaluationDraft[] = [];
      for (const [targetCourseId, courseCandidates] of candidatesByCourse.entries()) {
        const documents: AiExtractionDocument[] = courseCandidates.map((candidate) => ({
          id: candidate.id,
          title: candidate.title,
          content: candidate.textContent ?? "",
        }));

        const targetCourseName = courseNameById.get(targetCourseId) ?? `Materia ${targetCourseId}`;
        const result = await extractEvaluations(providerConfig, documents, {
          courseName: targetCourseName,
        });
        if (!result.ok) {
          setErrorMessage(result.error);
          return;
        }

        result.evaluations.forEach((evaluation, index) => {
          nextDrafts.push({
            id: buildEvaluationId(targetCourseId, index, evaluation.title),
            courseId: targetCourseId,
            courseName: targetCourseName,
            title: evaluation.title,
            date: evaluation.date,
            weightPercent: evaluation.weightPercent,
            notes: evaluation.notes ?? "",
          });
        });
      }

      setDrafts(nextDrafts);
      setStep("review");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Error al extraer evaluaciones";
      setErrorMessage(message);
    } finally {
      setIsExtracting(false);
    }
  }

  function updateDraft(index: number, patch: Partial<EditableEvaluationDraft>): void {
    setDrafts((previous) =>
      previous.map((item, currentIndex) => (currentIndex === index ? { ...item, ...patch } : item)),
    );
  }

  function removeDraft(index: number): void {
    setDrafts((previous) => previous.filter((_, currentIndex) => currentIndex !== index));
  }

  function toLocalEvaluations(): LocalAiEvaluation[] {
    return drafts
      .filter((draft) => draft.title.trim().length > 0 && draft.date.trim().length > 0)
      .map((draft) => ({
        id: draft.id,
        courseId: draft.courseId,
        courseName: draft.courseName,
        title: draft.title.trim(),
        date: normalizeDateOnlyToUtcMinus4(draft.date),
        weightPercent: draft.weightPercent,
        ...(draft.notes.trim().length > 0 ? { notes: draft.notes.trim() } : {}),
      }));
  }

  async function handleSave(): Promise<void> {
    if (isSaving) {
      return;
    }
    const evaluations = toLocalEvaluations();
    if (evaluations.length === 0) {
      setErrorMessage("Debe haber al menos una evaluación válida para guardar.");
      return;
    }

    const preferences = getStoredPushPreferences();
    const pat = getStoredPat();

    setErrorMessage(null);
    setIsSaving(true);
    try {
      const merged = await mergeAiEvaluations(evaluations);
      onSaved?.(evaluations);

      if (preferences.calendarFeedEnabled && pat) {
        try {
          await syncCalendarEventsOnWorker(pat, {
            aiEvaluations: merged,
            ...(Object.keys(resolvedColorById).length > 0
              ? { courseColors: resolvedColorById }
              : {}),
          });
        } catch {
          // Local save already succeeded; keep offline-first behavior.
        }
      }

      onClose?.();
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "No se pudieron guardar los cambios.";
      setErrorMessage(message);
    } finally {
      setIsSaving(false);
    }
  }

  function handleAddToCalendar(): void {
    const evaluations = toLocalEvaluations();
    if (evaluations.length === 0) {
      return;
    }

    const events = aiEvaluationsToCalendarEvents(evaluations, {
      ...(Object.keys(resolvedColorById).length > 0 ? { courseColorById: resolvedColorById } : {}),
      maxOverdueMs: Number.POSITIVE_INFINITY,
    });
    const icsContent = generateIcsCalendar(events, {
      calendarName: courseName ?? "Evaluaciones Módulo 7",
      maxOverdueMs: Number.POSITIVE_INFINITY,
    });
    const fileSuffix = courseId !== undefined ? String(courseId) : "materias";
    triggerTemporaryIcsDownload(icsContent, `evaluaciones-${fileSuffix}.ics`);
  }

  return (
    <dialog
      open
      aria-modal="true"
      aria-labelledby="ai-extractor-modal-title"
      className="fixed inset-0 z-50 m-0 flex h-full w-full max-w-none items-center justify-center border-0 bg-black/50 px-4 py-6 backdrop-blur-xs"
    >
      <Card className="max-h-[90vh] w-full max-w-2xl space-y-4 overflow-y-auto">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2
              id="ai-extractor-modal-title"
              className="text-lg font-bold text-[var(--text-primary)]"
            >
              Extraer evaluaciones con IA
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">{headerSubtitle}</p>
          </div>
          {onClose ? (
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[var(--surface-border)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              Cerrar
            </button>
          ) : null}
        </div>

        {errorMessage ? (
          <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
            {errorMessage}
          </p>
        ) : null}

        {step === "select" ? (
          visibleCandidates.length === 0 ? (
            <p className="text-xs text-[var(--text-secondary)]">
              No se detectaron fechas en los documentos disponibles de esta materia.
            </p>
          ) : (
            <div className="space-y-4">
              <p className="text-xs text-[var(--text-secondary)]">
                Selecciona los documentos que deseas enviar al modelo ({providerConfig.provider} /{" "}
                {providerConfig.model}):
              </p>

              <div className="space-y-4">
                {groupedCandidates.map((group) => (
                  <div key={group.courseId} className="space-y-2">
                    <h3 className="text-xs font-semibold tracking-wide text-[var(--text-secondary)] uppercase">
                      {group.courseName}
                    </h3>
                    <ul className="space-y-2">
                      {group.items.map((candidate) => (
                        <SelectableFileCandidateRow
                          key={candidate.id}
                          candidate={candidate}
                          checked={selectedIds.includes(candidate.id)}
                          onToggle={() => {
                            toggleCandidate(candidate.id);
                          }}
                        />
                      ))}
                    </ul>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-[var(--surface-border)]/70 pt-3">
                <button
                  type="button"
                  disabled={selectedIds.length === 0 || isExtracting}
                  onClick={() => {
                    void handleExtract();
                  }}
                  className="rounded-xl bg-[var(--brand-primary)] px-4 py-2 text-xs font-semibold text-[var(--brand-primary-fg)] transition hover:bg-[var(--brand-primary-hover)] disabled:opacity-60"
                >
                  {isExtracting ? "Extrayendo..." : "Extraer"}
                </button>
              </div>
            </div>
          )
        ) : (
          <div className="space-y-3">
            <p className="text-xs text-[var(--text-secondary)]">
              Revisa y edita las evaluaciones detectadas antes de guardarlas:
            </p>

            <div className="space-y-3">
              {drafts.map((draft, index) => (
                <div
                  key={draft.id}
                  className="space-y-2 rounded-xl border border-[var(--surface-border)] p-3"
                >
                  <p className="text-xs font-semibold text-[var(--text-secondary)]">
                    {draft.courseName}
                  </p>
                  <div className="grid gap-2 sm:grid-cols-3">
                    <label className="space-y-1 text-xs text-[var(--text-secondary)]">
                      <span>Título</span>
                      <input
                        type="text"
                        aria-label={`Título evaluación ${index + 1}`}
                        value={draft.title}
                        onChange={(event) => {
                          updateDraft(index, { title: event.target.value });
                        }}
                        className="w-full rounded-lg border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                      />
                    </label>

                    <label className="space-y-1 text-xs text-[var(--text-secondary)]">
                      <span>Fecha</span>
                      <input
                        type="text"
                        aria-label={`Fecha evaluación ${index + 1}`}
                        value={draft.date}
                        onChange={(event) => {
                          updateDraft(index, { date: event.target.value });
                        }}
                        className="w-full rounded-lg border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                      />
                    </label>

                    <label className="space-y-1 text-xs text-[var(--text-secondary)]">
                      <span>Porcentaje (%)</span>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        aria-label={`Porcentaje evaluación ${index + 1}`}
                        value={draft.weightPercent === null ? "" : String(draft.weightPercent)}
                        onChange={(event) => {
                          const raw = event.target.value.trim();
                          if (raw === "") {
                            updateDraft(index, { weightPercent: null });
                            return;
                          }
                          const parsed = Number(raw);
                          if (Number.isFinite(parsed)) {
                            updateDraft(index, { weightPercent: parsed });
                          }
                        }}
                        className="w-full rounded-lg border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                      />
                    </label>
                  </div>

                  <div className="flex items-end justify-between gap-2">
                    <label className="flex-1 space-y-1 text-xs text-[var(--text-secondary)]">
                      <span>Descripción</span>
                      <textarea
                        rows={2}
                        aria-label={`Descripción evaluación ${index + 1}`}
                        placeholder="Semana y temas a evaluar o actividad a realizar"
                        value={draft.notes}
                        onChange={(event) => {
                          updateDraft(index, { notes: event.target.value });
                        }}
                        className="w-full resize-y rounded-lg border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                      />
                    </label>
                    <button
                      type="button"
                      aria-label={`Eliminar evaluación ${index + 1}`}
                      onClick={() => {
                        removeDraft(index);
                      }}
                      className="rounded-lg border border-[var(--surface-border)] px-2.5 py-1.5 text-xs text-red-600 hover:bg-red-50"
                    >
                      Quitar
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--surface-border)]/70 pt-3">
              <button
                type="button"
                onClick={() => {
                  setStep("select");
                }}
                className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3.5 py-2 text-xs font-semibold text-[var(--text-secondary)]"
              >
                Volver
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleAddToCalendar}
                  disabled={drafts.length === 0}
                  className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] disabled:opacity-60"
                >
                  Agregar al calendario
                </button>
                <button
                  type="button"
                  disabled={isSaving || drafts.length === 0}
                  onClick={() => {
                    void handleSave();
                  }}
                  className="rounded-xl bg-[var(--brand-primary)] px-4 py-2 text-xs font-semibold text-[var(--brand-primary-fg)] transition hover:bg-[var(--brand-primary-hover)] disabled:opacity-60"
                >
                  {isSaving ? "Guardando..." : "Guardar"}
                </button>
              </div>
            </div>
          </div>
        )}
      </Card>
    </dialog>
  );
}
