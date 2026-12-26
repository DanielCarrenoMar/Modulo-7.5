import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { GoogleSessionExpiredError, googleSession } from "../../auth/googleSession.ts";
import { mswServer } from "../../../test/msw.ts";
import { driveRepository } from "./driveRepository.ts";

describe("exportCourseToNotebook Drive sync format and deduplication", () => {
  beforeEach(() => {
    localStorage.clear();
    googleSession.setStored({
      accessToken: "drive-token",
      expiresAt: Date.now() + 60 * 60 * 1000,
    });
  });

  it("reuses already-synced files in 'modulo 7.5/<courseName>' without re-uploading them", async () => {
    const createdFolders: Array<{ name: string; parents?: string[] }> = [];
    const uploadedNames: string[] = [];

    mswServer.use(
      http.get("https://www.googleapis.com/drive/v3/files", ({ request }) => {
        const q = URL.parse(request.url)?.searchParams.get("q") ?? "";
        if (q.includes("modulo 7.5")) {
          return HttpResponse.json({ files: [{ id: "root-m75", name: "modulo 7.5" }] });
        }
        if (q.includes("Ingeniería de Software II")) {
          return HttpResponse.json({
            files: [{ id: "course-folder-101", name: "Ingeniería de Software II" }],
          });
        }
        return HttpResponse.json({
          files: [
            { id: "drive-file-1", name: "Guia_1.pdf" },
            { id: "drive-file-2", name: "Guia_2.pdf" },
          ],
        });
      }),
      http.post("https://www.googleapis.com/drive/v3/files", async ({ request }) => {
        const body = (await request.json()) as { name: string; parents?: string[] };
        createdFolders.push(body);
        return HttpResponse.json({ id: "unexpected-folder", name: body.name });
      }),
      http.post("https://www.googleapis.com/upload/drive/v3/files", async ({ request }) => {
        const raw = await request.text();
        const match = raw.match(/"name":"([^"]+)"/);
        if (match?.[1]) {
          uploadedNames.push(match[1]);
        }
        return HttpResponse.json({ id: `uploaded-${uploadedNames.length}` });
      }),
    );

    const result = await driveRepository.exportCourseToNotebook({
      courseId: 101,
      courseName: "Ingeniería de Software II",
      notebookName: "M75-101-MiNombre",
      notebookUrl: "https://notebook.google.com/notebook",
      files: [
        { name: "Guia_1.pdf", mimeType: "application/pdf", content: "pdf-1" },
        { name: "Guia_2.pdf", mimeType: "application/pdf", content: "pdf-2" },
      ],
    });

    expect(createdFolders).toEqual([]);
    expect(uploadedNames).toEqual([]);
    expect(result).toEqual({
      mode: "reused",
      folderId: "course-folder-101",
      folderName: "Ingeniería de Software II",
      fileCount: 2,
      uploadedCount: 0,
      reusedCount: 2,
      notebookUrl: "https://notebook.google.com/notebook",
    });
  });

  it("creates 'modulo 7.5/<courseName>' and uploads only missing files when partially synced", async () => {
    const createdFolders: Array<{ name: string; parents?: string[] }> = [];
    const uploadedNames: string[] = [];

    mswServer.use(
      http.get("https://www.googleapis.com/drive/v3/files", ({ request }) => {
        const q = URL.parse(request.url)?.searchParams.get("q") ?? "";
        if (q.includes("modulo 7.5")) {
          return HttpResponse.json({ files: [{ id: "root-m75", name: "modulo 7.5" }] });
        }
        if (q.includes("Bases de Datos")) {
          return HttpResponse.json({
            files: [{ id: "course-folder-202", name: "Bases de Datos" }],
          });
        }
        return HttpResponse.json({
          files: [{ id: "cached-id", name: "Cached.pdf" }],
        });
      }),
      http.post("https://www.googleapis.com/drive/v3/files", async ({ request }) => {
        const body = (await request.json()) as { name: string; parents?: string[] };
        createdFolders.push(body);
        return HttpResponse.json({ id: `folder-${createdFolders.length}`, name: body.name });
      }),
      http.post("https://www.googleapis.com/upload/drive/v3/files", async ({ request }) => {
        const raw = await request.text();
        const match = raw.match(/"name":"([^"]+)"/);
        if (match?.[1]) {
          uploadedNames.push(match[1]);
        }
        return HttpResponse.json({ id: `uploaded-${uploadedNames.length}` });
      }),
    );

    const result = await driveRepository.exportCourseToNotebook({
      courseId: 202,
      courseName: "Bases de Datos",
      notebookUrl: "https://notebook.google.com/notebook",
      files: [
        { name: "Cached.pdf", mimeType: "application/pdf", content: "pdf-1" },
        { name: "Nuevo.pdf", mimeType: "application/pdf", content: "pdf-2" },
      ],
    });

    expect(createdFolders).toEqual([]);
    expect(uploadedNames).toEqual(["Nuevo.pdf"]);
    expect(result).toEqual({
      mode: "created",
      folderId: "course-folder-202",
      folderName: "Bases de Datos",
      fileCount: 2,
      uploadedCount: 1,
      reusedCount: 1,
      notebookUrl: "https://notebook.google.com/notebook",
    });
  });

  it("creates course folder under 'modulo 7.5' using courseName format when it does not exist", async () => {
    const createdFolders: Array<{ name: string; parents?: string[] }> = [];
    const uploadedNames: string[] = [];

    mswServer.use(
      http.get("https://www.googleapis.com/drive/v3/files", ({ request }) => {
        const q = URL.parse(request.url)?.searchParams.get("q") ?? "";
        if (q.includes("modulo 7.5")) {
          return HttpResponse.json({ files: [{ id: "root-m75", name: "modulo 7.5" }] });
        }
        return HttpResponse.json({ files: [] });
      }),
      http.post("https://www.googleapis.com/drive/v3/files", async ({ request }) => {
        const body = (await request.json()) as { name: string; parents?: string[] };
        createdFolders.push(body);
        return HttpResponse.json({ id: "new-course-folder", name: body.name });
      }),
      http.post("https://www.googleapis.com/upload/drive/v3/files", async ({ request }) => {
        const raw = await request.text();
        const match = raw.match(/"name":"([^"]+)"/);
        if (match?.[1]) {
          uploadedNames.push(match[1]);
        }
        return HttpResponse.json({ id: "uploaded-1" });
      }),
    );

    const result = await driveRepository.exportCourseToNotebook({
      courseId: 303,
      courseName: "Investigación de Operaciones",
      notebookName: "M75-303-Investigación de Operaciones",
      notebookUrl: "https://notebook.google.com/notebook",
      files: [{ name: "Simplex.pdf", mimeType: "application/pdf", content: "pdf-simplex" }],
    });

    expect(createdFolders).toEqual([
      {
        name: "Investigación de Operaciones",
        mimeType: "application/vnd.google-apps.folder",
        parents: ["root-m75"],
      },
    ]);
    expect(uploadedNames).toEqual(["Simplex.pdf"]);
    expect(result.mode).toBe("created");
    expect(result.folderName).toBe("Investigación de Operaciones");
    expect(result.uploadedCount).toBe(1);
    expect(result.reusedCount).toBe(0);
  });

  it("throws GoogleSessionExpiredError when no valid Google session is stored", async () => {
    googleSession.setStored(null);

    await expect(
      driveRepository.exportCourseToNotebook({
        courseId: 404,
        courseName: "Compiladores",
        files: [],
      }),
    ).rejects.toBeInstanceOf(GoogleSessionExpiredError);
  });
});
