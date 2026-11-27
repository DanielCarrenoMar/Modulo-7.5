import type { CanvasFile } from "@modulo7/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router";
import { useHeaderTitle } from "../../app/layout/AppShell.tsx";
import { createCanvasClient } from "../../lib/canvas/client.ts";
import { canvasQueryKeys } from "../../lib/canvas/queries.ts";
import { getNavigatorOnline } from "../../lib/pwa/connectivity.ts";
import { getStoredFileBlob, getStoredFileById } from "../../lib/storage/db.ts";
import { usePat } from "../../lib/storage/preferences.ts";
import { downloadAndCacheFile } from "../../lib/sync/offlineSync.ts";
import { BackLink } from "../../ui/BackLink.tsx";
import { Card } from "../../ui/Card.tsx";
import { EmptyState } from "../../ui/EmptyState.tsx";
import { classifyFileKind, formatBytes, shareOrDownloadBlob } from "./fileHelpers.ts";

interface LoadedFileResource {
  displayName: string;
  mimeType: string;
  sizeBytes: number;
  blob: Blob | null;
  objectUrl: string | null;
  quotaExceeded: boolean;
  downloadFailed: boolean;
  downloadErrorDetail?: string;
}

async function loadFileResource(
  token: string,
  courseId: number,
  fileId: number,
): Promise<LoadedFileResource | null> {
  const [storedBlob, storedFile] = await Promise.all([
    getStoredFileBlob(fileId),
    getStoredFileById(fileId),
  ]);

  if (storedBlob) {
    const displayName = storedFile?.display_name ?? storedBlob.displayName;
    const mimeType = storedFile?.["content-type"] ?? storedBlob.mimeType;
    const kind = classifyFileKind(mimeType, displayName);
    const objectUrl =
      kind === "image" && typeof URL.createObjectURL === "function"
        ? URL.createObjectURL(storedBlob.blob)
        : null;

    return {
      displayName,
      mimeType,
      sizeBytes: storedBlob.sizeBytes,
      blob: storedBlob.blob,
      objectUrl,
      quotaExceeded: false,
      downloadFailed: false,
    };
  }

  let fileMeta: CanvasFile | null = storedFile;
  if (!fileMeta && getNavigatorOnline() && token) {
    const client = createCanvasClient(token);
    try {
      fileMeta = await client.getCourseFile(courseId, fileId);
    } catch {
      try {
        fileMeta = await client.getFile(fileId);
      } catch {
        fileMeta = null;
      }
    }
  }

  if (!fileMeta) {
    return null;
  }

  if (!getNavigatorOnline() || !token) {
    return {
      displayName: fileMeta.display_name,
      mimeType: fileMeta["content-type"],
      sizeBytes: fileMeta.size,
      blob: null,
      objectUrl: null,
      quotaExceeded: false,
      downloadFailed: false,
    };
  }

  const downloadResult = await downloadAndCacheFile(token, courseId, fileMeta);
  if (!downloadResult.ok) {
    return {
      displayName: fileMeta.display_name,
      mimeType: fileMeta["content-type"],
      sizeBytes: fileMeta.size,
      blob: null,
      objectUrl: null,
      quotaExceeded: downloadResult.error === "quota_exceeded",
      downloadFailed: downloadResult.error !== "quota_exceeded",
      downloadErrorDetail: downloadResult.message,
    };
  }

  const kind = classifyFileKind(downloadResult.contentType, fileMeta.display_name);
  const objectUrl =
    kind === "image" && typeof URL.createObjectURL === "function"
      ? URL.createObjectURL(downloadResult.blob)
      : null;

  return {
    displayName: fileMeta.display_name,
    mimeType: downloadResult.contentType,
    sizeBytes: fileMeta.size > 0 ? fileMeta.size : downloadResult.blob.size,
    blob: downloadResult.blob,
    objectUrl,
    quotaExceeded: false,
    downloadFailed: false,
  };
}

interface PdfCanvasPreviewProps {
  blob: Blob;
  displayName: string;
}

function PdfCanvasPreview({ blob, displayName }: PdfCanvasPreviewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [renderError, setRenderError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let activeRenderTask: { cancel: () => void } | null = null;
    let activeLoadingTask: { destroy: () => Promise<void> } | null = null;

    async function renderPdfPage() {
      const canvas = canvasRef.current;
      if (!canvas || typeof canvas.getContext !== "function") {
        return;
      }
      const context = canvas.getContext("2d");
      if (!context) {
        return;
      }

      try {
        const pdfjs = await import("pdfjs-dist");
        pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

        const buffer = await blob.arrayBuffer();
        const bytes = Reflect.construct(Uint8Array, [buffer]) as Uint8Array;
        const loadingTask = pdfjs.getDocument({ data: bytes });
        activeLoadingTask = loadingTask;
        const pdfDoc = await loadingTask.promise;

        if (cancelled) {
          await loadingTask.destroy();
          return;
        }

        const pageCount = Math.max(1, pdfDoc.numPages);
        const safePage = Math.min(Math.max(1, currentPage), pageCount);
        setTotalPages(pageCount);
        setRenderError(null);

        const page = await pdfDoc.getPage(safePage);
        if (cancelled) {
          return;
        }

        const baseViewport = page.getViewport({ scale: 1 });
        const containerWidth = containerRef.current?.clientWidth ?? 360;
        const targetWidth = Math.max(240, containerWidth - 16);
        const cssScale = targetWidth / baseViewport.width;
        const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);

        const viewport = page.getViewport({ scale: cssScale * pixelRatio });
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        canvas.style.width = `${Math.floor(baseViewport.width * cssScale)}px`;
        canvas.style.height = `${Math.floor(baseViewport.height * cssScale)}px`;

        const renderTask = page.render({ canvas, canvasContext: context, viewport });
        activeRenderTask = renderTask;
        await renderTask.promise;
      } catch (error) {
        if (cancelled) {
          return;
        }
        const name =
          error && typeof error === "object" && "name" in error ? String(error.name) : "";
        if (name !== "RenderingCancelledException") {
          setRenderError("No se pudo previsualizar este documento.");
        }
      }
    }

    void renderPdfPage();
    return () => {
      cancelled = true;
      activeRenderTask?.cancel();
      if (activeLoadingTask) {
        void activeLoadingTask.destroy();
      }
    };
  }, [blob, currentPage]);

  return (
    <section
      aria-label={`Visor PDF: ${displayName}`}
      className="space-y-3 rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-card)] p-4 shadow-xs"
    >
      <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
        <span className="truncate font-semibold text-[var(--text-primary)]">
          Documento integrado
        </span>
        <span className="shrink-0">
          Página {currentPage} de {totalPages}
        </span>
      </div>

      <div
        ref={containerRef}
        className="overflow-auto rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] p-2"
      >
        {renderError ? (
          <p role="alert" className="py-6 text-center text-xs text-[var(--danger)]">
            {renderError}
          </p>
        ) : (
          <canvas ref={canvasRef} className="mx-auto block max-w-full rounded-lg bg-white" />
        )}
      </div>

      {totalPages > 1 ? (
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            disabled={currentPage <= 1}
            onClick={() => {
              setCurrentPage((prev) => Math.max(1, prev - 1));
            }}
            className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] transition hover:border-[var(--brand-secondary)] disabled:opacity-45"
          >
            Anterior
          </button>
          <button
            type="button"
            disabled={currentPage >= totalPages}
            onClick={() => {
              setCurrentPage((prev) => Math.min(totalPages, prev + 1));
            }}
            className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] transition hover:border-[var(--brand-secondary)] disabled:opacity-45"
          >
            Siguiente
          </button>
        </div>
      ) : null}
    </section>
  );
}

export function FileViewerPage() {
  const token = usePat() ?? "";
  const queryClient = useQueryClient();
  const params = useParams();
  const courseId = Number(params.courseId);
  const fileId = Number(params.fileId);
  const [shareError, setShareError] = useState<string | null>(null);

  const fileQuery = useQuery({
    queryKey: ["offline", "file-viewer", courseId, fileId, token],
    queryFn: async () => {
      const resource = await loadFileResource(token, courseId, fileId);
      if (resource?.blob) {
        void queryClient.invalidateQueries({
          queryKey: canvasQueryKeys.courseCachedFileIds(courseId),
        });
        void queryClient.invalidateQueries({ queryKey: canvasQueryKeys.storageUsage() });
      }
      return resource;
    },
    gcTime: 0,
    staleTime: 0,
  });

  const resource = fileQuery.data;
  const objectUrl = resource?.objectUrl ?? null;

  useEffect(() => {
    return () => {
      if (objectUrl && typeof URL.revokeObjectURL === "function") {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [objectUrl]);

  const fileKind = resource ? classifyFileKind(resource.mimeType, resource.displayName) : null;
  useHeaderTitle(fileKind === "pdf" ? undefined : resource?.displayName);

  async function handleShareOrOpen() {
    if (!resource?.blob) {
      return;
    }
    setShareError(null);
    try {
      await shareOrDownloadBlob(resource.blob, resource.displayName, resource.mimeType);
    } catch {
      setShareError("No se pudo abrir ni compartir el archivo.");
    }
  }

  return (
    <section className="space-y-4">
      <BackLink to={`/courses/${courseId}`} label="Volver al curso" />

      {fileQuery.isPending ? (
        <p className="text-sm text-[var(--text-secondary)]">Cargando archivo...</p>
      ) : !resource ? (
        <EmptyState title="No se encontró este archivo" />
      ) : resource.quotaExceeded ? (
        <Card className="space-y-2 border-[var(--danger-border)] bg-[var(--danger-soft)]">
          <div role="alert" className="space-y-2">
            <p className="text-sm font-semibold text-[var(--danger)]">
              Espacio insuficiente en el dispositivo
            </p>
            <p className="text-xs text-[var(--text-secondary)]">
              No se pudo guardar el archivo offline por límite de cuota. Puedes liberar espacio en
              Ajustes.
            </p>
          </div>
        </Card>
      ) : !resource.blob && resource.downloadFailed ? (
        <Card className="space-y-3">
          <div>
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              {resource.displayName}
            </h2>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              No se pudo descargar el archivo desde Módulo 7.
              {resource.downloadErrorDetail ? ` (${resource.downloadErrorDetail})` : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              void fileQuery.refetch();
            }}
            className="w-full rounded-xl bg-[var(--brand-primary)] px-4 py-2.5 text-sm font-semibold text-[var(--brand-primary-fg)] transition hover:bg-[var(--brand-primary-hover)]"
          >
            Reintentar descarga
          </button>
        </Card>
      ) : !resource.blob ? (
        <EmptyState
          title="Archivo no disponible sin conexión"
          description="Conéctate a internet para descargar este archivo y consultarlo offline."
        />
      ) : (
        <div className="space-y-4">
          {fileKind === "pdf" ? (
            <PdfCanvasPreview blob={resource.blob} displayName={resource.displayName} />
          ) : null}

          {fileKind === "image" && resource.objectUrl ? (
            <section
              aria-label={`Visor de imagen: ${resource.displayName}`}
              className="space-y-3 rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-card)] p-4 shadow-xs"
            >
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                {resource.displayName}
              </p>
              <img
                src={resource.objectUrl}
                alt={resource.displayName}
                className="mx-auto max-h-[65vh] w-auto rounded-xl object-contain"
              />
            </section>
          ) : null}

          {fileKind === "shareable" ? (
            <Card className="space-y-3">
              <div>
                <h2 className="text-base font-semibold text-[var(--text-primary)]">
                  {resource.displayName}
                </h2>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  {formatBytes(resource.sizeBytes)} • Disponible sin conexión
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  void handleShareOrOpen();
                }}
                className="w-full rounded-xl bg-[var(--brand-primary)] px-4 py-2.5 text-sm font-semibold text-[var(--brand-primary-fg)] transition hover:bg-[var(--brand-primary-hover)]"
              >
                Abrir / Compartir
              </button>
              {shareError ? (
                <p role="alert" className="text-xs text-[var(--danger)]">
                  {shareError}
                </p>
              ) : null}
            </Card>
          ) : (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  void handleShareOrOpen();
                }}
                className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface-card)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:border-[var(--brand-secondary)]"
              >
                Abrir / Compartir
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
