import type { CanvasFile } from "@modulo7/shared";
import { describe, expect, it } from "vitest";
import { buildFilePushMessages, detectFileUpdates } from "./fileMonitor.ts";

function makeFile(overrides: Partial<CanvasFile> = {}): CanvasFile {
  return {
    id: 901,
    folder_id: 12,
    display_name: "Programa.pdf",
    filename: "Programa.pdf",
    "content-type": "application/pdf",
    url: "https://modulo7.ucab.edu.ve/files/901/download",
    size: 1024,
    created_at: "2026-12-01T10:00:00Z",
    updated_at: "2026-12-01T10:00:00Z",
    ...overrides,
  };
}

describe("fileMonitor", () => {
  it("detects created and updated files while ignoring unchanged, hidden, and locked files", () => {
    const courseNames = { 101: "Cálculo II" };
    const initial = detectFileUpdates(
      "user-1",
      [
        { courseId: 101, file: makeFile({ id: 1, display_name: "Guía 1.pdf" }) },
        { courseId: 101, file: makeFile({ id: 2, display_name: "Oculto.pdf", hidden: true }) },
        {
          courseId: 101,
          file: makeFile({ id: 3, display_name: "Bloqueado.pdf", locked_for_user: true }),
        },
      ],
      [],
      courseNames,
      "2026-12-16T10:00:00Z",
    );

    expect(initial.updates).toHaveLength(1);
    expect(initial.updates[0]).toMatchObject({
      fileId: 1,
      changeKind: "created",
      displayName: "Guía 1.pdf",
    });

    const unchanged = detectFileUpdates(
      "user-1",
      [{ courseId: 101, file: makeFile({ id: 1, display_name: "Guía 1.pdf" }) }],
      initial.nextStates,
      courseNames,
      "2026-12-16T10:15:00Z",
    );
    expect(unchanged.updates).toHaveLength(0);

    const modifiedAndNew = detectFileUpdates(
      "user-1",
      [
        {
          courseId: 101,
          file: makeFile({
            id: 1,
            display_name: "Guía 1.pdf",
            size: 2048,
            updated_at: "2026-12-16T10:20:00Z",
          }),
        },
        { courseId: 101, file: makeFile({ id: 4, display_name: "Guía 2.pdf" }) },
      ],
      unchanged.nextStates,
      courseNames,
      "2026-12-16T10:30:00Z",
    );

    expect(modifiedAndNew.updates).toHaveLength(2);
    expect(modifiedAndNew.updates.map((u) => [u.fileId, u.changeKind])).toEqual([
      [1, "updated"],
      [4, "created"],
    ]);
  });

  it("sends individual notification for 1 update and groups >= 2 updates per course", () => {
    const singleCourse = buildFilePushMessages([
      {
        fileId: 10,
        courseId: 101,
        courseName: "Cálculo II",
        displayName: "Parcial 1.pdf",
        changeKind: "created",
        stateHash: "h1",
      },
    ]);
    expect(singleCourse).toEqual([
      {
        kind: "file_update",
        title: "Nuevo archivo: Cálculo II",
        body: "Parcial 1.pdf",
        tag: "file-10",
        url: "/courses/101/files/10",
        data: { courseId: 101, fileId: 10, changeKind: "created" },
      },
    ]);

    const grouped = buildFilePushMessages([
      {
        fileId: 10,
        courseId: 101,
        courseName: "Cálculo II",
        displayName: "Parcial 1.pdf",
        changeKind: "created",
        stateHash: "h1",
      },
      {
        fileId: 11,
        courseId: 101,
        courseName: "Cálculo II",
        displayName: "Solución.pdf",
        changeKind: "created",
        stateHash: "h2",
      },
      {
        fileId: 12,
        courseId: 101,
        courseName: "Cálculo II",
        displayName: "Programa.pdf",
        changeKind: "updated",
        stateHash: "h3",
      },
    ]);
    expect(grouped).toEqual([
      {
        kind: "file_update",
        title: "Archivos en Cálculo II",
        body: "2 archivos nuevos y 1 actualizado",
        tag: "files-course-101",
        url: "/courses/101",
        data: { courseId: 101, fileIds: [10, 11, 12], createdCount: 2, updatedCount: 1 },
      },
    ]);
  });
});
