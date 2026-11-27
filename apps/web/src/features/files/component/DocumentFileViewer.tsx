import DocViewer, {
  DocViewerRenderers,
  type DocRenderer,
  type IDocument,
} from "@iamjariwala/react-doc-viewer";
import "@iamjariwala/react-doc-viewer/dist/index.css";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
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

export function DocumentFileViewer({
  uri,
  fileType,
  fileData,
  displayName,
  fileKind,
}: DocumentFileViewerProps) {
  const isDark = useIsDarkMode();
  const containerRef = useRef<HTMLElement>(null);
  const [fallbackFullscreen, setFallbackFullscreen] = useState(false);
  const [imageZoomState, setImageZoomState] = useState<{ uri: string; value: number }>({
    uri,
    value: 1,
  });
  const imageZoom = imageZoomState.uri === uri ? imageZoomState.value : 1;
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
        setFallbackFullscreen((prev) => !prev);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setFallbackFullscreen(false);
      }
    }

    container.addEventListener("mousedown", handleToolbarMouseDown, true);
    container.addEventListener("click", handleFallbackFullscreenClick);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      container.removeEventListener("mousedown", handleToolbarMouseDown, true);
      container.removeEventListener("click", handleFallbackFullscreenClick);
      document.removeEventListener("keydown", handleKeyDown);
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
      className="modulo7-viewer-shell w-full max-w-full overflow-hidden rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-card)] shadow-xs"
      style={
        fileKind === "image"
          ? ({ "--modulo7-image-zoom": String(imageZoom) } as CSSProperties)
          : undefined
      }
    >
      <DocViewer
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
    </section>
  );
}
