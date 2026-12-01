import {
  aiEvaluationsToCalendarEvents,
  generateIcsCalendar,
  type AiProviderConfig,
  type EvaluationCandidate,
  type LocalAiEvaluation,
  type StructuredExtractionResult,
} from "@modulo7/shared";
import { useState } from "react";
import type { AiExtractionDocument } from "../../lib/ai/providers.ts";
import { syncCalendarEventsOnWorker } from "../../lib/push/pushApi.ts";
import { mergeAiEvaluations } from "../../lib/storage/db.ts";
import { getStoredPat, getStoredPushPreferences } from "../../lib/storage/preferences.ts";
import { Card } from "../../ui/Card.tsx";

export interface AiEvaluationExtractorModalProps {
  courseId: number;
  courseName: string;
  courseColor?: string;
  candidates: EvaluationCandidate[];
  providerConfig: AiProviderConfig;
  extractEvaluations: (
    config: AiProviderConfig,
    documents: AiExtractionDocument[],
  ) => Promise<StructuredExtractionResult>;
  onSaved?: (evaluations: LocalAiEvaluation[]) => void;
  onClose?: () => void;
}

interface EditableEvaluationDraft {
  id: string;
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

export function AiEvaluationExtractorModal({
  courseId,
  courseName,
  courseColor,
  candidates,
  providerConfig,
  extractEvaluations,
  onSaved,
  onClose,
}: AiEvaluationExtractorModalProps) {
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    candidates.filter((candidate) => candidate.hasDateSignals).map((candidate) => candidate.id),
  );
  const [step, setStep] = useState<"select" | "review">("select");
  const [isExtracting, setIsExtracting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<EditableEvaluationDraft[]>([]);

  function toggleCandidate(candidateId: string): void {
    setSelectedIds((previous) =>
      previous.includes(candidateId)
        ? previous.filter((id) => id !== candidateId)
        : [...previous, candidateId],
    );
  }

  async function handleExtract(): Promise<void> {
    const selectedCandidates = candidates.filter((candidate) => selectedIds.includes(candidate.id));
    if (selectedCandidates.length === 0 || isExtracting) {
      return;
    }

    setErrorMessage(null);
    setIsExtracting(true);
    try {
      const documents: AiExtractionDocument[] = selectedCandidates.map((candidate) => ({
        id: candidate.id,
        title: candidate.title,
        content: candidate.textContent ?? "",
      }));

      const result = await extractEvaluations(providerConfig, documents);
      if (!result.ok) {
        setErrorMessage(result.error);
        return;
      }

      setDrafts(
        result.evaluations.map((evaluation, index) => ({
          id: buildEvaluationId(courseId, index, evaluation.title),
          title: evaluation.title,
          date: evaluation.date,
          weightPercent: evaluation.weightPercent,
          notes: evaluation.notes ?? "",
        })),
      );
      setSavedNotice(null);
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
    setSavedNotice(null);
  }

  function removeDraft(index: number): void {
    setDrafts((previous) => previous.filter((_, currentIndex) => currentIndex !== index));
    setSavedNotice(null);
  }

  function toLocalEvaluations(): LocalAiEvaluation[] {
    return drafts
      .filter((draft) => draft.title.trim().length > 0 && draft.date.trim().length > 0)
      .map((draft) => ({
        id: draft.id,
        courseId,
        courseName,
        title: draft.title.trim(),
        date: draft.date.trim(),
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
            ...(courseColor ? { courseColors: { [courseId]: courseColor } } : {}),
          });
        } catch {
          // Local save already succeeded; keep offline-first behavior.
        }
      }

      setSavedNotice("Evaluaciones guardadas localmente.");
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
      ...(courseColor ? { courseColorById: { [courseId]: courseColor } } : {}),
      maxOverdueMs: Number.POSITIVE_INFINITY,
    });
    const icsContent = generateIcsCalendar(events, {
      calendarName: courseName,
      maxOverdueMs: Number.POSITIVE_INFINITY,
    });
    triggerTemporaryIcsDownload(icsContent, `evaluaciones-${courseId}.ics`);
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
            <p className="text-xs text-[var(--text-secondary)]">{courseName}</p>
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

        {savedNotice ? (
          <output className="block rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
            {savedNotice}
          </output>
        ) : null}

        {step === "select" ? (
          <div className="space-y-3">
            <p className="text-xs text-[var(--text-secondary)]">
              Selecciona los documentos que deseas enviar al modelo ({providerConfig.provider} /{" "}
              {providerConfig.model}):
            </p>

            <ul className="space-y-2">
              {candidates.map((candidate) => {
                const checked = selectedIds.includes(candidate.id);
                return (
                  <li
                    key={candidate.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-[var(--surface-border)] px-3 py-2"
                  >
                    <label className="flex flex-1 cursor-pointer items-center gap-2.5 text-sm text-[var(--text-primary)]">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => {
                          toggleCandidate(candidate.id);
                        }}
                      />
                      <span>{candidate.title}</span>
                    </label>
                    <span className="text-xs text-[var(--text-secondary)]">
                      {candidate.hasDateSignals
                        ? `${candidate.detectedDates.length} fecha(s)`
                        : "Sin fechas detectadas"}
                    </span>
                  </li>
                );
              })}
            </ul>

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

                  <div className="flex items-center justify-between gap-2">
                    <input
                      type="text"
                      aria-label={`Notas evaluación ${index + 1}`}
                      placeholder="Notas opcionales"
                      value={draft.notes}
                      onChange={(event) => {
                        updateDraft(index, { notes: event.target.value });
                      }}
                      className="flex-1 rounded-lg border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                    />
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
