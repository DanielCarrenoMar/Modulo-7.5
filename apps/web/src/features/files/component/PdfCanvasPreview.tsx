import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { useEffect, useRef, useState } from "react";

interface PdfCanvasPreviewProps {
  blob: Blob;
  displayName: string;
}

export function PdfCanvasPreview({ blob, displayName }: PdfCanvasPreviewProps) {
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
