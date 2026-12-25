import DocViewer, {
  DocViewerRenderers,
  type DocRenderer,
  type IDocument,
} from "@iamjariwala/react-doc-viewer";
import "@iamjariwala/react-doc-viewer/dist/index.css";
import { FrameCorners } from "@phosphor-icons/react";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { createPortal, flushSync } from "react-dom";
import { useIsDarkMode } from "../../../lib/ui/theme/ThemeProvider.tsx";
import type { FileViewerKind } from "../../../lib/domain/fileHelpers.ts";
import { toast } from "../../../lib/ui/toast/toastStore.ts";
import {
  copyPngBlobToClipboard,
  cropCanvasRegionToPngBlob,
  linkMultiPageExercises,
  openPdfExerciseSession,
  stitchCanvasRegionsToPngBlob,
  supportsClipboardImageWrite,
  type CanvasCropInput,
  type LinkedPdfExerciseRegion,
  type PdfExerciseDocumentSession,
  type PdfPageDetectionResult,
} from "../pdfExerciseDetector.ts";

const MIN_IMAGE_ZOOM = 1;
const MAX_IMAGE_ZOOM = 4;
const MIN_VIEWER_ZOOM = 0.5;
const MAX_VIEWER_ZOOM = 3;
const DOCX_DEFAULT_ZOOM = 0.5;
const PDF_ZOOM_JUMP = 0.1;
const COMMON_ZOOM_JUMP = 0.25;
const MIN_PINCH_COMMIT_DELTA = 0.05;
const MAX_PINCH_COMMIT_STEPS = 12;

function getViewerAvailableWidth(viewportWidth: number): number {
  // Mirrors AppShell's responsive column for file routes:
  // < md: max-w-md (448px) + px-4 · md: max-w-3xl (768px) + px-4
  // ≥ lg: sidebar (16rem / 18rem at xl) + max-w-5xl (1024px) + px-8.
  if (viewportWidth >= 1024) {
    const sidebarWidth = viewportWidth >= 1280 ? 288 : 256;
    return Math.min(viewportWidth - sidebarWidth - 64, 1024 - 64);
  }
  if (viewportWidth >= 768) {
    return Math.min(viewportWidth - 32, 768 - 32);
  }
  return Math.min(viewportWidth - 32, 416);
}

function computeDefaultPdfZoom(): number {
  if (typeof window === "undefined") {
    return 1.38;
  }
  // @iamjariwala/react-doc-viewer renders PDF pages at `containerWidth - 100`,
  // so compensating by `availableWidth / (availableWidth - 100)` removes side gaps.
  const availableWidth = getViewerAvailableWidth(window.innerWidth);
  const compensated = availableWidth / Math.max(availableWidth - 100, 180);
  // On wide (tablet/desktop) columns the compensation tends to 1; avoid forcing
  // the mobile minimum, which would overflow horizontally.
  const minZoom = window.innerWidth >= 768 ? 1 : 1.2;
  return Number(Math.min(1.5, Math.max(minZoom, compensated)).toFixed(2));
}

function getTouchDistance(touches: TouchList): number {
  const first = touches[0];
  const second = touches[1];
  if (!first || !second) {
    return 0;
  }
  return Math.hypot(second.clientX - first.clientX, second.clientY - first.clientY);
}

function getTouchMidpoint(touches: TouchList): { x: number; y: number } | null {
  const first = touches[0];
  const second = touches[1];
  if (!first || !second) {
    return null;
  }
  return {
    x: (first.clientX + second.clientX) / 2,
    y: (first.clientY + second.clientY) / 2,
  };
}

function getPinchPreviewTarget(container: HTMLElement): HTMLElement | null {
  return (
    container.querySelector<HTMLElement>(".rdv-pdf-document") ??
    container.querySelector<HTMLElement>(".rdv-common-content-wrapper > *")
  );
}

function getPinchScrollContainer(container: HTMLElement): HTMLElement | null {
  return (
    container.querySelector<HTMLElement>(".rdv-pdf-main-content") ??
    container.querySelector<HTMLElement>("#proxy-renderer")
  );
}

interface PdfPageEntry {
  element: HTMLElement;
  pageNumber: number;
}

function collectPdfPages(scroller: HTMLElement): PdfPageEntry[] {
  const numbered = Array.from(scroller.querySelectorAll<HTMLElement>("[data-page-number]"));
  if (numbered.length > 0) {
    const pages: PdfPageEntry[] = [];
    for (const element of numbered) {
      const parsed = Number.parseInt(element.getAttribute("data-page-number") ?? "", 10);
      if (Number.isInteger(parsed) && parsed > 0) {
        pages.push({ element, pageNumber: parsed });
      }
    }
    if (pages.length > 0) {
      return pages;
    }
  }

  return Array.from(scroller.querySelectorAll<HTMLElement>(".rdv-pdf-page-wrapper")).map(
    (element, index) => ({
      element,
      pageNumber: index + 1,
    }),
  );
}

function findMostVisiblePdfPage(scroller: HTMLElement, pages: PdfPageEntry[]): number | null {
  if (pages.length === 0) {
    return null;
  }

  const scrollerRect = scroller.getBoundingClientRect();
  if (scrollerRect.height <= 0) {
    return null;
  }

  const viewTop = scrollerRect.top;
  const viewBottom = scrollerRect.bottom;
  const viewCenter = (viewTop + viewBottom) / 2;

  let bestPage = pages[0]!.pageNumber;
  let bestVisibleHeight = -1;
  let bestCenterDistance = Number.POSITIVE_INFINITY;

  for (const { element, pageNumber } of pages) {
    const rect = element.getBoundingClientRect();
    const visibleHeight = Math.max(
      0,
      Math.min(rect.bottom, viewBottom) - Math.max(rect.top, viewTop),
    );
    const pageCenter = (rect.top + rect.bottom) / 2;
    const centerDistance = Math.abs(pageCenter - viewCenter);

    if (
      visibleHeight > bestVisibleHeight ||
      (visibleHeight === bestVisibleHeight && centerDistance < bestCenterDistance)
    ) {
      bestVisibleHeight = visibleHeight;
      bestCenterDistance = centerDistance;
      bestPage = pageNumber;
    }
  }

  return bestPage;
}

function readCurrentViewerZoom(container: HTMLElement, fallback: number): number {
  const label = container.querySelector<HTMLElement>(".rdv-toolbar-zoom-label");
  const parsed = label ? Number.parseFloat(label.textContent ?? "") : Number.NaN;
  if (Number.isFinite(parsed) && parsed > 0) {
    return parsed / 100;
  }
  return fallback;
}

function triggerViewerZoom(container: HTMLElement, direction: "in" | "out"): boolean {
  const pdfButton = container.querySelector<HTMLButtonElement>(
    direction === "in" ? "#pdf-zoom-in" : "#pdf-zoom-out",
  );
  if (pdfButton) {
    pdfButton.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    return true;
  }

  const genericButton = container.querySelector<HTMLButtonElement>(
    direction === "in" ? 'button[title="Zoom in"]' : 'button[title="Zoom out"]',
  );
  if (genericButton) {
    genericButton.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    return true;
  }

  return false;
}

const AccessibleImageRenderer: DocRenderer = ({ mainState: { currentDocument } }) => {
  if (!currentDocument) {
    return null;
  }

  const src =
    typeof currentDocument.fileData === "string" && currentDocument.fileData.length > 0
      ? currentDocument.fileData
      : currentDocument.uri;

  return (
    <div id="image-renderer" className="rdv-image-container p-3">
      <img
        id="image-img"
        src={src}
        alt={currentDocument.fileName ?? "Imagen"}
        className="rdv-image-img mx-auto block max-w-full rounded-xl object-contain"
      />
    </div>
  );
};

AccessibleImageRenderer.fileTypes = [
  "png",
  "image/png",
  "jpg",
  "jpeg",
  "image/jpg",
  "image/jpeg",
  "gif",
  "image/gif",
  "webp",
  "image/webp",
  "bmp",
  "image/bmp",
  "svg",
  "image/svg+xml",
  "avif",
  "image/avif",
];
AccessibleImageRenderer.weight = 2;
AccessibleImageRenderer.fileLoader = ({ fileLoaderComplete }) => {
  fileLoaderComplete();
};

const PLUGIN_RENDERERS: DocRenderer[] = [...DocViewerRenderers, AccessibleImageRenderer];

interface DocumentFileViewerProps {
  uri: string;
  fileType: string;
  fileData?: string | ArrayBuffer;
  displayName: string;
  fileKind: FileViewerKind;
  pdfBlob?: Blob | null;
  onPdfPageChange?: (page: number, totalPages: number) => void;
}

function getRegionLabel(fileKind: FileViewerKind, displayName: string): string {
  if (fileKind === "pdf") {
    return `Visor PDF: ${displayName}`;
  }
  if (fileKind === "image") {
    return `Visor de imagen: ${displayName}`;
  }
  return `Visor de archivo: ${displayName}`;
}

function writeSearchInputValue(searchInput: HTMLInputElement, value: string) {
  const nativeSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  nativeSetter?.call(searchInput, value);
  searchInput.dispatchEvent(new Event("input", { bubbles: true }));
}

function clearPdfSearchInput(container: HTMLElement) {
  const searchInput = container.querySelector<HTMLInputElement>(".rdv-search-input");
  if (!searchInput || searchInput.value === "") {
    return;
  }
  writeSearchInputValue(searchInput, "");
}

function populatePdfSearchInput(container: HTMLElement, value: string): boolean {
  const searchInput = container.querySelector<HTMLInputElement>(".rdv-search-input");
  if (!searchInput) {
    return false;
  }
  writeSearchInputValue(searchInput, value);
  searchInput.focus();
  searchInput.select();
  return true;
}

function getSelectedTextInContainer(container: HTMLElement): string {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed) {
    return "";
  }
  const { anchorNode, focusNode } = selection;
  if (
    (anchorNode && !container.contains(anchorNode)) ||
    (focusNode && !container.contains(focusNode))
  ) {
    return "";
  }
  return selection.toString().trim();
}

export function DocumentFileViewer({
  uri,
  fileType,
  fileData,
  displayName,
  fileKind,
  pdfBlob,
  onPdfPageChange,
}: DocumentFileViewerProps) {
  const isDark = useIsDarkMode();
  const containerRef = useRef<HTMLElement>(null);
  const [fallbackFullscreen, setFallbackFullscreen] = useState(false);
  const canCopyImages = supportsClipboardImageWrite();
  const [toolbarMountNode, setToolbarMountNode] = useState<HTMLElement | null>(null);
  const [exerciseCaptureState, setExerciseCaptureState] = useState<{
    uri: string;
    enabled: boolean;
  }>({ uri, enabled: false });
  const exerciseCaptureEnabled =
    exerciseCaptureState.uri === uri && exerciseCaptureState.enabled;
  const exerciseCaptureEnabledRef = useRef(exerciseCaptureEnabled);
  useEffect(() => {
    exerciseCaptureEnabledRef.current = exerciseCaptureEnabled;
  }, [exerciseCaptureEnabled]);
  const [pageOverlays, setPageOverlays] = useState<
    Array<{ pageNumber: number; element: HTMLElement; regions: LinkedPdfExerciseRegion[] }>
  >([]);
  const [copiedGroupId, setCopiedGroupId] = useState<string | null>(null);
  const [hoveredGroupId, setHoveredGroupId] = useState<string | null>(null);
  const copiedTimerRef = useRef<number | null>(null);
  const notifiedEmptyPagesRef = useRef<Set<string>>(new Set());
  const sessionRef = useRef<{ blob: Blob; session: PdfExerciseDocumentSession } | null>(null);
  const [imageZoomState, setImageZoomState] = useState<{ uri: string; value: number }>({
    uri,
    value: 1,
  });
  const imageZoom = imageZoomState.uri === uri ? imageZoomState.value : 1;
  const [pdfPageState, setPdfPageState] = useState<{
    uri: string;
    current: number;
    total: number;
  }>({ uri, current: 1, total: 0 });
  const visiblePdfPage = pdfPageState.uri === uri ? pdfPageState.current : 1;
  const totalPdfPages = pdfPageState.uri === uri ? pdfPageState.total : 0;
  const visiblePdfPageRef = useRef(visiblePdfPage);
  useEffect(() => {
    visiblePdfPageRef.current = visiblePdfPage;
  }, [visiblePdfPage]);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
      if (sessionRef.current) {
        void sessionRef.current.session.destroy();
        sessionRef.current = null;
      }
    };
  }, []);

  const [prevDocKey, setPrevDocKey] = useState<{ blob: Blob | null | undefined; uri: string }>({
    blob: pdfBlob,
    uri,
  });
  if (prevDocKey.blob !== pdfBlob || prevDocKey.uri !== uri) {
    setPrevDocKey({ blob: pdfBlob, uri });
    setHoveredGroupId(null);
  }

  useEffect(() => {
    notifiedEmptyPagesRef.current.clear();
    if (sessionRef.current && sessionRef.current.blob !== pdfBlob) {
      void sessionRef.current.session.destroy();
      sessionRef.current = null;
    }
  }, [pdfBlob, uri]);

  const canShowToolbarMount = fileKind === "pdf" && canCopyImages && Boolean(pdfBlob);
  useEffect(() => {
    if (!canShowToolbarMount) {
      return;
    }

    const container = containerRef.current;
    if (!container) {
      return;
    }

    const findToolbarMount = () => {
      const mount =
        container.querySelector<HTMLElement>(".rdv-pdf-controls .rdv-toolbar-inner") ??
        container.querySelector<HTMLElement>(".rdv-pdf-controls");
      setToolbarMountNode((prev) => (prev === mount ? prev : mount));
    };

    const observer = new MutationObserver(findToolbarMount);
    observer.observe(container, { childList: true, subtree: true });
    findToolbarMount();

    return () => {
      observer.disconnect();
    };
  }, [canShowToolbarMount]);

  const canShowPageOverlays =
    fileKind === "pdf" && canCopyImages && exerciseCaptureEnabled && Boolean(pdfBlob);
  useEffect(() => {
    if (!canShowPageOverlays || !pdfBlob) {
      return;
    }

    const container = containerRef.current;
    if (!container) {
      return;
    }

    let cancelled = false;
    let lastPageSignature: PdfPageEntry[] = [];

    const havePagesChanged = (nextPages: PdfPageEntry[]) =>
      nextPages.length !== lastPageSignature.length ||
      nextPages.some(
        (entry, index) =>
          entry.element !== lastPageSignature[index]?.element ||
          entry.pageNumber !== lastPageSignature[index]?.pageNumber,
      );

    const runDetection = async () => {
      let activeSession = sessionRef.current;
      if (!activeSession || activeSession.blob !== pdfBlob) {
        try {
          const opened = await openPdfExerciseSession(pdfBlob);
          if (cancelled) {
            void opened.destroy();
            return;
          }
          if (sessionRef.current) {
            void sessionRef.current.session.destroy();
          }
          activeSession = { blob: pdfBlob, session: opened };
          sessionRef.current = activeSession;
        } catch {
          if (!cancelled) {
            toast.error("No se pudieron analizar los ejercicios de este PDF.");
          }
          return;
        }
      }

      const scroller = container.querySelector<HTMLElement>(".rdv-pdf-main-content");
      if (!scroller) {
        setPageOverlays([]);
        return;
      }

      const pages = collectPdfPages(scroller);
      lastPageSignature = pages;
      if (pages.length === 0) {
        setPageOverlays([]);
        return;
      }

      const visiblePage = visiblePdfPageRef.current;
      const targetPages = pages.filter((entry) => Math.abs(entry.pageNumber - visiblePage) <= 1);
      const pagesToDisplay = targetPages.length > 0 ? targetPages : pages.slice(0, 1);

      // Include a small window of neighboring pages so exercises split across pages can be linked.
      const totalPagesCount =
        activeSession.session.numPages > 0 ? activeSession.session.numPages : pages.length;
      const pageNumbersToScan = new Set<number>();
      for (const entry of pagesToDisplay) {
        pageNumbersToScan.add(entry.pageNumber);
        for (let offset = -2; offset <= 2; offset += 1) {
          const candidate = entry.pageNumber + offset;
          if (candidate >= 1 && candidate <= totalPagesCount) {
            pageNumbersToScan.add(candidate);
          }
        }
      }

      const scanResults = await Promise.all(
        Array.from(pageNumbersToScan).map(async (pageNumber): Promise<PdfPageDetectionResult> => {
          return await activeSession!.session.detectPage(pageNumber);
        }),
      );

      if (cancelled) {
        return;
      }

      const linkedByPage = linkMultiPageExercises(scanResults);
      const activeResult = scanResults.find((entry) => entry.pageNumber === visiblePage);
      const activeLinked = linkedByPage.get(visiblePage) ?? [];
      if (activeResult) {
        const notifyKey = `${uri}:${activeResult.pageNumber}`;
        if (!notifiedEmptyPagesRef.current.has(notifyKey)) {
          if (!activeResult.hasText) {
            notifiedEmptyPagesRef.current.add(notifyKey);
            toast.info("Este PDF no tiene texto seleccionable (puede estar escaneado).");
          } else if (activeLinked.length === 0) {
            notifiedEmptyPagesRef.current.add(notifyKey);
            toast.info("No se detectaron ejercicios en esta página.");
          }
        }
      }

      setPageOverlays(
        pagesToDisplay
          .map((entry) => ({
            pageNumber: entry.pageNumber,
            element: entry.element,
            regions: linkedByPage.get(entry.pageNumber) ?? [],
          }))
          .filter((entry) => entry.regions.length > 0),
      );
    };

    const pageDomObserver = new MutationObserver(() => {
      const scroller = container.querySelector<HTMLElement>(".rdv-pdf-main-content");
      const currentPages = scroller ? collectPdfPages(scroller) : [];
      if (havePagesChanged(currentPages)) {
        void runDetection();
      }
    });
    pageDomObserver.observe(container, { childList: true, subtree: true });

    void runDetection();

    return () => {
      cancelled = true;
      pageDomObserver.disconnect();
    };
  }, [canShowPageOverlays, canCopyImages, exerciseCaptureEnabled, fileKind, pdfBlob, uri, visiblePdfPage]);

  async function resolvePageCanvas(
    pageNumber: number,
    fallbackElement?: HTMLElement,
  ): Promise<HTMLCanvasElement | null> {
    const container = containerRef.current;
    const scroller = container?.querySelector<HTMLElement>(".rdv-pdf-main-content");
    const pageEntry = scroller
      ? collectPdfPages(scroller).find((entry) => entry.pageNumber === pageNumber)
      : undefined;
    const domCanvas = (pageEntry?.element ?? fallbackElement)?.querySelector<HTMLCanvasElement>(
      "canvas",
    );
    if (domCanvas && domCanvas.width > 0 && domCanvas.height > 0) {
      return domCanvas;
    }

    const activeSession = sessionRef.current?.session;
    if (activeSession && typeof activeSession.renderPageToCanvas === "function") {
      return await activeSession.renderPageToCanvas(pageNumber);
    }

    return null;
  }

  async function handleCopyExerciseRegion(
    pageElement: HTMLElement,
    region: LinkedPdfExerciseRegion,
  ) {
    const segments =
      region.segments.length > 0
        ? region.segments
        : [
            {
              pageNumber: region.pageNumber,
              x: region.x,
              y: region.y,
              width: region.width,
              height: region.height,
            },
          ];

    try {
      const cropInputs: CanvasCropInput[] = [];
      for (const segment of segments) {
        const canvas = await resolvePageCanvas(
          segment.pageNumber,
          segment.pageNumber === region.pageNumber ? pageElement : undefined,
        );
        if (!canvas) {
          toast.error(`La página ${segment.pageNumber} todavía no está lista para recortar.`);
          return;
        }
        cropInputs.push({ sourceCanvas: canvas, region: segment });
      }

      const pngBlob =
        cropInputs.length === 1
          ? await cropCanvasRegionToPngBlob(cropInputs[0]!.sourceCanvas, cropInputs[0]!.region)
          : await stitchCanvasRegionsToPngBlob(cropInputs);
      await copyPngBlobToClipboard(pngBlob);

      setCopiedGroupId(region.groupId);
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
      copiedTimerRef.current = window.setTimeout(() => {
        setCopiedGroupId((prev) => (prev === region.groupId ? null : prev));
        copiedTimerRef.current = null;
      }, 1200);

      if (segments.length > 1) {
        const firstPage = segments[0]!.pageNumber;
        const lastPage = segments[segments.length - 1]!.pageNumber;
        toast.info(
          `${region.label} completo (págs. ${firstPage}–${lastPage}) copiado como imagen.`,
        );
      } else {
        toast.info(`${region.label} copiado como imagen.`);
      }
    } catch {
      toast.error("No se pudo copiar la imagen al portapapeles.");
    }
  }

  useEffect(() => {
    if (fileKind !== "pdf" || totalPdfPages <= 0 || !onPdfPageChange) {
      return;
    }
    onPdfPageChange(visiblePdfPage, totalPdfPages);
  }, [fileKind, onPdfPageChange, totalPdfPages, visiblePdfPage]);
  const defaultPdfZoom = useMemo(() => computeDefaultPdfZoom(), []);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }

    let lastToolbarMouseDownAt = 0;
    let pendingSearchRafId: number | null = null;

    function handleToolbarMouseDown(event: MouseEvent) {
      const target = event.target as HTMLElement | null;
      if (target?.closest(".rdv-toolbar-btn")) {
        lastToolbarMouseDownAt = Date.now();
      }

      if (
        container &&
        (target?.closest('.rdv-search-bar button[title="Close search"]') ||
          target?.closest("#pdf-search"))
      ) {
        clearPdfSearchInput(container);
      }

      const toggleButton = target?.closest<HTMLButtonElement>("#pdf-toggle-pagination");
      if (toggleButton && toggleButton.title === "Page mode") {
        const targetPage = visiblePdfPageRef.current;
        const toolbarInput = container?.querySelector<HTMLInputElement>("#pdf-pagination-input");
        if (toolbarInput && targetPage > 1) {
          const nativeSetter = Object.getOwnPropertyDescriptor(
            HTMLInputElement.prototype,
            "value",
          )?.set;
          // Reset React's internal _valueTracker so the synthetic input event is not ignored
          // when updateVisiblePage() already assigned toolbarInput.value directly.
          flushSync(() => {
            toolbarInput.value = "";
            nativeSetter?.call(toolbarInput, String(targetPage));
            toolbarInput.dispatchEvent(new Event("input", { bubbles: true }));
          });

          toolbarInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
        }
      }
    }

    function handleFallbackFullscreenClick(event: MouseEvent) {
      const target = event.target as HTMLElement | null;
      const button = target?.closest<HTMLButtonElement>("button");
      if (!button) {
        return;
      }

      // react-doc-viewer binds toolbar actions to onMouseDown only; on some touch
      // interactions or keyboard activations only `click` fires.
      if (
        button.classList.contains("rdv-toolbar-btn") &&
        Date.now() - lastToolbarMouseDownAt > 350
      ) {
        lastToolbarMouseDownAt = Date.now();
        button.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
      }

      // Focus the search input after click completes so browser button focus on mousedown
      // does not steal focus back from react-doc-viewer's search bar.
      if (button.id === "pdf-search" && container) {
        const searchInput = container.querySelector<HTMLInputElement>(".rdv-search-input");
        if (searchInput) {
          searchInput.focus();
        } else {
          requestAnimationFrame(() => {
            container.querySelector<HTMLInputElement>(".rdv-search-input")?.focus();
          });
        }
      }

      if (typeof document !== "undefined" && document.fullscreenEnabled) {
        return;
      }
      const label = `${button.title} ${button.getAttribute("aria-label") ?? ""}`.toLowerCase();
      if (label.includes("fullscreen") || label.includes("pantalla completa")) {
        setFallbackFullscreen((prev) => !prev);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        if (container) {
          clearPdfSearchInput(container);
        }
        if (exerciseCaptureEnabledRef.current) {
          setExerciseCaptureState((prev) => ({ ...prev, enabled: false }));
        }
        setFallbackFullscreen(false);
        return;
      }

      if (
        !container ||
        !(event.ctrlKey || event.metaKey) ||
        event.altKey ||
        event.shiftKey ||
        event.key.toLowerCase() !== "f"
      ) {
        return;
      }

      const existingInput = container.querySelector<HTMLInputElement>(".rdv-search-input");
      const searchToggleButton = container.querySelector<HTMLButtonElement>("#pdf-search");
      if (!existingInput && !searchToggleButton) {
        return;
      }

      const selectedText = getSelectedTextInContainer(container);

      // react-doc-viewer only binds Ctrl+F (not Cmd+F on macOS), so open and focus
      // the viewer's search bar directly when Meta+F is pressed.
      if (event.metaKey && !event.ctrlKey) {
        event.preventDefault();
        if (!existingInput && searchToggleButton) {
          searchToggleButton.dispatchEvent(
            new MouseEvent("mousedown", { bubbles: true, cancelable: true }),
          );
        }
      }

      if (selectedText) {
        if (!populatePdfSearchInput(container, selectedText)) {
          if (pendingSearchRafId !== null) {
            window.cancelAnimationFrame(pendingSearchRafId);
          }
          pendingSearchRafId = window.requestAnimationFrame(() => {
            pendingSearchRafId = null;
            populatePdfSearchInput(container, selectedText);
          });
        }
      } else if (event.metaKey && !event.ctrlKey && existingInput) {
        existingInput.focus();
        existingInput.select();
      }
    }

    container.addEventListener("mousedown", handleToolbarMouseDown, true);
    container.addEventListener("click", handleFallbackFullscreenClick);
    document.addEventListener("keydown", handleKeyDown, true);

    return () => {
      if (pendingSearchRafId !== null) {
        window.cancelAnimationFrame(pendingSearchRafId);
      }
      container.removeEventListener("mousedown", handleToolbarMouseDown, true);
      container.removeEventListener("click", handleFallbackFullscreenClick);
      document.removeEventListener("keydown", handleKeyDown, true);
    };
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || !uri || fileType.toLowerCase() !== "docx") {
      return;
    }

    let applied = false;

    const applyDefaultDocxZoom = () => {
      if (applied) {
        return true;
      }
      const zoomOutButton = container.querySelector<HTMLButtonElement>('button[title="Zoom out"]');
      const zoomLabel = container.querySelector<HTMLElement>(".rdv-toolbar-zoom-label");
      if (!zoomOutButton || !zoomLabel) {
        return false;
      }

      applied = true;
      let guard = 0;
      while (readCurrentViewerZoom(container, 1) > DOCX_DEFAULT_ZOOM && guard < 6) {
        flushSync(() => {
          triggerViewerZoom(container, "out");
        });
        guard += 1;
      }
      return true;
    };

    const observer = new MutationObserver(() => {
      if (applyDefaultDocxZoom()) {
        observer.disconnect();
      }
    });
    observer.observe(container, { childList: true, subtree: true });

    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled && applyDefaultDocxZoom()) {
        observer.disconnect();
      }
    });

    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [fileType, uri]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || fileKind !== "pdf") {
      return;
    }

    let activeScroller: HTMLElement | null = null;
    let intersectionObserver: IntersectionObserver | null = null;
    let rafId: number | null = null;
    let observedPageCount = 0;

    const updateVisiblePage = () => {
      if (!activeScroller) {
        return;
      }
      const pages = collectPdfPages(activeScroller);
      const total = pages.length;
      if (total === 0) {
        return;
      }

      const nextPage = findMostVisiblePdfPage(activeScroller, pages) ?? 1;

      // Sync toolbar input display without dispatching react-doc-viewer's page action,
      // which calls scrollIntoView({ block: "start" }) and would hijack user scrolling.
      const toolbarInput = container.querySelector<HTMLInputElement>("#pdf-pagination-input");
      if (toolbarInput && document.activeElement !== toolbarInput) {
        toolbarInput.value = String(nextPage);
      }

      setPdfPageState((prev) => {
        if (prev.uri === uri && prev.current === nextPage && prev.total === total) {
          return prev;
        }
        return { uri, current: nextPage, total };
      });
    };

    const scheduleUpdate = () => {
      if (rafId !== null) {
        return;
      }
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        updateVisiblePage();
      });
    };

    const bindScrollAndObservers = () => {
      const scroller = container.querySelector<HTMLElement>(".rdv-pdf-main-content");
      if (!scroller) {
        return;
      }

      if (activeScroller !== scroller) {
        activeScroller?.removeEventListener("scroll", scheduleUpdate);
        activeScroller = scroller;
        activeScroller.addEventListener("scroll", scheduleUpdate, { passive: true });
      }

      const pages = collectPdfPages(scroller);
      if (pages.length !== observedPageCount) {
        observedPageCount = pages.length;
        intersectionObserver?.disconnect();
        if (typeof IntersectionObserver !== "undefined" && pages.length > 0) {
          intersectionObserver = new IntersectionObserver(scheduleUpdate, {
            root: scroller,
            threshold: [0, 0.25, 0.5, 0.75, 1],
          });
          for (const { element } of pages) {
            intersectionObserver.observe(element);
          }
        }
        updateVisiblePage();
      }
    };

    const mutationObserver = new MutationObserver(() => {
      bindScrollAndObservers();
    });
    mutationObserver.observe(container, { childList: true, subtree: true });
    bindScrollAndObservers();

    return () => {
      mutationObserver.disconnect();
      intersectionObserver?.disconnect();
      activeScroller?.removeEventListener("scroll", scheduleUpdate);
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [fileKind, uri]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }

    let pinchStartDistance = 0;
    let pinchStartZoom = 1;
    let livePinchScale = 1;
    let previewTarget: HTMLElement | null = null;
    let scrollContainer: HTMLElement | null = null;
    let anchorViewX = 0;
    let anchorViewY = 0;
    let anchorDocX = 0;
    let anchorDocY = 0;
    let baseTransform = "";
    let baseTransformOrigin = "";
    let resetTimer: number | null = null;

    function clearPreviewStyles(target: HTMLElement, animateBack: boolean) {
      if (resetTimer !== null) {
        window.clearTimeout(resetTimer);
        resetTimer = null;
      }

      if (animateBack) {
        target.style.transition = "transform 140ms ease-out";
        target.style.transform = baseTransform;
        resetTimer = window.setTimeout(() => {
          target.style.transition = "";
          target.style.willChange = "";
          target.style.transformOrigin = baseTransformOrigin;
          resetTimer = null;
        }, 150);
        return;
      }

      target.style.transition = "";
      target.style.transform = baseTransform;
      target.style.willChange = "";
      target.style.transformOrigin = baseTransformOrigin;
    }

    function handleTouchStart(event: TouchEvent) {
      if (event.touches.length !== 2) {
        return;
      }

      pinchStartDistance = getTouchDistance(event.touches);
      livePinchScale = 1;

      if (fileKind === "image" || !container) {
        return;
      }

      const target = getPinchPreviewTarget(container);
      const scroller = getPinchScrollContainer(container);
      if (!target || !scroller) {
        return;
      }

      if (resetTimer !== null) {
        window.clearTimeout(resetTimer);
        resetTimer = null;
      }

      pinchStartZoom = readCurrentViewerZoom(container, fileKind === "pdf" ? defaultPdfZoom : 1);
      previewTarget = target;
      scrollContainer = scroller;
      baseTransform = target.style.transform;
      baseTransformOrigin = target.style.transformOrigin;
      target.style.transition = "none";
      target.style.willChange = "transform";

      const midpoint = getTouchMidpoint(event.touches);
      if (midpoint) {
        const scrollerRect = scroller.getBoundingClientRect();
        const targetRect = target.getBoundingClientRect();
        anchorViewX = midpoint.x - scrollerRect.left;
        anchorViewY = midpoint.y - scrollerRect.top;
        anchorDocX = scroller.scrollLeft + anchorViewX;
        anchorDocY = scroller.scrollTop + anchorViewY;

        const originX = Math.max(0, Math.min(targetRect.width, midpoint.x - targetRect.left));
        const originY = Math.max(0, Math.min(targetRect.height, midpoint.y - targetRect.top));
        target.style.transformOrigin = `${originX}px ${originY}px`;
      }
    }

    function handleTouchMove(event: TouchEvent) {
      if (event.touches.length !== 2 || pinchStartDistance <= 0) {
        return;
      }
      event.preventDefault();
      const currentDistance = getTouchDistance(event.touches);
      if (currentDistance <= 0) {
        return;
      }

      const ratio = currentDistance / pinchStartDistance;

      if (fileKind === "image") {
        setImageZoomState((prev) => {
          const base = prev.uri === uri ? prev.value : 1;
          return {
            uri,
            value: Number(
              Math.min(MAX_IMAGE_ZOOM, Math.max(MIN_IMAGE_ZOOM, base * ratio)).toFixed(2),
            ),
          };
        });
        pinchStartDistance = currentDistance;
        return;
      }

      const minScale = MIN_VIEWER_ZOOM / Math.max(pinchStartZoom, 0.1);
      const maxScale = MAX_VIEWER_ZOOM / Math.max(pinchStartZoom, 0.1);
      livePinchScale = Math.min(maxScale, Math.max(minScale, ratio));

      if (previewTarget) {
        const composed = baseTransform
          ? `${baseTransform} scale(${livePinchScale})`
          : `scale(${livePinchScale})`;
        previewTarget.style.transform = composed;
      }
    }

    function handleTouchEnd(event: TouchEvent) {
      if (event.touches.length >= 2) {
        return;
      }

      const hadPinch = pinchStartDistance > 0;
      const finalScale = livePinchScale;
      const startZoom = pinchStartZoom;
      const activeTarget = previewTarget;
      const activeScroller = scrollContainer;
      const savedViewX = anchorViewX;
      const savedViewY = anchorViewY;
      const savedDocX = anchorDocX;
      const savedDocY = anchorDocY;

      pinchStartDistance = 0;
      livePinchScale = 1;
      previewTarget = null;
      scrollContainer = null;

      if (!hadPinch || fileKind === "image" || !container) {
        return;
      }

      const deltaRatio = finalScale - 1;
      if (Math.abs(deltaRatio) < MIN_PINCH_COMMIT_DELTA) {
        if (activeTarget) {
          clearPreviewStyles(activeTarget, true);
        }
        return;
      }

      const targetZoom = Math.min(
        MAX_VIEWER_ZOOM,
        Math.max(MIN_VIEWER_ZOOM, startZoom * finalScale),
      );
      const zoomDiff = targetZoom - startZoom;
      const stepSize = fileKind === "pdf" ? PDF_ZOOM_JUMP : COMMON_ZOOM_JUMP;
      const steps = Math.min(
        MAX_PINCH_COMMIT_STEPS,
        Math.max(1, Math.round(Math.abs(zoomDiff) / stepSize)),
      );
      const direction: "in" | "out" = zoomDiff > 0 ? "in" : "out";

      // Flush all zoom steps synchronously inside the same frame so React updates
      // the zoom button closure between steps and the browser only paints the final zoom once.
      for (let i = 0; i < steps; i += 1) {
        flushSync(() => {
          triggerViewerZoom(container, direction);
        });
      }

      if (activeTarget) {
        clearPreviewStyles(activeTarget, false);
      }
      if (activeScroller) {
        const committedZoom = readCurrentViewerZoom(container, targetZoom);
        const actualRatio = committedZoom / Math.max(startZoom, 0.1);
        activeScroller.scrollLeft = Math.max(0, savedDocX * actualRatio - savedViewX);
        activeScroller.scrollTop = Math.max(0, savedDocY * actualRatio - savedViewY);
      }
    }

    container.addEventListener("touchstart", handleTouchStart, { passive: true });
    container.addEventListener("touchmove", handleTouchMove, { passive: false });
    container.addEventListener("touchend", handleTouchEnd, { passive: true });
    container.addEventListener("touchcancel", handleTouchEnd, { passive: true });

    return () => {
      if (resetTimer !== null) {
        window.clearTimeout(resetTimer);
      }
      if (previewTarget) {
        clearPreviewStyles(previewTarget, false);
      }
      container.removeEventListener("touchstart", handleTouchStart);
      container.removeEventListener("touchmove", handleTouchMove);
      container.removeEventListener("touchend", handleTouchEnd);
      container.removeEventListener("touchcancel", handleTouchEnd);
    };
  }, [defaultPdfZoom, fileKind, uri]);

  const documents = useMemo<IDocument[]>(
    () => [
      {
        uri,
        fileType,
        fileName: displayName,
        ...(fileData !== undefined ? { fileData } : {}),
      },
    ],
    [uri, fileType, displayName, fileData],
  );

  return (
    <section
      ref={containerRef}
      aria-label={getRegionLabel(fileKind, displayName)}
      data-fullscreen-fallback={fallbackFullscreen ? "true" : undefined}
      className="modulo7-viewer-shell relative w-full max-w-full overflow-hidden rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-card)] shadow-xs"
      style={
        fileKind === "image"
          ? ({ "--modulo7-image-zoom": String(imageZoom) } as CSSProperties)
          : undefined
      }
    >
      <DocViewer
        key={uri}
        documents={documents}
        pluginRenderers={PLUGIN_RENDERERS}
        language="es"
        className="modulo7-doc-viewer"
        config={{
          header: {
            disableHeader: true,
          },
          themeMode: isDark ? "dark" : "light",
          pdfVerticalScrollByDefault: true,
          pdfZoom: {
            defaultZoom: defaultPdfZoom,
            zoomJump: PDF_ZOOM_JUMP,
          },
          loadingProgress: {
            enableProgressBar: true,
          },
          search: {
            enableSearch: true,
          },
          textSelection: {
            enableTextSelection: true,
          },
          fullscreen: {
            enableFullscreen: true,
          },
          print: {
            enablePrint: true,
          },
          bookmarks: {
            enableBookmarks: true,
          },
          keyboard: {
            enableKeyboardShortcuts: true,
          },
          password: {
            enablePasswordPrompt: true,
          },
          docx: {
            useOfficeOnlineViewer: false,
          },
        }}
      />
      {fileKind === "pdf" && totalPdfPages > 1 ? (
        <output
          aria-live="polite"
          aria-label={`Página ${visiblePdfPage} de ${totalPdfPages}`}
          data-testid="pdf-page-indicator"
          className="pointer-events-none absolute right-3 bottom-3 z-20 rounded-full border border-[var(--surface-border)] bg-[var(--surface-card)]/90 px-3 py-1 text-xs font-medium text-[var(--text-primary)] shadow-sm backdrop-blur-xs"
        >
          Pág. {visiblePdfPage} / {totalPdfPages}
        </output>
      ) : null}
      {fileKind === "pdf" && canCopyImages && pdfBlob && toolbarMountNode
        ? createPortal(
            <button
              id="pdf-exercise-capture"
              type="button"
              className={`rdv-toolbar-btn modulo7-exercise-capture-btn${
                exerciseCaptureEnabled ? " is-active" : ""
              }`}
              title={
                exerciseCaptureEnabled
                  ? "Salir del modo captura de ejercicios"
                  : "Capturar ejercicio como imagen"
              }
              aria-label="Capturar ejercicio como imagen"
              aria-pressed={exerciseCaptureEnabled}
              onClick={() => {
                setExerciseCaptureState((prev) => ({
                  uri,
                  enabled: prev.uri === uri ? !prev.enabled : true,
                }));
              }}
            >
              <FrameCorners
                size={18}
                weight={exerciseCaptureEnabled ? "fill" : "regular"}
                aria-hidden="true"
              />
            </button>,
            toolbarMountNode,
          )
        : null}
      {exerciseCaptureEnabled
        ? pageOverlays.map(({ pageNumber, element, regions }) =>
            createPortal(
              <div
                data-testid={`pdf-exercise-overlay-${pageNumber}`}
                className="pointer-events-none absolute inset-0 z-10"
              >
                {regions.map((region) => {
                  const isCopied = copiedGroupId === region.groupId;
                  const isHovered = hoveredGroupId === region.groupId;
                  const isMultiPage = region.segments.length > 1;
                  const pageRange = isMultiPage
                    ? ` (págs. ${region.segments[0]!.pageNumber}–${region.segments[region.segments.length - 1]!.pageNumber})`
                    : "";
                  const actionLabel = isMultiPage
                    ? `Copiar ${region.label} completo${pageRange} como imagen`
                    : `Copiar ${region.label} como imagen`;
                  return (
                    <button
                      key={region.id}
                      type="button"
                      data-testid={`pdf-exercise-region-${region.id}`}
                      data-hovered={isHovered ? "true" : undefined}
                      aria-label={actionLabel}
                      title={
                        isMultiPage
                          ? `Clic para copiar ${region.label} completo${pageRange}`
                          : `Clic para copiar ${region.label}`
                      }
                      onMouseEnter={() => {
                        setHoveredGroupId(region.groupId);
                      }}
                      onMouseLeave={() => {
                        setHoveredGroupId((prev) => (prev === region.groupId ? null : prev));
                      }}
                      onFocus={() => {
                        setHoveredGroupId(region.groupId);
                      }}
                      onBlur={() => {
                        setHoveredGroupId((prev) => (prev === region.groupId ? null : prev));
                      }}
                      onClick={(event) => {
                        event.stopPropagation();
                        void handleCopyExerciseRegion(element, region);
                      }}
                      className={`pointer-events-auto absolute rounded-md border-2 border-dashed transition ${
                        isCopied
                          ? "border-emerald-500 bg-emerald-500/20"
                          : isHovered
                            ? "border-[var(--brand-primary)] bg-[var(--brand-primary)]/20"
                            : "border-[var(--brand-primary)] bg-[var(--brand-primary)]/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand-primary)]"
                      }`}
                      style={{
                        left: `${region.x * 100}%`,
                        top: `${region.y * 100}%`,
                        width: `${region.width * 100}%`,
                        height: `${region.height * 100}%`,
                      }}
                    />
                  );
                })}
              </div>,
              element,
            ),
          )
        : null}
    </section>
  );
}
