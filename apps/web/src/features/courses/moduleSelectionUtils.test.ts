import type { CanvasFile } from "@modulo7/shared";
import { describe, expect, it } from "vitest";
import {
  buildSharedFilesChatMessage,
  computeSelectionTotals,
  formatMegabytes,
  formatPageCount,
  isPdfFile,
} from "./moduleSelectionUtils.ts";

function makeFile(overrides: Partial<CanvasFile> & { id: number }): CanvasFile {
  return {
    display_name: `File_${overrides.id}.pdf`,
    filename: `file_${overrides.id}.pdf`,
    size: 0,
    "content-type": "application/pdf",
    url: `https://files.example.com/${overrides.id}`,
    ...overrides,
  };
}

describe("moduleSelectionUtils", () => {
  it("detects PDF files by MIME type or extension", () => {
    expect(isPdfFile(makeFile({ id: 1, "content-type": "application/pdf" }))).toBe(true);
    expect(
      isPdfFile(
        makeFile({
          id: 2,
          "content-type": "application/octet-stream",
          filename: "guia.PDF",
          display_name: "Guía",
        }),
      ),
    ).toBe(true);
    expect(
      isPdfFile(
        makeFile({
          id: 3,
          "content-type": "image/png",
          filename: "diagrama.png",
          display_name: "diagrama.png",
        }),
      ),
    ).toBe(false);
    expect(isPdfFile(undefined)).toBe(false);
  });

  it("formats megabytes and page counts cleanly with em-dash fallback", () => {
    expect(formatMegabytes(1024 * 1024 * 2.5)).toBe("2.50 MB");
    expect(formatMegabytes(0)).toBe("0.00 MB");
    expect(formatMegabytes(null)).toBe("—");
    expect(formatMegabytes(undefined)).toBe("—");

    expect(formatPageCount(12)).toBe("12 pág.");
    expect(formatPageCount(0)).toBe("—");
    expect(formatPageCount(null)).toBe("—");
    expect(formatPageCount(undefined)).toBe("—");
  });

  it("computes selection totals summing known pages and reporting em-dash when none are known", () => {
    const fileA = makeFile({ id: 1, size: 1024 * 1024 });
    const fileB = makeFile({ id: 2, size: 2 * 1024 * 1024 });
    const fileC = makeFile({
      id: 3,
      size: 512 * 1024,
      "content-type": "text/plain",
      filename: "notas.txt",
      display_name: "notas.txt",
    });

    const withPages = computeSelectionTotals([fileA, fileB, fileC], { 1: 10, 2: null, 3: undefined });
    expect(withPages.count).toBe(3);
    expect(withPages.totalBytes).toBe(3.5 * 1024 * 1024);
    expect(withPages.totalMegabytesLabel).toBe("3.50 MB");
    expect(withPages.hasKnownPages).toBe(true);
    expect(withPages.totalPages).toBe(10);
    expect(withPages.totalPagesLabel).toBe("10 pág.");

    const withoutPages = computeSelectionTotals([fileB, fileC], {});
    expect(withoutPages.hasKnownPages).toBe(false);
    expect(withoutPages.totalPagesLabel).toBe("—");
  });

  it("builds a readable chat message with optional note", () => {
    const files = [
      makeFile({ id: 10, display_name: "Tema 1.pdf", size: 1024 * 1024 }),
      makeFile({ id: 11, display_name: "Tema 2.pdf", size: 2 * 1024 * 1024 }),
    ];
    const message = buildSharedFilesChatMessage("Cálculo II", 101, files, "Revisen esto");
    expect(message).toContain("2 archivos compartidos de Cálculo II:");
    expect(message).toContain("Tema 1.pdf (1.00 MB)");
    expect(message).toContain("/courses/101/files/10");
    expect(message).toContain("Tema 2.pdf (2.00 MB)");
    expect(message).toContain("Revisen esto");
  });
});
