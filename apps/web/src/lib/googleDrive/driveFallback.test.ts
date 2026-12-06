import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { exportCourseToNotebook } from "./driveClient.ts";

describe("exportCourseToNotebook Drive sync format and deduplication", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("reuses already-synced files in 'modulo 7.5/<courseName>' without re-uploading them", async () => {
    const createdFolders: Array<{ name: string; parents?: string[] }> = [];
    const uploadedNames: string[] = [];

    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method ?? "GET").toUpperCase();

      if (url.startsWith("https://www.googleapis.com/drive/v3/files") && method === "GET") {
        const parsed = URL.parse(url);
        const q = parsed?.searchParams.get("q") ?? "";
        if (q.includes("modulo 7.5")) {
          return Response.json({ files: [{ id: "root-m75", name: "modulo 7.5" }] });
        }
        if (q.includes("Ingeniería de Software II")) {
          return Response.json({
            files: [{ id: "course-folder-101", name: "Ingeniería de Software II" }],
          });
        }
        return Response.json({
          files: [
            { id: "drive-file-1", name: "Guia_1.pdf" },
            { id: "drive-file-2", name: "Guia_2.pdf" },
          ],
        });
      }

      if (url.startsWith("https://www.googleapis.com/drive/v3/files") && method === "POST") {
        const body = JSON.parse(String(init?.body ?? "{}")) as { name: string; parents?: string[] };
        createdFolders.push(body);
        return Response.json({ id: "unexpected-folder", name: body.name });
      }

      if (url.startsWith("https://www.googleapis.com/upload/drive/v3/files")) {
        const raw = init?.body instanceof Blob ? await init.body.text() : String(init?.body ?? "");
        const match = raw.match(/"name":"([^"]+)"/);
        if (match?.[1]) {
          uploadedNames.push(match[1]);
        }
        return Response.json({ id: `uploaded-${uploadedNames.length}` });
      }

      return Response.json({});
    });

    vi.stubGlobal("fetch", fetchMock);

    const result = await exportCourseToNotebook({
      accessToken: "drive-token",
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

    const cache = JSON.parse(
      localStorage.getItem("modulo7:google-drive-synced-files") ?? "{}",
    ) as Record<string, string>;
    expect(cache["course-folder-101:Guia_1.pdf"]).toBe("drive-file-1");
    expect(cache["course-folder-101:Guia_2.pdf"]).toBe("drive-file-2");
  });

  it("creates 'modulo 7.5/<courseName>' and uploads only missing files when partially synced", async () => {
    const createdFolders: Array<{ name: string; parents?: string[] }> = [];
    const uploadedNames: string[] = [];

    localStorage.setItem(
      "modulo7:google-drive-synced-files",
      JSON.stringify({ "course-folder-202:Cached.pdf": "cached-id" }),
    );

    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method ?? "GET").toUpperCase();

      if (url.startsWith("https://www.googleapis.com/drive/v3/files") && method === "GET") {
        const parsed = URL.parse(url);
        const q = parsed?.searchParams.get("q") ?? "";
        if (q.includes("modulo 7.5")) {
          return Response.json({ files: [{ id: "root-m75", name: "modulo 7.5" }] });
        }
        if (q.includes("Bases de Datos")) {
          return Response.json({
            files: [{ id: "course-folder-202", name: "Bases de Datos" }],
          });
        }
        return Response.json({ files: [] });
      }

      if (url.startsWith("https://www.googleapis.com/drive/v3/files") && method === "POST") {
        const body = JSON.parse(String(init?.body ?? "{}")) as { name: string; parents?: string[] };
        createdFolders.push(body);
        return Response.json({ id: `folder-${createdFolders.length}`, name: body.name });
      }

      if (url.startsWith("https://www.googleapis.com/upload/drive/v3/files")) {
        const raw = init?.body instanceof Blob ? await init.body.text() : String(init?.body ?? "");
        const match = raw.match(/"name":"([^"]+)"/);
        if (match?.[1]) {
          uploadedNames.push(match[1]);
        }
        return Response.json({ id: `uploaded-${uploadedNames.length}` });
      }

      return Response.json({});
    });

    vi.stubGlobal("fetch", fetchMock);

    const result = await exportCourseToNotebook({
      accessToken: "drive-token",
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

    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method ?? "GET").toUpperCase();

      if (url.startsWith("https://www.googleapis.com/drive/v3/files") && method === "GET") {
        const parsed = URL.parse(url);
        const q = parsed?.searchParams.get("q") ?? "";
        if (q.includes("modulo 7.5")) {
          return Response.json({ files: [{ id: "root-m75", name: "modulo 7.5" }] });
        }
        return Response.json({ files: [] });
      }

      if (url.startsWith("https://www.googleapis.com/drive/v3/files") && method === "POST") {
        const body = JSON.parse(String(init?.body ?? "{}")) as { name: string; parents?: string[] };
        createdFolders.push(body);
        return Response.json({ id: "new-course-folder", name: body.name });
      }

      if (url.startsWith("https://www.googleapis.com/upload/drive/v3/files")) {
        const raw = init?.body instanceof Blob ? await init.body.text() : String(init?.body ?? "");
        const match = raw.match(/"name":"([^"]+)"/);
        if (match?.[1]) {
          uploadedNames.push(match[1]);
        }
        return Response.json({ id: "uploaded-1" });
      }

      return Response.json({});
    });

    vi.stubGlobal("fetch", fetchMock);

    const result = await exportCourseToNotebook({
      accessToken: "drive-token",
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
});
