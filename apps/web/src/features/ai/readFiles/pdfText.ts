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
 * Extracts text from all pages of a PDF Blob using pdfjs-dist, preserving
 * line breaks across rows and blocks so structured tables remain parseable.
 */
export async function extractPdfTextFromBlob(blob: Blob): Promise<string> {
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
    const pages: string[] = [];
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      const textContent = await page.getTextContent();
      const lines: string[] = [];
      let currentLine = "";
      let lastY: number | null = null;

      for (const item of textContent.items) {
        if (!("str" in item)) {
          continue;
        }
        const text = item.str;
        const y = Array.isArray(item.transform) ? item.transform[5] : undefined;
        const movedToNewRow =
          lastY !== null && typeof y === "number" && Math.abs(y - lastY) > 4;

        if (movedToNewRow && currentLine.trim().length > 0) {
          lines.push(currentLine.replace(/[ \t]+/g, " ").trim());
          currentLine = "";
        }

        if (text.length > 0) {
          currentLine = currentLine.length > 0 ? `${currentLine} ${text}` : text;
        }

        if (item.hasEOL && currentLine.trim().length > 0) {
          lines.push(currentLine.replace(/[ \t]+/g, " ").trim());
          currentLine = "";
          lastY = null;
        } else if (typeof y === "number") {
          lastY = y;
        }
      }

      if (currentLine.trim().length > 0) {
        lines.push(currentLine.replace(/[ \t]+/g, " ").trim());
      }

      const pageText = lines.join("\n").trim();
      if (pageText) {
        pages.push(pageText);
      }
    }
    return pages.join("\n");
  } finally {
    await document.destroy();
  }
}
