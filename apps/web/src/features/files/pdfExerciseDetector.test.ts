import { afterEach, describe, expect, it, vi } from "vitest";
import {
  copyPngBlobToClipboard,
  detectExerciseRegionsOnPage,
  linkMultiPageExercises,
  supportsClipboardImageWrite,
  type PdfTextItemBox,
} from "./pdfExerciseDetector.ts";

function line(
  str: string,
  y: number,
  x = 40,
  width = 300,
  height = 12,
): PdfTextItemBox {
  return { str, x, y, width, height };
}

describe("detectExerciseRegionsOnPage", () => {
  const PAGE_W = 600;
  const PAGE_H = 800;

  it("detects explicit keyword exercise headers and spans until next header", () => {
    const items: PdfTextItemBox[] = [
      line("Guía de Cálculo II", 760, 180, 200, 16),
      line("Ejercicio 1: Calcule la siguiente integral", 700),
      line("∫ x^2 dx desde 0 hasta 3", 680, 60, 220),
      line("a) Use sustitución", 660, 60, 160),
      line("b) Verifique su resultado", 640, 60, 180),
      line("Problema 2. Determine el límite", 580),
      line("lim (x->0) sin(x)/x", 560, 60, 180),
      line("Soluciones:", 500, 40, 100),
      line("1) 9", 480, 40, 60),
    ];

    const result = detectExerciseRegionsOnPage(items, PAGE_W, PAGE_H, 1);
    expect(result.hasText).toBe(true);
    expect(result.regions).toHaveLength(2);

    const [ex1, ex2] = result.regions;
    expect(ex1!.label).toBe("Ejercicio 1");
    expect(ex2!.label).toBe("Problema 2");

    // Top-down normalized coords: ex1 sits above ex2.
    expect(ex1!.y).toBeLessThan(ex2!.y);
    expect(ex1!.y + ex1!.height).toBeLessThan(ex2!.y);

    // Sub-items a) and b) must stay inside Ejercicio 1 rather than creating separate boxes.
    expect(ex1!.height).toBeGreaterThan(0.08);

    // Stop before "Soluciones:".
    expect(ex2!.y + ex2!.height).toBeLessThan((PAGE_H - 500) / PAGE_H);

    for (const region of result.regions) {
      expect(region.x).toBeGreaterThanOrEqual(0);
      expect(region.y).toBeGreaterThanOrEqual(0);
      expect(region.x + region.width).toBeLessThanOrEqual(1);
      expect(region.y + region.height).toBeLessThanOrEqual(1);
    }
  });

  it("detects numbered exercise patterns when no keyword headers exist", () => {
    const items: PdfTextItemBox[] = [
      line("1. Resuelva la ecuación diferencial", 720),
      line("y' + 2y = 0", 700, 60, 140),
      line("2) Demuestre el teorema de Rolle", 640),
      line("para una función continua en [a,b].", 620, 60, 260),
      line("Página 1 de 3", 30, 250, 100),
    ];

    const result = detectExerciseRegionsOnPage(items, PAGE_W, PAGE_H, 1);
    expect(result.hasText).toBe(true);
    expect(result.regions).toHaveLength(2);
    expect(result.regions[0]!.label).toBe("Ejercicio 1");
    expect(result.regions[1]!.label).toBe("Ejercicio 2");
  });

  it("falls back to lettered sub-items when no top-level headers exist", () => {
    const items: PdfTextItemBox[] = [
      line("a) Determine el dominio de f(x)", 720),
      line("con x distinto de cero.", 700, 60, 200),
      line("b) Encuentre las asíntotas", 650),
      line("verticales y horizontales.", 630, 60, 200),
    ];

    const result = detectExerciseRegionsOnPage(items, PAGE_W, PAGE_H, 2);
    expect(result.hasText).toBe(true);
    expect(result.regions).toHaveLength(2);
    expect(result.regions[0]!.label).toBe("Inciso a)");
    expect(result.regions[1]!.label).toBe("Inciso b)");
    expect(result.regions[0]!.pageNumber).toBe(2);
  });

  it("reports hasText false for empty or scanned-like pages", () => {
    expect(detectExerciseRegionsOnPage([], PAGE_W, PAGE_H, 1)).toEqual({
      pageNumber: 1,
      regions: [],
      hasText: false,
      leadingContinuation: null,
    });

    expect(
      detectExerciseRegionsOnPage([line("  ", 500), line("1", 20)], PAGE_W, PAGE_H, 1),
    ).toEqual({
      pageNumber: 1,
      regions: [],
      hasText: false,
      leadingContinuation: null,
    });
  });

  it("reports hasText true with empty regions when text has no exercise markers", () => {
    const items: PdfTextItemBox[] = [
      line("Introducción general al curso", 720),
      line("Este documento describe el contenido programático.", 695),
    ];
    const result = detectExerciseRegionsOnPage(items, PAGE_W, PAGE_H, 1);
    expect(result.hasText).toBe(true);
    expect(result.regions).toEqual([]);
    expect(result.leadingContinuation).not.toBeNull();
  });

  it("links a numbered exercise that splits across two pages", () => {
    const page1 = detectExerciseRegionsOnPage(
      [
        line("1. Calcule la integral definida", 720),
        line("y demuestre cada paso intermedio:", 695, 60, 260),
      ],
      PAGE_W,
      PAGE_H,
      1,
    );
    const page2 = detectExerciseRegionsOnPage(
      [
        line("Página 2 de 4", 770, 250, 100),
        line("usando el cambio de variable u = x^2 + 1.", 730, 60, 260),
        line("2. Determine el valor propio", 640),
        line("de la matriz A.", 615, 60, 160),
      ],
      PAGE_W,
      PAGE_H,
      2,
    );

    expect(page2.leadingContinuation).not.toBeNull();

    const linked = linkMultiPageExercises([page1, page2]);
    const p1Regions = linked.get(1)!;
    const p2Regions = linked.get(2)!;

    expect(p1Regions).toHaveLength(1);
    expect(p1Regions[0]!.label).toBe("Ejercicio 1");
    expect(p1Regions[0]!.isContinuation).toBe(false);
    expect(p1Regions[0]!.segments).toHaveLength(2);
    expect(p1Regions[0]!.segments[0]!.pageNumber).toBe(1);
    expect(p1Regions[0]!.segments[1]!.pageNumber).toBe(2);

    // Page 2 gets the continuation box linked to Ejercicio 1 AND Ejercicio 2 separately.
    expect(p2Regions).toHaveLength(2);
    expect(p2Regions[0]!.groupId).toBe(p1Regions[0]!.groupId);
    expect(p2Regions[0]!.isContinuation).toBe(true);
    expect(p2Regions[0]!.label).toBe("Ejercicio 1");
    expect(p2Regions[0]!.segments).toHaveLength(2);
    expect(p2Regions[1]!.label).toBe("Ejercicio 2");
    expect(p2Regions[1]!.segments).toHaveLength(1);
  });

  it("follows an exercise across a full continuation page without headers", () => {
    const page1 = detectExerciseRegionsOnPage(
      [line("Ejercicio 1: Demuestre el lema", 720), line("Parte inicial...", 695, 60, 200)],
      PAGE_W,
      PAGE_H,
      1,
    );
    const page2 = detectExerciseRegionsOnPage(
      [
        line("Desarrollo extendido del ejercicio", 730, 60, 260),
        line("Segunda línea de demostración", 700, 60, 260),
      ],
      PAGE_W,
      PAGE_H,
      2,
    );
    const page3 = detectExerciseRegionsOnPage(
      [
        line("Conclusión final del ejercicio.", 730, 60, 240),
        line("Ejercicio 2: Otro problema", 640),
        line("Texto del segundo.", 615, 60, 180),
      ],
      PAGE_W,
      PAGE_H,
      3,
    );

    const linked = linkMultiPageExercises([page1, page2, page3]);
    const ex1 = linked.get(1)![0]!;
    expect(ex1.segments.map((s) => s.pageNumber)).toEqual([1, 2, 3]);
    expect(linked.get(2)![0]!.groupId).toBe(ex1.groupId);
    expect(linked.get(3)![0]!.groupId).toBe(ex1.groupId);
    expect(linked.get(3)![1]!.label).toBe("Ejercicio 2");
  });

  it("ignores standalone page numbers at the bottom of the page", () => {
    const items: PdfTextItemBox[] = [
      line("Ejercicio 1: Calcule la derivada", 700),
      line("f(x) = sin(x) * cos(x)", 680, 60, 180),
      line("2", 25, 295, 10),
    ];

    const result = detectExerciseRegionsOnPage(items, PAGE_W, PAGE_H, 2);
    expect(result.regions).toHaveLength(1);
    const region = result.regions[0]!;
    // Bottom of the region should stay near y=680, not stretch down to page number y=25.
    expect(region.y + region.height).toBeLessThan(0.25);
  });
});

describe("clipboard image support and copy", () => {
  const originalClipboard = navigator.clipboard;
  const originalClipboardItem = (globalThis as { ClipboardItem?: typeof ClipboardItem })
    .ClipboardItem;

  afterEach(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: originalClipboard,
      configurable: true,
    });
    Object.defineProperty(globalThis, "ClipboardItem", {
      value: originalClipboardItem,
      configurable: true,
    });
  });

  it("returns false when clipboard.write or ClipboardItem is unavailable", () => {
    Object.defineProperty(navigator, "clipboard", {
      value: undefined,
      configurable: true,
    });
    expect(supportsClipboardImageWrite()).toBe(false);

    Object.defineProperty(navigator, "clipboard", {
      value: { write: vi.fn<() => Promise<void>>() },
      configurable: true,
    });
    Object.defineProperty(globalThis, "ClipboardItem", {
      value: undefined,
      configurable: true,
    });
    expect(supportsClipboardImageWrite()).toBe(false);
  });

  it("returns true and writes an image/png ClipboardItem when supported", async () => {
    const writeMock = vi.fn<(items: ClipboardItem[]) => Promise<void>>(async (_items: ClipboardItem[]) => {});
    class MockClipboardItem {
      items: Record<string, Blob>;
      constructor(items: Record<string, Blob>) {
        this.items = items;
      }
    }

    Object.defineProperty(navigator, "clipboard", {
      value: { write: writeMock },
      configurable: true,
    });
    Object.defineProperty(globalThis, "ClipboardItem", {
      value: MockClipboardItem,
      configurable: true,
    });

    expect(supportsClipboardImageWrite()).toBe(true);

    const png = new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" });
    await copyPngBlobToClipboard(png);

    expect(writeMock).toHaveBeenCalledTimes(1);
    const firstArg = writeMock.mock.calls[0]?.[0] as unknown as MockClipboardItem[];
    expect(firstArg).toHaveLength(1);
    expect(firstArg[0]!.items["image/png"]).toBe(png);
  });
});
