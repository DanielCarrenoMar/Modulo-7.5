export interface PdfTextItemBox {
  str: string;
  /** Left X in PDF page coordinates (origin bottom-left). */
  x: number;
  /** Baseline/bottom Y in PDF page coordinates (origin bottom-left). */
  y: number;
  width: number;
  height: number;
}

export interface PdfExerciseRegion {
  id: string;
  pageNumber: number;
  label: string;
  /** Normalized coordinates [0..1] measured from the top-left corner of the page. */
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PdfExerciseSegment {
  pageNumber: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LinkedPdfExerciseRegion extends PdfExerciseRegion {
  /** Shared identifier linking segments of the same exercise across pages. */
  groupId: string;
  /** True when this box is a continuation segment on a following page. */
  isContinuation: boolean;
  /** Ordered segments (top page to bottom page) that make up the full exercise. */
  segments: PdfExerciseSegment[];
}

export interface PdfPageDetectionResult {
  pageNumber: number;
  regions: PdfExerciseRegion[];
  /** False when the page has no meaningful selectable text (e.g. scanned PDF). */
  hasText: boolean;
  /**
   * Normalized region at the top of the page containing content BEFORE the first
   * exercise header (or the whole meaningful content when the page has no headers).
   * Used to stitch an exercise that splits across pages.
   */
  leadingContinuation: PdfExerciseRegion | null;
}

interface PdfTextLine {
  text: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  baselineY: number;
  avgHeight: number;
}

const KEYWORD_EXERCISE_REGEX =
  /^(?:ejercicio|ej\.?|problema|prob\.?|pregunta|preg\.?|actividad|act\.?|reactivo|exercise|problem|question)\s*(?:n[°ºo.]?\s*)?(\d+(?:\.\d+)*|[a-z])(?:\s*[:.)\-—]|\s|$)/i;

const NUMBERED_EXERCISE_REGEX = /^(\d{1,2})\s*[.)]\s+\S+/;

const SUBITEM_EXERCISE_REGEX = /^([a-h])\s*[).]\s+\S+/i;

const STOP_SECTION_REGEX =
  /^(?:soluciones?|respuestas?|referencias?|bibliograf[ií]a|ap[eé]ndice|notas?|anexos?|solutions?|answers?|references?)\s*[:.]?$/i;

const PAGE_FOOTER_REGEX =
  /^(?:p[aá]gina|pag\.?|p[aá]g\.?|page)\s*\d+(?:\s*(?:de|of|\/)\s*\d+)?$/i;

const STANDALONE_PAGE_NUMBER_REGEX = /^\d{1,4}(?:\s*\/\s*\d{1,4})?$/;

const MIN_REGION_WIDTH_RATIO = 0.05;
const MIN_REGION_HEIGHT_RATIO = 0.025;
const MIN_CONTINUATION_HEIGHT_RATIO = 0.012;
const DEFAULT_PADDING_X = 8;
const DEFAULT_PADDING_Y = 6;
const DEFAULT_STITCH_GAP_PX = 16;
const MAX_CONTINUATION_PAGES = 2;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function groupItemsIntoLines(items: readonly PdfTextItemBox[]): PdfTextLine[] {
  const cleaned = items
    .map((item) => ({
      str: item.str.trim(),
      x: Number.isFinite(item.x) ? item.x : 0,
      y: Number.isFinite(item.y) ? item.y : 0,
      width: Math.max(0, Number.isFinite(item.width) ? item.width : 0),
      height: Math.max(4, Number.isFinite(item.height) ? item.height : 10),
    }))
    .filter((item) => item.str.length > 0);

  if (cleaned.length === 0) {
    return [];
  }

  // PDF coordinates have Y increasing upwards; sort top-to-bottom first.
  cleaned.sort((a, b) => {
    const dy = b.y - a.y;
    if (Math.abs(dy) > 2) {
      return dy;
    }
    return a.x - b.x;
  });

  const groups: Array<typeof cleaned> = [];
  for (const item of cleaned) {
    const currentGroup = groups[groups.length - 1];
    if (!currentGroup) {
      groups.push([item]);
      continue;
    }
    const ref = currentGroup[0]!;
    const tolerance = Math.max(4, Math.min(ref.height, item.height) * 0.55);
    if (Math.abs(item.y - ref.y) <= tolerance) {
      currentGroup.push(item);
    } else {
      groups.push([item]);
    }
  }

  const lines: PdfTextLine[] = groups.map((group) => {
    group.sort((a, b) => a.x - b.x);
    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    let sumY = 0;
    let sumH = 0;
    let text = "";

    for (let i = 0; i < group.length; i += 1) {
      const part = group[i]!;
      minX = Math.min(minX, part.x);
      maxX = Math.max(maxX, part.x + part.width);
      minY = Math.min(minY, part.y);
      maxY = Math.max(maxY, part.y + part.height);
      sumY += part.y;
      sumH += part.height;

      if (i === 0) {
        text = part.str;
      } else {
        const prev = group[i - 1]!;
        const gap = part.x - (prev.x + prev.width);
        const needsSpace =
          gap > 1.2 || (!text.endsWith("-") && !/^[.,;:!?)]/.test(part.str));
        text += needsSpace ? ` ${part.str}` : part.str;
      }
    }

    return {
      text: normalizeWhitespace(text),
      minX,
      maxX,
      minY,
      maxY,
      baselineY: sumY / group.length,
      avgHeight: sumH / group.length,
    };
  });

  // Ensure lines are strictly top-to-bottom.
  lines.sort((a, b) => b.baselineY - a.baselineY);
  return lines;
}

function matchKeywordHeader(text: string): string | null {
  const match = KEYWORD_EXERCISE_REGEX.exec(text);
  if (!match) {
    return null;
  }
  const rawLabel = match[0].replace(/[\s:.)\-—]+$/, "").trim();
  return rawLabel.charAt(0).toUpperCase() + rawLabel.slice(1);
}

function matchNumberedHeader(text: string): string | null {
  const match = NUMBERED_EXERCISE_REGEX.exec(text);
  if (!match) {
    return null;
  }
  return `Ejercicio ${match[1]}`;
}

function matchSubitemHeader(text: string): string | null {
  const match = SUBITEM_EXERCISE_REGEX.exec(text);
  if (!match) {
    return null;
  }
  return `Inciso ${match[1]!.toLowerCase()})`;
}

function isBoundaryLine(line: PdfTextLine, pageHeight: number): boolean {
  if (STOP_SECTION_REGEX.test(line.text)) {
    return true;
  }
  if (PAGE_FOOTER_REGEX.test(line.text)) {
    return true;
  }
  if (
    STANDALONE_PAGE_NUMBER_REGEX.test(line.text) &&
    line.maxY < pageHeight * 0.1
  ) {
    return true;
  }
  return false;
}

function buildNormalizedRegion(
  blockLines: readonly PdfTextLine[],
  pageWidth: number,
  pageHeight: number,
  minHeightRatio: number,
): Pick<PdfExerciseRegion, "x" | "y" | "width" | "height"> | null {
  if (blockLines.length === 0) {
    return null;
  }

  let boxMinX = Number.POSITIVE_INFINITY;
  let boxMaxX = Number.NEGATIVE_INFINITY;
  let boxMinY = Number.POSITIVE_INFINITY;
  let boxMaxY = Number.NEGATIVE_INFINITY;

  for (const line of blockLines) {
    boxMinX = Math.min(boxMinX, line.minX);
    boxMaxX = Math.max(boxMaxX, line.maxX);
    boxMinY = Math.min(boxMinY, line.minY);
    boxMaxY = Math.max(boxMaxY, line.maxY);
  }

  const normX = clamp((boxMinX - DEFAULT_PADDING_X) / pageWidth, 0, 1);
  const normTop = clamp(
    (pageHeight - (boxMaxY + DEFAULT_PADDING_Y)) / pageHeight,
    0,
    1,
  );
  const normRight = clamp((boxMaxX + DEFAULT_PADDING_X) / pageWidth, 0, 1);
  const normBottom = clamp(
    (pageHeight - (boxMinY - DEFAULT_PADDING_Y)) / pageHeight,
    0,
    1,
  );

  const normWidth = normRight - normX;
  const normHeight = normBottom - normTop;

  if (normWidth < MIN_REGION_WIDTH_RATIO || normHeight < minHeightRatio) {
    return null;
  }

  return { x: normX, y: normTop, width: normWidth, height: normHeight };
}

function extractLeadingContinuation(
  lines: readonly PdfTextLine[],
  endExclusive: number,
  pageWidth: number,
  pageHeight: number,
  pageNumber: number,
): PdfExerciseRegion | null {
  const candidateLines: PdfTextLine[] = [];
  for (let i = 0; i < endExclusive; i += 1) {
    const line = lines[i]!;
    if (STOP_SECTION_REGEX.test(line.text)) {
      break;
    }
    if (
      PAGE_FOOTER_REGEX.test(line.text) ||
      (STANDALONE_PAGE_NUMBER_REGEX.test(line.text) &&
        (line.maxY < pageHeight * 0.1 || line.minY > pageHeight * 0.9))
    ) {
      continue;
    }
    if (line.text.replace(/\s+/g, "").length === 0) {
      continue;
    }
    candidateLines.push(line);
  }

  const box = buildNormalizedRegion(
    candidateLines,
    pageWidth,
    pageHeight,
    MIN_CONTINUATION_HEIGHT_RATIO,
  );
  if (!box) {
    return null;
  }

  return {
    id: `p${pageNumber}-cont`,
    pageNumber,
    label: "Continuación",
    ...box,
  };
}

/**
 * Pure local heuristic detector that groups PDF text items on a single page
 * into normalized exercise bounding boxes ([0..1] from top-left).
 */
export function detectExerciseRegionsOnPage(
  items: readonly PdfTextItemBox[],
  pageWidth: number,
  pageHeight: number,
  pageNumber: number,
): PdfPageDetectionResult {
  if (pageWidth <= 0 || pageHeight <= 0) {
    return { pageNumber, regions: [], hasText: false, leadingContinuation: null };
  }

  const lines = groupItemsIntoLines(items);
  const meaningfulChars = lines.reduce(
    (sum, line) => sum + line.text.replace(/\s+/g, "").length,
    0,
  );
  if (lines.length === 0 || meaningfulChars < 3) {
    return { pageNumber, regions: [], hasText: false, leadingContinuation: null };
  }

  type StartCandidate = { lineIndex: number; label: string };

  const keywordStarts: StartCandidate[] = [];
  const numberedStarts: StartCandidate[] = [];
  const subitemStarts: StartCandidate[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    if (PAGE_FOOTER_REGEX.test(line.text) || STANDALONE_PAGE_NUMBER_REGEX.test(line.text)) {
      continue;
    }

    const keywordLabel = matchKeywordHeader(line.text);
    if (keywordLabel) {
      keywordStarts.push({ lineIndex: i, label: keywordLabel });
      continue;
    }

    const numberedLabel = matchNumberedHeader(line.text);
    if (numberedLabel) {
      numberedStarts.push({ lineIndex: i, label: numberedLabel });
      continue;
    }

    const subitemLabel = matchSubitemHeader(line.text);
    if (subitemLabel) {
      subitemStarts.push({ lineIndex: i, label: subitemLabel });
    }
  }

  let selectedStarts: StartCandidate[] = [];
  if (keywordStarts.length > 0) {
    selectedStarts = keywordStarts;
  } else if (numberedStarts.length > 0) {
    selectedStarts = numberedStarts;
  } else if (subitemStarts.length > 0) {
    selectedStarts = subitemStarts;
  }

  if (selectedStarts.length === 0) {
    return {
      pageNumber,
      regions: [],
      hasText: true,
      leadingContinuation: extractLeadingContinuation(
        lines,
        lines.length,
        pageWidth,
        pageHeight,
        pageNumber,
      ),
    };
  }

  const leadingContinuation =
    selectedStarts[0]!.lineIndex > 0
      ? extractLeadingContinuation(
          lines,
          selectedStarts[0]!.lineIndex,
          pageWidth,
          pageHeight,
          pageNumber,
        )
      : null;

  const regions: PdfExerciseRegion[] = [];
  for (let i = 0; i < selectedStarts.length; i += 1) {
    const start = selectedStarts[i]!;
    const nextStartLineIndex =
      i + 1 < selectedStarts.length ? selectedStarts[i + 1]!.lineIndex : lines.length;

    let endLineIndex = nextStartLineIndex;
    for (let j = start.lineIndex + 1; j < nextStartLineIndex; j += 1) {
      if (isBoundaryLine(lines[j]!, pageHeight)) {
        endLineIndex = j;
        break;
      }
    }

    const blockLines = lines.slice(start.lineIndex, endLineIndex);
    const box = buildNormalizedRegion(
      blockLines,
      pageWidth,
      pageHeight,
      MIN_REGION_HEIGHT_RATIO,
    );
    if (!box) {
      continue;
    }

    regions.push({
      id: `p${pageNumber}-ex-${i + 1}`,
      pageNumber,
      label: start.label,
      ...box,
    });
  }

  return { pageNumber, regions, hasText: true, leadingContinuation };
}

/**
 * Links exercises whose body continues across page boundaries using each
 * following page's `leadingContinuation` region.
 *
 * Returns a map from pageNumber to the clickable linked regions to display
 * on that page. Clicking any segment (initial or continuation) provides all
 * `segments` of the full exercise in top-to-bottom order.
 */
export function linkMultiPageExercises(
  pageResults: readonly PdfPageDetectionResult[],
): Map<number, LinkedPdfExerciseRegion[]> {
  const byPage = new Map<number, PdfPageDetectionResult>();
  for (const result of pageResults) {
    byPage.set(result.pageNumber, result);
  }

  const sortedPages = Array.from(byPage.keys()).sort((a, b) => a - b);
  const output = new Map<number, LinkedPdfExerciseRegion[]>();
  const attachedContinuations = new Map<
    number,
    { groupId: string; label: string; segments: PdfExerciseSegment[]; region: PdfExerciseRegion }
  >();

  for (const pageNumber of sortedPages) {
    const page = byPage.get(pageNumber)!;
    const pageLinked: LinkedPdfExerciseRegion[] = [];

    const attached = attachedContinuations.get(pageNumber);
    if (attached) {
      pageLinked.push({
        ...attached.region,
        groupId: attached.groupId,
        label: attached.label,
        isContinuation: true,
        segments: attached.segments,
      });
    }

    for (let i = 0; i < page.regions.length; i += 1) {
      const region = page.regions[i]!;
      const segments: PdfExerciseSegment[] = [
        {
          pageNumber: region.pageNumber,
          x: region.x,
          y: region.y,
          width: region.width,
          height: region.height,
        },
      ];

      // Only the last exercise on a page can spill over to the next page(s).
      const isLastOnPage = i === page.regions.length - 1;
      if (isLastOnPage) {
        let nextPageNum = pageNumber + 1;
        let hops = 0;
        while (hops < MAX_CONTINUATION_PAGES) {
          const nextPage = byPage.get(nextPageNum);
          if (!nextPage || !nextPage.leadingContinuation) {
            break;
          }
          const cont = nextPage.leadingContinuation;
          segments.push({
            pageNumber: cont.pageNumber,
            x: cont.x,
            y: cont.y,
            width: cont.width,
            height: cont.height,
          });
          attachedContinuations.set(nextPageNum, {
            groupId: region.id,
            label: region.label,
            segments,
            region: cont,
          });
          hops += 1;
          // Stop following once a page introduces a new exercise header.
          if (nextPage.regions.length > 0) {
            break;
          }
          nextPageNum += 1;
        }
      }

      pageLinked.push({
        ...region,
        groupId: region.id,
        isContinuation: false,
        segments,
      });
    }

    if (pageLinked.length > 0) {
      output.set(pageNumber, pageLinked);
    }
  }

  return output;
}

/**
 * Checks whether the current browser supports writing PNG images to the clipboard.
 */
export function supportsClipboardImageWrite(): boolean {
  if (typeof navigator === "undefined" || typeof window === "undefined") {
    return false;
  }
  return (
    typeof navigator.clipboard?.write === "function" &&
    typeof ClipboardItem === "function"
  );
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

export interface PdfExerciseDocumentSession {
  numPages: number;
  detectPage: (pageNumber: number) => Promise<PdfPageDetectionResult>;
  renderPageToCanvas: (pageNumber: number, scale?: number) => Promise<HTMLCanvasElement>;
  destroy: () => Promise<void>;
}

/**
 * Opens a PDF blob once with PDF.js so exercise detection and fallback
 * offscreen rendering can run on demand without re-parsing the whole document.
 */
export async function openPdfExerciseSession(
  blob: Blob,
): Promise<PdfExerciseDocumentSession> {
  const pdfjs = await loadPdfJs();
  const buffer = await blob.arrayBuffer();
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    useWorkerFetch: false,
    isEvalSupported: false,
    verbosity: 0,
  });
  const doc = await loadingTask.promise;
  const cache = new Map<number, PdfPageDetectionResult>();

  return {
    numPages: doc.numPages,
    async detectPage(pageNumber: number): Promise<PdfPageDetectionResult> {
      const cached = cache.get(pageNumber);
      if (cached) {
        return cached;
      }
      if (pageNumber < 1 || pageNumber > doc.numPages) {
        return { pageNumber, regions: [], hasText: false, leadingContinuation: null };
      }

      const page = await doc.getPage(pageNumber);
      const viewport = page.getViewport({ scale: 1 });
      const textContent = await page.getTextContent();
      const items: PdfTextItemBox[] = [];

      for (const rawItem of textContent.items) {
        if ("str" in rawItem && typeof rawItem.str === "string" && rawItem.str.trim().length > 0) {
          const transform = rawItem.transform;
          const fontHeight = Math.hypot(transform[2] ?? 0, transform[3] ?? 0);
          const height = Math.max(
            typeof rawItem.height === "number" ? Math.abs(rawItem.height) : 0,
            fontHeight,
            8,
          );
          items.push({
            str: rawItem.str,
            x: transform[4] ?? 0,
            y: transform[5] ?? 0,
            width: typeof rawItem.width === "number" ? Math.abs(rawItem.width) : 0,
            height,
          });
        }
      }

      const result = detectExerciseRegionsOnPage(
        items,
        viewport.width,
        viewport.height,
        pageNumber,
      );
      cache.set(pageNumber, result);
      return result;
    },
    async renderPageToCanvas(pageNumber: number, scale = 2): Promise<HTMLCanvasElement> {
      const page = await doc.getPage(pageNumber);
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        throw new Error("No se pudo crear el lienzo para renderizar la página.");
      }
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport }).promise;
      return canvas;
    },
    async destroy(): Promise<void> {
      cache.clear();
      await doc.destroy();
    },
  };
}

export interface CanvasCropInput {
  sourceCanvas: HTMLCanvasElement;
  region: Pick<PdfExerciseRegion, "x" | "y" | "width" | "height">;
}

/**
 * Crops one or more normalized regions (potentially spanning multiple PDF pages)
 * and stitches them vertically into a single crisp PNG Blob.
 */
export async function stitchCanvasRegionsToPngBlob(
  inputs: readonly CanvasCropInput[],
  gapPx = DEFAULT_STITCH_GAP_PX,
): Promise<Blob> {
  if (inputs.length === 0) {
    throw new Error("No hay regiones para recortar.");
  }

  const crops = inputs.map(({ sourceCanvas, region }) => {
    const srcWidth = sourceCanvas.width;
    const srcHeight = sourceCanvas.height;
    if (srcWidth <= 0 || srcHeight <= 0) {
      throw new Error("El lienzo del PDF aún no está listo.");
    }
    const sx = Math.max(0, Math.floor(region.x * srcWidth));
    const sy = Math.max(0, Math.floor(region.y * srcHeight));
    const sw = Math.min(srcWidth - sx, Math.max(1, Math.ceil(region.width * srcWidth)));
    const sh = Math.min(srcHeight - sy, Math.max(1, Math.ceil(region.height * srcHeight)));
    return { sourceCanvas, sx, sy, sw, sh };
  });

  const outWidth = Math.max(...crops.map((c) => c.sw));
  const outHeight =
    crops.reduce((sum, c) => sum + c.sh, 0) + gapPx * Math.max(0, crops.length - 1);

  const output = document.createElement("canvas");
  output.width = outWidth;
  output.height = outHeight;

  const ctx = output.getContext("2d");
  if (!ctx) {
    throw new Error("No se pudo crear el contexto de recorte.");
  }

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, outWidth, outHeight);

  let offsetY = 0;
  for (let i = 0; i < crops.length; i += 1) {
    const crop = crops[i]!;
    ctx.drawImage(
      crop.sourceCanvas,
      crop.sx,
      crop.sy,
      crop.sw,
      crop.sh,
      0,
      offsetY,
      crop.sw,
      crop.sh,
    );
    offsetY += crop.sh + gapPx;
  }

  return await new Promise<Blob>((resolve, reject) => {
    output.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error("No se pudo generar la imagen PNG."));
        }
      },
      "image/png",
      1,
    );
  });
}

/**
 * Crops a single normalized region from a rendered PDF.js canvas into a crisp PNG Blob.
 */
export async function cropCanvasRegionToPngBlob(
  sourceCanvas: HTMLCanvasElement,
  region: Pick<PdfExerciseRegion, "x" | "y" | "width" | "height">,
): Promise<Blob> {
  return stitchCanvasRegionsToPngBlob([{ sourceCanvas, region }], 0);
}

/**
 * Copies a PNG Blob to the system clipboard using ClipboardItem.
 */
export async function copyPngBlobToClipboard(blob: Blob): Promise<void> {
  if (!supportsClipboardImageWrite()) {
    throw new Error("Tu navegador no permite copiar imágenes al portapapeles.");
  }
  const item = new ClipboardItem({ "image/png": blob });
  await navigator.clipboard.write([item]);
}
