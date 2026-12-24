import { useEffect, useState } from "react";

const KEYBOARD_HEIGHT_DROP_THRESHOLD_PX = 120;

const NON_TEXT_INPUT_TYPES = new Set([
  "button",
  "checkbox",
  "color",
  "file",
  "hidden",
  "image",
  "radio",
  "range",
  "reset",
  "submit",
]);

/**
 * Conserva la altura máxima observada por ancho de viewport para detectar
 * la apertura del teclado virtual incluso cuando el documento usa
 * `interactive-widget=resizes-content` (donde `window.innerHeight` y
 * `visualViewport.height` disminuyen a la vez).
 */
const maxHeightByViewportWidth = new Map<number, number>();

function getViewportSize(): { width: number; height: number } {
  if (typeof window === "undefined") {
    return { width: 0, height: 0 };
  }
  const visualViewport = window.visualViewport;
  const width = Math.round(visualViewport?.width ?? window.innerWidth);
  const height = Math.round(visualViewport?.height ?? window.innerHeight);
  return { width, height };
}

function isEditableElement(element: Element | null): boolean {
  if (!element || !(element instanceof HTMLElement)) {
    return false;
  }
  if (element.isContentEditable) {
    return true;
  }
  if (element instanceof HTMLTextAreaElement) {
    return !element.disabled && !element.readOnly;
  }
  if (element instanceof HTMLInputElement) {
    return (
      !element.disabled &&
      !element.readOnly &&
      !NON_TEXT_INPUT_TYPES.has(element.type.toLowerCase())
    );
  }
  return false;
}

function detectVirtualKeyboardOpen(): boolean {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return false;
  }
  const { width, height } = getViewportSize();
  if (width <= 0 || height <= 0) {
    return false;
  }

  const previousMax = maxHeightByViewportWidth.get(width) ?? 0;
  const baselineHeight = Math.max(previousMax, height);
  maxHeightByViewportWidth.set(width, baselineHeight);

  const heightDrop = baselineHeight - height;
  return (
    heightDrop > KEYBOARD_HEIGHT_DROP_THRESHOLD_PX && isEditableElement(document.activeElement)
  );
}

/**
 * Indica si el teclado virtual móvil está abierto.
 * Útil para evitar que elementos fijos al fondo (como la barra de navegación)
 * suban encima del teclado cuando `interactive-widget=resizes-content` está activo.
 */
export function useVirtualKeyboardOpen(): boolean {
  const [isOpen, setIsOpen] = useState<boolean>(() => detectVirtualKeyboardOpen());

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    const update = () => {
      setIsOpen(detectVirtualKeyboardOpen());
    };

    update();

    const visualViewport = window.visualViewport;
    window.addEventListener("resize", update);
    visualViewport?.addEventListener("resize", update);
    document.addEventListener("focusin", update);
    document.addEventListener("focusout", update);

    return () => {
      window.removeEventListener("resize", update);
      visualViewport?.removeEventListener("resize", update);
      document.removeEventListener("focusin", update);
      document.removeEventListener("focusout", update);
    };
  }, []);

  return isOpen;
}
