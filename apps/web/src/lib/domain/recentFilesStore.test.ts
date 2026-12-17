import { describe, expect, it } from "vitest";
import {
  MAX_RECENT_FILES,
  clearRecentFiles,
  getRecentFiles,
  recordRecentFile,
} from "./recentFilesStore.ts";

describe("recentFilesStore", () => {
  it("records files in most-recent-first order and caps the list at 4 items", () => {
    expect(MAX_RECENT_FILES).toBe(4);
    expect(getRecentFiles()).toEqual([]);

    for (let i = 1; i <= 5; i += 1) {
      recordRecentFile({
        fileId: 100 + i,
        courseId: 101,
        displayName: `Archivo ${i}.pdf`,
        courseName: "Ingeniería de Software II",
        openedAt: `2026-10-0${i}T10:00:00.000Z`,
      });
    }

    const recent = getRecentFiles();
    expect(recent).toHaveLength(4);
    expect(recent.map((item) => item.fileId)).toEqual([105, 104, 103, 102]);
    expect(recent.map((item) => item.displayName)).toEqual([
      "Archivo 5.pdf",
      "Archivo 4.pdf",
      "Archivo 3.pdf",
      "Archivo 2.pdf",
    ]);
  });

  it("moves a re-opened file to the top without duplicating and preserves courseName", () => {
    recordRecentFile({
      fileId: 1,
      courseId: 101,
      displayName: "Guia.pdf",
      courseName: "Ingeniería de Software II",
      openedAt: "2026-10-01T10:00:00.000Z",
    });
    recordRecentFile({
      fileId: 2,
      courseId: 102,
      displayName: "Laboratorio.pdf",
      courseName: "Sistemas Distribuidos",
      openedAt: "2026-10-02T10:00:00.000Z",
    });
    recordRecentFile({
      fileId: 1,
      courseId: 101,
      displayName: "Guia.pdf",
      openedAt: "2026-10-03T10:00:00.000Z",
    });

    const recent = getRecentFiles();
    expect(recent).toHaveLength(2);
    expect(recent[0]).toEqual({
      fileId: 1,
      courseId: 101,
      displayName: "Guia.pdf",
      courseName: "Ingeniería de Software II",
      openedAt: "2026-10-03T10:00:00.000Z",
    });
    expect(recent[1]?.fileId).toBe(2);
  });

  it("ignores invalid entries and recovers gracefully from corrupted localStorage", () => {
    localStorage.setItem("modulo7:recent-files", "{not-json");
    expect(getRecentFiles()).toEqual([]);

    recordRecentFile({
      fileId: Number.NaN,
      courseId: 101,
      displayName: "Invalido.pdf",
    });
    recordRecentFile({
      fileId: 10,
      courseId: 101,
      displayName: "   ",
    });
    expect(getRecentFiles()).toEqual([]);

    recordRecentFile({
      fileId: 42,
      courseId: 101,
      displayName: "Valido.pdf",
      openedAt: "2026-10-05T10:00:00.000Z",
    });
    expect(getRecentFiles()).toHaveLength(1);

    clearRecentFiles();
    expect(getRecentFiles()).toEqual([]);
  });
});
