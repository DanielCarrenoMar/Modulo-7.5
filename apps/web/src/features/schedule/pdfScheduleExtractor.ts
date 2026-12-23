import {
  parseScheduleFromPdfPages,
  type ScheduleBlock,
  type ScheduleImportMeta,
  type SchedulePdfPageInput,
  type SchedulePdfTextItem,
} from "@modulo7/shared";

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

export type ExtractSchedulePdfResult =
  | {
      ok: true;
      blocks: ScheduleBlock[];
      meta: ScheduleImportMeta;
      warnings: string[];
    }
  | {
      ok: false;
      error: string;
    };

/**
 * Extracts structured schedule blocks from a user-selected PDF file on-device using PDF.js
 * and the positional schedule parser.
 */
export async function extractScheduleFromPdfFile(file: File): Promise<ExtractSchedulePdfResult> {
  const isPdfType =
    file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
  if (!isPdfType) {
    return {
      ok: false,
      error: "El archivo seleccionado no es un PDF válido (.pdf).",
    };
  }

  let buffer: ArrayBuffer;
  try {
    buffer = await file.arrayBuffer();
  } catch {
    return {
      ok: false,
      error: "No se pudo leer el archivo seleccionado.",
    };
  }

  if (buffer.byteLength === 0) {
    return {
      ok: false,
      error: "El archivo PDF está vacío.",
    };
  }

  const pdfjs = await loadPdfJs();
  let document: Awaited<ReturnType<typeof pdfjs.getDocument>["promise"]>;
  try {
    const loadingTask = pdfjs.getDocument({
      data: new Uint8Array(buffer),
      useWorkerFetch: false,
      isEvalSupported: false,
      verbosity: 0,
    });
    document = await loadingTask.promise;
  } catch {
    return {
      ok: false,
      error:
        "No se pudo abrir el PDF. Puede estar dañado, protegido con contraseña o no ser un archivo PDF válido.",
    };
  }

  try {
    const pages: SchedulePdfPageInput[] = [];
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      const textContent = await page.getTextContent();
      const items: SchedulePdfTextItem[] = [];
      for (const rawItem of textContent.items) {
        if ("str" in rawItem && typeof rawItem.str === "string" && rawItem.str.trim().length > 0) {
          items.push({
            str: rawItem.str,
            x: rawItem.transform[4] ?? 0,
            y: rawItem.transform[5] ?? 0,
            width: typeof rawItem.width === "number" ? rawItem.width : 0,
            height: typeof rawItem.height === "number" ? rawItem.height : 0,
          });
        }
      }
      pages.push({ pageNumber, items });
    }

    const parsed = parseScheduleFromPdfPages(pages);
    if (!parsed.ok) {
      return {
        ok: false,
        error: parsed.error,
      };
    }

    return {
      ok: true,
      blocks: parsed.blocks,
      meta: {
        fileName: file.name,
        importedAt: new Date().toISOString(),
        totalBlocks: parsed.stats.totalBlocks,
        uniqueNrcs: parsed.stats.uniqueNrcs,
        pageCount: parsed.stats.pageCount,
        totalCredits: parsed.stats.totalCredits,
      },
      warnings: parsed.warnings,
    };
  } catch {
    return {
      ok: false,
      error: "Ocurrió un error al analizar el contenido del PDF.",
    };
  } finally {
    await document.destroy();
  }
}
