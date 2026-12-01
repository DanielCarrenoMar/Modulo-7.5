import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import pdfWorkerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";

let workerConfigured = false;

function ensurePdfWorkerConfigured(): void {
  if (workerConfigured) {
    return;
  }
  if (typeof window !== "undefined" && !pdfjs.GlobalWorkerOptions.workerSrc) {
    pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  }
  workerConfigured = true;
}

/**
 * Extracts plain text from all pages of a PDF Blob using pdfjs-dist.
 */
export async function extractPdfTextFromBlob(blob: Blob): Promise<string> {
  ensurePdfWorkerConfigured();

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
      const pageText = textContent.items
        .map((item) => ("str" in item ? item.str : ""))
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      if (pageText) {
        pages.push(pageText);
      }
    }
    return pages.join("\n");
  } finally {
    await document.destroy();
  }
}
