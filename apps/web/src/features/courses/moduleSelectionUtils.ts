import type { CanvasFile } from "@modulo7/shared";
import { getFileExtension } from "../../lib/domain/fileHelpers.ts";
import { getStoredFileBlob } from "../../lib/sync/db.ts";

const BYTES_PER_MEGABYTE = 1024 * 1024;
const pageCountCache = new Map<number, number | null>();

export function isPdfFile(
  file: Pick<CanvasFile, "content-type" | "display_name" | "filename"> | undefined,
): boolean {
  if (!file) {
    return false;
  }
  const mime = (file["content-type"] ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  if (mime === "application/pdf") {
    return true;
  }
  const ext = getFileExtension(file.filename || "") || getFileExtension(file.display_name || "");
  return ext === "pdf";
}

export function formatMegabytes(bytes: number | null | undefined): string {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes < 0) {
    return "—";
  }
  const mb = bytes / BYTES_PER_MEGABYTE;
  return `${mb.toFixed(2)} MB`;
}

export function formatPageCount(pageCount: number | null | undefined): string {
  if (typeof pageCount !== "number" || !Number.isFinite(pageCount) || pageCount <= 0) {
    return "—";
  }
  return `${pageCount} pág.`;
}

export interface SelectionTotals {
  count: number;
  totalBytes: number;
  totalMegabytesLabel: string;
  totalPages: number;
  hasKnownPages: boolean;
  totalPagesLabel: string;
}

export function computeSelectionTotals(
  selectedFiles: readonly CanvasFile[],
  pageCountsByFileId: Readonly<Record<number, number | null | undefined>>,
): SelectionTotals {
  let totalBytes = 0;
  let totalPages = 0;
  let hasKnownPages = false;

  for (const file of selectedFiles) {
    if (typeof file.size === "number" && Number.isFinite(file.size) && file.size > 0) {
      totalBytes += file.size;
    }
    const pages = pageCountsByFileId[file.id];
    if (typeof pages === "number" && Number.isFinite(pages) && pages > 0) {
      totalPages += pages;
      hasKnownPages = true;
    }
  }

  return {
    count: selectedFiles.length,
    totalBytes,
    totalMegabytesLabel: formatMegabytes(totalBytes),
    totalPages,
    hasKnownPages,
    totalPagesLabel: hasKnownPages ? `${totalPages} pág.` : "—",
  };
}

export function buildSharedFilesChatMessage(
  courseName: string,
  courseId: number,
  files: readonly CanvasFile[],
  note?: string,
): string {
  const header =
    files.length === 1
      ? `Archivo compartido de ${courseName}:`
      : `${files.length} archivos compartidos de ${courseName}:`;
  const lines = files.map((file) => {
    const title = file.display_name || file.filename || `Archivo ${file.id}`;
    const size = formatMegabytes(file.size);
    const origin =
      typeof window !== "undefined" && window.location?.origin ? window.location.origin : "";
    const appLink = origin
      ? `${origin}/courses/${courseId}/files/${file.id}`
      : `/courses/${courseId}/files/${file.id}`;
    return `• ${title} (${size}) — ${appLink}`;
  });
  const trimmedNote = note?.trim();
  const sections = [header, ...lines];
  if (trimmedNote) {
    sections.push("", trimmedNote);
  }
  return sections.join("\n");
}

let workerConfigured = false;
let pdfjsPromise: Promise<typeof import("pdfjs-dist/legacy/build/pdf.mjs")> | null = null;

async function loadPdfJs() {
  if (!pdfjsPromise) {
    pdfjsPromise = Promise.all([
      import("pdfjs-dist/legacy/build/pdf.mjs"),
      import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url"),
    ]).then(([pdfjs, workerModule]) => {
      if (!workerConfigured) {
        if (typeof window !== "undefined" && !pdfjs.GlobalWorkerOptions.workerSrc) {
          pdfjs.GlobalWorkerOptions.workerSrc = workerModule.default;
        }
        workerConfigured = true;
      }
      return pdfjs;
    });
  }
  return pdfjsPromise;
}

/**
 * Counts pages in a cached PDF Blob using pdfjs-dist. Returns null if unreadable.
 * Never performs any network request.
 */
export async function extractPdfPageCount(blob: Blob): Promise<number | null> {
  try {
    const pdfjs = await loadPdfJs();
    const buffer = await blob.arrayBuffer();
    const data = new Uint8Array(buffer);
    const loadingTask = pdfjs.getDocument({
      data,
      useWorkerFetch: false,
      isEvalSupported: false,
      verbosity: 0,
    });
    const document = await loadingTask.promise;
    try {
      return document.numPages > 0 ? document.numPages : null;
    } finally {
      await document.destroy();
    }
  } catch {
    return null;
  }
}

/**
 * Resolves the page count of a PDF file strictly from IndexedDB cache.
 * Never downloads files from the network.
 */
export async function getCachedPdfPageCount(file: CanvasFile): Promise<number | null> {
  if (!isPdfFile(file)) {
    return null;
  }
  if (pageCountCache.has(file.id)) {
    return pageCountCache.get(file.id) ?? null;
  }
  const storedBlob = await getStoredFileBlob(file.id);
  if (!storedBlob?.blob) {
    return null;
  }
  const pages = await extractPdfPageCount(storedBlob.blob);
  pageCountCache.set(file.id, pages);
  return pages;
}

export function clearCachedPdfPageCountsForTests(): void {
  pageCountCache.clear();
}
