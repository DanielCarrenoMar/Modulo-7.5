import type { CanvasCourse, EvaluationCandidate } from "@modulo7/shared";
import { Sparkle } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { Link, useInRouterContext } from "react-router";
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
import { Spinner } from "../auth/component/Spinner.tsx";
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

type ModalMode = "closed" | "missing-provider" | "extractor";

export function CalendarAiExtractorControl({
  courses,
  courseColorById,
  onEvaluationsSaved,
}: CalendarAiExtractorControlProps) {
  const providerConfig = useAiProviderConfig();
  const [mode, setMode] = useState<ModalMode>("closed");
  const [candidatesByCourseId, setCandidatesByCourseId] = useState<
    Record<number, EvaluationCandidate[]>
  >({});
  const [isLoadingCandidates, setIsLoadingCandidates] = useState(false);
  const [scanningStatus, setScanningStatus] = useState<{
    courseName: string;
    documentTitle?: string;
  } | null>(null);

  const courseIdsKey = courses.map((course) => course.id).join(",");
  const hasMissingCourseCandidates = courses.some(
    (course) => candidatesByCourseId[course.id] === undefined,
  );
  const allCandidates = courses.flatMap((course) => candidatesByCourseId[course.id] ?? []);

  function handleOpenExtractor(): void {
    if (!providerConfig) {
      setMode("missing-provider");
      return;
    }

    setMode("extractor");
  }

  useEffect(() => {
    if (mode !== "extractor" || courses.length === 0) {
      return;
    }

    const missingCourses = courses.filter(
      (course) => candidatesByCourseId[course.id] === undefined,
    );
    if (missingCourses.length === 0) {
      setIsLoadingCandidates(false);
      return;
    }

    let cancelled = false;
    setIsLoadingCandidates(true);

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
          setIsLoadingCandidates(false);
          setScanningStatus(null);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [mode, courseIdsKey, candidatesByCourseId, courses]);

  const inRouter = useInRouterContext();

  return (
    <>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <button
          type="button"
          onClick={handleOpenExtractor}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--brand-primary)] px-3.5 py-2 text-xs font-semibold text-[var(--brand-primary-fg)] transition hover:bg-[var(--brand-primary-hover)]"
        >
          <Sparkle aria-hidden="true" className="h-4 w-4" weight="bold" />
          Extraer fechas de documentos
        </button>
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
        ) : isLoadingCandidates || hasMissingCourseCandidates ? (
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
            courses={courses}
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
