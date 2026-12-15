import type { CanvasCourse, EvaluationCandidate } from "@modulo7/shared";
import { Sparkle } from "@phosphor-icons/react";
import { useEffect, useMemo, useState } from "react";
import { Link, useInRouterContext } from "react-router";
import { rankEvaluationCandidates } from "./candidates.ts";
import { useAiProviderConfig } from "../../../lib/domain/aiConfig.ts";
import { extractPdfTextFromBlob } from "../readFiles/pdfText.ts";
import { requestAiEvaluationExtraction } from "./providers.ts";
import {
  getStoredCourseFrontPage,
  getStoredFileBlob,
  getStoredFilesForCourses,
  getStoredPagesForCourses,
} from "../../../lib/sync/db.ts";
import { useOfflineSyncEnabled } from "../../../lib/ui/preferences/preferencesStore.ts";
import { toast } from "../../../lib/ui/toast/toastStore.ts";
import { Button } from "../../../component/Button.tsx";
import { Card } from "../../../component/Card.tsx";
import { Spinner } from "../../auth/component/Spinner.tsx";
import { AiEvaluationExtractorModal } from "./AiEvaluationExtractorModal.tsx";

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

type ModalMode = "closed" | "missing-provider" | "select-courses" | "extractor";

export function CalendarAiExtractorControl({
  courses,
  courseColorById,
  onEvaluationsSaved,
}: CalendarAiExtractorControlProps) {
  const providerConfig = useAiProviderConfig();
  const offlineSyncEnabled = useOfflineSyncEnabled();
  const [mode, setMode] = useState<ModalMode>("closed");
  const [selectedCourseIds, setSelectedCourseIds] = useState<number[]>([]);
  const [candidatesByCourseId, setCandidatesByCourseId] = useState<
    Record<number, EvaluationCandidate[]>
  >({});
  const [scanningStatus, setScanningStatus] = useState<{
    courseName: string;
    documentTitle?: string;
  } | null>(null);

  const selectedCourses = useMemo(
    () => courses.filter((course) => selectedCourseIds.includes(course.id)),
    [courses, selectedCourseIds],
  );
  const hasMissingCourseCandidates = selectedCourses.some(
    (course) => candidatesByCourseId[course.id] === undefined,
  );
  const allCandidates = selectedCourses.flatMap((course) => candidatesByCourseId[course.id] ?? []);

  function handleOpenExtractor(): void {
    if (!providerConfig) {
      setMode("missing-provider");
      return;
    }

    if (!offlineSyncEnabled) {
      toast.info(
        "Solo se tienen en cuenta documentos guardados localmente. Te recomendamos activar la sincronización local.",
      );
    }

    if (courses.length === 0) {
      setMode("extractor");
      return;
    }

    setSelectedCourseIds(courses.map((course) => course.id));
    setMode("select-courses");
  }

  function toggleCourseSelection(courseId: number): void {
    setSelectedCourseIds((previous) =>
      previous.includes(courseId)
        ? previous.filter((id) => id !== courseId)
        : [...previous, courseId],
    );
  }

  const allCoursesSelected = courses.length > 0 && selectedCourseIds.length === courses.length;

  function handleToggleAllCourses(): void {
    setSelectedCourseIds(allCoursesSelected ? [] : courses.map((course) => course.id));
  }

  useEffect(() => {
    if (mode !== "extractor" || selectedCourses.length === 0) {
      return;
    }

    const missingCourses = selectedCourses.filter(
      (course) => candidatesByCourseId[course.id] === undefined,
    );
    if (missingCourses.length === 0) {
      return;
    }

    let cancelled = false;

    void (async () => {
      try {
        const entries: Array<readonly [number, EvaluationCandidate[]]> = [];
        for (const course of missingCourses) {
          if (cancelled) {
            return;
          }
          setScanningStatus({ courseName: course.name });

          const [frontPage, pages, files] = await Promise.all([
            getStoredCourseFrontPage(course.id),
            getStoredPagesForCourses([course.id]),
            getStoredFilesForCourses([course.id]),
          ]);

          const candidateFiles = [];
          for (const file of files) {
            if (cancelled) {
              return;
            }
            const fileLabel = file.display_name?.trim() || file.filename;
            setScanningStatus({ courseName: course.name, documentTitle: fileLabel });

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
            candidateFiles.push({
              id: `file-${file.id}`,
              filename: file.filename,
              displayName: file.display_name,
              contentType: file["content-type"],
              downloaded: file.cachedOffline,
              ...(pdfBlob ? { blob: pdfBlob } : {}),
              ...(textContent ? { textContent } : {}),
            });
          }

          const ranked = await rankEvaluationCandidates({
            courseId: course.id,
            frontPageHtml: frontPage.found ? frontPage.page?.body : null,
            frontPageTitle: frontPage.found ? frontPage.page?.title : null,
            publicDescription: course.public_description,
            pages: pages.map((page) => ({
              id: `page-${page.url}`,
              title: page.title,
              html: page.body ?? "",
            })),
            files: candidateFiles,
            extractPdfText: (blob) => extractPdfTextFromBlob(blob),
            onProgress: (documentTitle) => {
              if (!cancelled) {
                setScanningStatus({ courseName: course.name, documentTitle });
              }
            },
          });

          entries.push([course.id, ranked] as const);
        }

        if (!cancelled) {
          setCandidatesByCourseId((previous) => {
            const next = { ...previous };
            for (const [courseId, ranked] of entries) {
              next[courseId] = ranked;
            }
            return next;
          });
        }
      } finally {
        if (!cancelled) {
          setScanningStatus(null);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [mode, candidatesByCourseId, selectedCourses]);

  const inRouter = useInRouterContext();

  return (
    <>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button
          variant="primary"
          icon={<Sparkle className="h-4 w-4" weight="bold" />}
          onClick={handleOpenExtractor}
        >
          Extraer eventos
        </Button>
      </div>

      {mode === "missing-provider" ? (
        <dialog
          open
          aria-modal="true"
          aria-labelledby="ai-missing-provider-title"
          className="fixed inset-0 z-50 m-0 flex h-full w-full max-w-none items-center justify-center border-0 bg-black/50 px-4 py-6 backdrop-blur-xs"
        >
          <Card className="w-full max-w-md space-y-4">
            <div className="flex items-start justify-between gap-3">
              <h2
                id="ai-missing-provider-title"
                className="text-lg font-bold text-[var(--text-primary)]"
              >
                Proveedor de IA requerido
              </h2>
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
              Se necesita configurar un proveedor de IA para continuar.
            </p>
            {inRouter ? (
              <div className="flex justify-end">
                <Link
                  to="/settings/ai"
                  onClick={() => {
                    setMode("closed");
                  }}
                  className="inline-flex items-center justify-center rounded-xl bg-[var(--brand-primary)] px-3.5 py-2 text-xs font-semibold text-[var(--brand-primary-fg)] transition hover:bg-[var(--brand-primary-hover)]"
                >
                  Configurar proveedor de IA
                </Link>
              </div>
            ) : null}
          </Card>
        </dialog>
      ) : null}

      {mode === "select-courses" && providerConfig ? (
        <dialog
          open
          aria-modal="true"
          aria-labelledby="ai-select-courses-title"
          className="fixed inset-0 z-50 m-0 flex h-full w-full max-w-none items-center justify-center border-0 bg-black/50 px-4 py-6 backdrop-blur-xs"
        >
          <Card className="max-h-[90vh] w-full max-w-md space-y-4 overflow-y-auto">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2
                  id="ai-select-courses-title"
                  className="text-lg font-bold text-[var(--text-primary)]"
                >
                  Seleccionar materias
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  Elige de cuáles materias quieres extraer fechas de evaluaciones.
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

            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-[var(--text-secondary)]">
                {selectedCourseIds.length} de {courses.length} seleccionada(s)
              </span>
              <button
                type="button"
                onClick={handleToggleAllCourses}
                className="text-xs font-semibold text-[var(--brand-primary)] hover:underline"
              >
                {allCoursesSelected ? "Deseleccionar todas" : "Seleccionar todas"}
              </button>
            </div>

            <ul className="space-y-2">
              {courses.map((course) => {
                const checked = selectedCourseIds.includes(course.id);
                const color = courseColorById[course.id];
                return (
                  <li key={course.id}>
                    <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-card)] px-3 py-2.5 transition hover:border-[var(--brand-secondary-border)]">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => {
                          toggleCourseSelection(course.id);
                        }}
                        className="shrink-0"
                      />
                      {color ? (
                        <span
                          aria-hidden="true"
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: color }}
                        />
                      ) : null}
                      <span className="min-w-0 flex-1 truncate text-sm font-medium text-[var(--text-primary)]">
                        {course.name}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>

            <div className="flex items-center justify-end gap-2 border-t border-[var(--surface-border)]/70 pt-3">
              <button
                type="button"
                onClick={() => {
                  setMode("closed");
                }}
                className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3.5 py-2 text-xs font-semibold text-[var(--text-secondary)] transition hover:text-[var(--text-primary)]"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={selectedCourseIds.length === 0}
                onClick={() => {
                  setMode("extractor");
                }}
                className="rounded-xl bg-[var(--brand-primary)] px-4 py-2 text-xs font-semibold text-[var(--brand-primary-fg)] transition hover:bg-[var(--brand-primary-hover)] disabled:opacity-60"
              >
                Continuar
              </button>
            </div>
          </Card>
        </dialog>
      ) : null}

      {mode === "extractor" && providerConfig ? (
        courses.length === 0 ? (
          <dialog
            open
            aria-modal="true"
            aria-labelledby="ai-no-courses-title"
            className="fixed inset-0 z-50 m-0 flex h-full w-full max-w-none items-center justify-center border-0 bg-black/50 px-4 py-6 backdrop-blur-xs"
          >
            <Card className="w-full max-w-md space-y-4">
              <div className="flex items-start justify-between gap-3">
                <h2
                  id="ai-no-courses-title"
                  className="text-lg font-bold text-[var(--text-primary)]"
                >
                  Sin materias favoritas
                </h2>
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
                No tienes materias favoritas sincronizadas todavía.
              </p>
            </Card>
          </dialog>
        ) : hasMissingCourseCandidates ? (
          <dialog
            open
            aria-modal="true"
            className="fixed inset-0 z-50 m-0 flex h-full w-full max-w-none items-center justify-center border-0 bg-black/50 px-4 py-6 backdrop-blur-xs"
          >
            <Card className="w-full max-w-md space-y-2">
              <div className="flex items-center gap-2.5 text-sm font-medium text-[var(--text-primary)]">
                <Spinner />
                <span>Buscando documentos en tus materias...</span>
              </div>
              {scanningStatus ? (
                <p className="truncate text-xs text-[var(--text-secondary)]">
                  {scanningStatus.courseName}
                  {scanningStatus.documentTitle ? ` — ${scanningStatus.documentTitle}` : ""}
                </p>
              ) : null}
            </Card>
          </dialog>
        ) : allCandidates.length === 0 ? (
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
                para tus materias. Abre una materia primero para sincronizar su contenido.
              </p>
            </Card>
          </dialog>
        ) : (
          <AiEvaluationExtractorModal
            courses={selectedCourses}
            courseColorById={courseColorById}
            candidates={allCandidates}
            providerConfig={providerConfig}
            extractEvaluations={(config, documents, options) =>
              requestAiEvaluationExtraction(config, documents, options)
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
