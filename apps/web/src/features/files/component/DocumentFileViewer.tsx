import DocViewer, {
  DocViewerRenderers,
  type DocRenderer,
  type IDocument,
} from "@iamjariwala/react-doc-viewer";
import "@iamjariwala/react-doc-viewer/dist/index.css";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { flushSync } from "react-dom";
import { useIsDarkMode } from "../../../lib/theme/ThemeProvider.tsx";
import type { FileViewerKind } from "../fileHelpers.ts";

const MIN_IMAGE_ZOOM = 1;
const MAX_IMAGE_ZOOM = 4;
const MIN_VIEWER_ZOOM = 0.5;
const MAX_VIEWER_ZOOM = 3;
const DOCX_DEFAULT_ZOOM = 0.5;
const PDF_ZOOM_JUMP = 0.1;
const COMMON_ZOOM_JUMP = 0.25;
const MIN_PINCH_COMMIT_DELTA = 0.05;
const MAX_PINCH_COMMIT_STEPS = 12;

function computeDefaultPdfZoom(): number {
  if (typeof window === "undefined") {
    return 1.38;
  }
  // AppShell main column is max-w-md (448px) with px-4 (32px total horizontal padding).
  // @iamjariwala/react-doc-viewer renders PDF pages at `containerWidth - 100`,
  // so compensating by `availableWidth / (availableWidth - 100)` removes side gaps.
  const availableWidth = Math.min(window.innerWidth - 32, 416);
  const compensated = availableWidth / Math.max(availableWidth - 100, 180);
  return Number(Math.min(1.5, Math.max(1.2, compensated)).toFixed(2));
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
  isFullscreen?: boolean;
  onFullscreenChange?: (fullscreen: boolean) => void;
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

function clearPdfSearchInput(container: HTMLElement) {
  const searchInput = container.querySelector<HTMLInputElement>(".rdv-search-input");
  if (!searchInput || searchInput.value === "") {
    return;
  }
  const nativeSetter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  )?.set;
  nativeSetter?.call(searchInput, "");
  searchInput.dispatchEvent(new Event("input", { bubbles: true }));
}

export function DocumentFileViewer({
  uri,
  fileType,
  fileData,
  displayName,
  fileKind,
  isFullscreen: controlledFullscreen,
  onFullscreenChange,
}: DocumentFileViewerProps) {
  const isDark = useIsDarkMode();
  const containerRef = useRef<HTMLElement>(null);
  const [uncontrolledFullscreen, setUncontrolledFullscreen] = useState(false);
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(
    () => typeof document !== "undefined" && Boolean(document.fullscreenElement),
  );
  const isControlled = controlledFullscreen !== undefined;
  const isFullscreen = controlledFullscreen ?? uncontrolledFullscreen;
  const isFullscreenRef = useRef(isFullscreen);
  const isControlledRef = useRef(isControlled);
  const onFullscreenChangeRef = useRef(onFullscreenChange);
  useEffect(() => {
    isFullscreenRef.current = isFullscreen;
  }, [isFullscreen]);
  useEffect(() => {
    isControlledRef.current = isControlled;
  }, [isControlled]);
  useEffect(() => {
    onFullscreenChangeRef.current = onFullscreenChange;
  }, [onFullscreenChange]);

  const updateFullscreen = useCallback((next: boolean | ((prev: boolean) => boolean)) => {
    const resolved = typeof next === "function" ? next(isFullscreenRef.current) : next;
    isFullscreenRef.current = resolved;
    if (!isControlledRef.current) {
      setUncontrolledFullscreen(resolved);
    }
    onFullscreenChangeRef.current?.(resolved);
  }, []);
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
  const defaultPdfZoom = useMemo(() => computeDefaultPdfZoom(), []);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }

    let lastToolbarMouseDownAt = 0;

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

      if (typeof document !== "undefined" && document.fullscreenEnabled) {
        return;
      }
      const label = `${button.title} ${button.getAttribute("aria-label") ?? ""}`.toLowerCase();
      if (label.includes("fullscreen") || label.includes("pantalla completa")) {
        updateFullscreen((prev) => !prev);
      }
    }

    function handleNativeFullscreenChange() {
      const active = Boolean(
        document.fullscreenElement && container?.contains(document.fullscreenElement),
      );
      setIsNativeFullscreen(active);
      updateFullscreen(active);
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        if (container) {
          clearPdfSearchInput(container);
        }
        updateFullscreen(false);
      }
    }

    container.addEventListener("mousedown", handleToolbarMouseDown, true);
    container.addEventListener("click", handleFallbackFullscreenClick);
    document.addEventListener("fullscreenchange", handleNativeFullscreenChange);
    document.addEventListener("keydown", handleKeyDown, true);

    return () => {
      container.removeEventListener("mousedown", handleToolbarMouseDown, true);
      container.removeEventListener("click", handleFallbackFullscreenClick);
      document.removeEventListener("fullscreenchange", handleNativeFullscreenChange);
      document.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [updateFullscreen]);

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
      data-fullscreen-fallback={isFullscreen && !isNativeFullscreen ? "true" : undefined}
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
    </section>
  );
}
