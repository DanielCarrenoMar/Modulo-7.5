import type { CanvasCourse, EvaluationCandidate } from "@modulo7/shared";
import { Sparkle } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { rankEvaluationCandidates } from "../../lib/ai/candidates.ts";
import { useAiProviderConfig } from "../../lib/ai/config.ts";
import { extractPdfTextFromBlob } from "../../lib/ai/pdfText.ts";
import { requestAiEvaluationExtraction } from "../../lib/ai/providers.ts";
import {
  getStoredCourseFrontPage,
  getStoredFileBlob,
  getStoredFilesForCourses,
  getStoredPagesForCourses,
} from "../../lib/storage/db.ts";
import { Card } from "../../ui/Card.tsx";
import { AiEvaluationExtractorModal } from "./AiEvaluationExtractorModal.tsx";
import { AiProviderConfigForm } from "./AiProviderConfigForm.tsx";

export interface CalendarAiExtractorControlProps {
  courses: readonly CanvasCourse[];
  courseColorById: Readonly<Record<number, string>>;
  onEvaluationsSaved: () => void;
}

const TEXT_FILE_EXTENSIONS = [".txt", ".md", ".csv", ".json", ".html", ".htm"];

function isTextLikeFile(filename: string, contentType?: string): boolean {
  if (contentType?.toLowerCase().startsWith("text/")) {
    return true;
  }
  const lower = filename.toLowerCase();
  return TEXT_FILE_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

function isPdfFile(filename: string, contentType?: string): boolean {
  if (contentType?.toLowerCase().includes("pdf")) {
    return true;
  }
  return filename.toLowerCase().endsWith(".pdf");
}

type ModalMode = "closed" | "config" | "course_select" | "extractor";

export function CalendarAiExtractorControl({
  courses,
  courseColorById,
  onEvaluationsSaved,
}: CalendarAiExtractorControlProps) {
  const providerConfig = useAiProviderConfig();
  const [mode, setMode] = useState<ModalMode>("closed");
  const [selectedCourseId, setSelectedCourseId] = useState<number | null>(null);
  const [candidates, setCandidates] = useState<EvaluationCandidate[]>([]);
  const [isLoadingCandidates, setIsLoadingCandidates] = useState(false);

  const activeCourse =
    courses.find((course) => course.id === selectedCourseId) ?? courses[0] ?? null;

  function handleOpenExtractor(): void {
    if (!providerConfig) {
      setMode("config");
      return;
    }

    if (selectedCourseId === null && courses[0]) {
      setSelectedCourseId(courses[0].id);
    }

    if (courses.length === 1) {
      setMode("extractor");
    } else {
      setMode("course_select");
    }
  }

  useEffect(() => {
    if (mode !== "extractor" || !activeCourse) {
      return;
    }

    let cancelled = false;
    setIsLoadingCandidates(true);

    void (async () => {
      try {
        const [frontPage, pages, files] = await Promise.all([
          getStoredCourseFrontPage(activeCourse.id),
          getStoredPagesForCourses([activeCourse.id]),
          getStoredFilesForCourses([activeCourse.id]),
        ]);

        const candidateFiles = await Promise.all(
          files.map(async (file) => {
            let textContent: string | undefined;
            let pdfBlob: Blob | undefined;
            if (file.cachedOffline) {
              const isText = isTextLikeFile(file.filename, file["content-type"]);
              const isPdf = isPdfFile(file.filename, file["content-type"]);
              if (isText || isPdf) {
                const storedBlob = await getStoredFileBlob(file.id);
                if (storedBlob?.blob) {
                  if (isText) {
                    try {
                      textContent = await storedBlob.blob.text();
                    } catch {
                      textContent = undefined;
                    }
                  } else if (isPdf) {
                    pdfBlob = storedBlob.blob;
                  }
                }
              }
            }
            return {
              id: `file-${file.id}`,
              filename: file.filename,
              displayName: file.display_name,
              contentType: file["content-type"],
              downloaded: file.cachedOffline,
              ...(pdfBlob ? { blob: pdfBlob } : {}),
              ...(textContent ? { textContent } : {}),
            };
          }),
        );

        const ranked = await rankEvaluationCandidates({
          courseId: activeCourse.id,
          frontPageHtml: frontPage.found ? frontPage.page?.body : null,
          frontPageTitle: frontPage.found ? frontPage.page?.title : null,
          publicDescription: activeCourse.public_description,
          pages: pages.map((page) => ({
            id: `page-${page.url}`,
            title: page.title,
            html: page.body ?? "",
          })),
          files: candidateFiles,
          extractPdfText: (blob) => extractPdfTextFromBlob(blob),
        });

        if (!cancelled) {
          setCandidates(ranked);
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
  }, [mode, activeCourse]);

  return (
    <>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <button
          type="button"
          onClick={() => {
            setMode("config");
          }}
          className="inline-flex items-center justify-center rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3 py-2 text-xs font-semibold text-[var(--text-secondary)] transition hover:text-[var(--text-primary)]"
        >
          Configurar IA
        </button>
        <button
          type="button"
          onClick={handleOpenExtractor}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--brand-primary)] px-3.5 py-2 text-xs font-semibold text-[var(--brand-primary-fg)] transition hover:bg-[var(--brand-primary-hover)]"
        >
          <Sparkle aria-hidden="true" className="h-4 w-4" weight="bold" />
          Extraer evaluaciones con IA
        </button>
      </div>

      {mode === "config" ? (
        <dialog
          open
          aria-modal="true"
          aria-labelledby="ai-config-modal-title"
          className="fixed inset-0 z-50 m-0 flex h-full w-full max-w-none items-center justify-center border-0 bg-black/50 px-4 py-6 backdrop-blur-xs"
        >
          <Card className="w-full max-w-md space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2
                  id="ai-config-modal-title"
                  className="text-lg font-bold text-[var(--text-primary)]"
                >
                  Configurar IA (BYOK)
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  Tu API key se guarda solo localmente en este navegador.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setMode("closed");
                }}
                className="rounded-lg border border-[var(--surface-border)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                Cerrar
              </button>
            </div>

            <AiProviderConfigForm
              onSaved={() => {
                if (courses.length === 1) {
                  setSelectedCourseId(courses[0]?.id ?? null);
                  setMode("extractor");
                } else {
                  setMode("course_select");
                }
              }}
            />
          </Card>
        </dialog>
      ) : null}

      {mode === "course_select" ? (
        <dialog
          open
          aria-modal="true"
          aria-labelledby="ai-course-select-title"
          className="fixed inset-0 z-50 m-0 flex h-full w-full max-w-none items-center justify-center border-0 bg-black/50 px-4 py-6 backdrop-blur-xs"
        >
          <Card className="w-full max-w-md space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2
                  id="ai-course-select-title"
                  className="text-lg font-bold text-[var(--text-primary)]"
                >
                  Selecciona una materia
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  Elige la materia favorita de la que deseas extraer evaluaciones.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setMode("closed");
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
                <label className="block space-y-1 text-xs">
                  <span className="font-medium text-[var(--text-secondary)]">Materia</span>
                  <select
                    value={activeCourse?.id ?? ""}
                    onChange={(event) => {
                      setSelectedCourseId(Number(event.target.value));
                    }}
                    className="w-full rounded-xl border border-[var(--surface-border)] bg-[var(--surface-base)] px-3 py-2 text-sm text-[var(--text-primary)]"
                  >
                    {courses.map((course) => (
                      <option key={course.id} value={course.id}>
                        {course.name}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="flex items-center justify-end gap-2 border-t border-[var(--surface-border)]/70 pt-3">
                  <button
                    type="button"
                    onClick={() => {
                      setMode("extractor");
                    }}
                    className="rounded-xl bg-[var(--brand-primary)] px-4 py-2 text-xs font-semibold text-[var(--brand-primary-fg)] transition hover:bg-[var(--brand-primary-hover)]"
                  >
                    Continuar
                  </button>
                </div>
              </div>
            )}
          </Card>
        </dialog>
      ) : null}

      {mode === "extractor" && providerConfig && activeCourse ? (
        isLoadingCandidates ? (
          <dialog
            open
            aria-modal="true"
            className="fixed inset-0 z-50 m-0 flex h-full w-full max-w-none items-center justify-center border-0 bg-black/50 px-4 py-6 backdrop-blur-xs"
          >
            <Card className="w-full max-w-md space-y-3">
              <p className="text-sm font-medium text-[var(--text-primary)]">
                Buscando documentos en {activeCourse.name}...
              </p>
            </Card>
          </dialog>
        ) : candidates.length === 0 ? (
          <dialog
            open
            aria-modal="true"
            aria-labelledby="ai-no-candidates-title"
            className="fixed inset-0 z-50 m-0 flex h-full w-full max-w-none items-center justify-center border-0 bg-black/50 px-4 py-6 backdrop-blur-xs"
          >
            <Card className="w-full max-w-md space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2
                    id="ai-no-candidates-title"
                    className="text-lg font-bold text-[var(--text-primary)]"
                  >
                    Sin documentos disponibles
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)]">{activeCourse.name}</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setMode("closed");
                  }}
                  className="rounded-lg border border-[var(--surface-border)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  Cerrar
                </button>
              </div>
              <p className="text-xs text-[var(--text-secondary)]">
                No se encontraron documentos (sílabo, páginas o archivos) sincronizados localmente
                para esta materia. Abre la materia primero para sincronizar su contenido.
              </p>
            </Card>
          </dialog>
        ) : (
          <AiEvaluationExtractorModal
            courseId={activeCourse.id}
            courseName={activeCourse.name}
            courseColor={courseColorById[activeCourse.id]}
            candidates={candidates}
            providerConfig={providerConfig}
            extractEvaluations={(config, documents) =>
              requestAiEvaluationExtraction(config, documents)
            }
            onSaved={() => {
              onEvaluationsSaved();
            }}
            onClose={() => {
              setMode("closed");
            }}
          />
        )
      ) : null}
    </>
  );
}
