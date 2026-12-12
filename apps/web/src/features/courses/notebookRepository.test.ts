import { afterEach, describe, expect, it, vi } from "vitest";
import {
  notebookRepository,
  type WorkspaceNotebookFallbackResult,
} from "./notebookRepository.ts";

describe("isWorkspaceGoogleAccount", () => {
  it("returns false for personal Gmail or missing email and true for institutional/enterprise domains", () => {
    expect(notebookRepository.isWorkspaceGoogleAccount(undefined)).toBe(false);
    expect(notebookRepository.isWorkspaceGoogleAccount("")).toBe(false);
    expect(notebookRepository.isWorkspaceGoogleAccount("persona@gmail.com")).toBe(false);
    expect(notebookRepository.isWorkspaceGoogleAccount("persona@googlemail.com")).toBe(false);
    expect(notebookRepository.isWorkspaceGoogleAccount("estudiante@est.ucab.edu.ve")).toBe(true);
    expect(notebookRepository.isWorkspaceGoogleAccount("profesor@ucab.edu.ve")).toBe(true);
  });
});

describe("exportCourseToGeminiNotebook workspace callback", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("invokes onWorkspaceFallback directly when email is a Workspace account", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const onWorkspaceFallback = vi.fn<() => Promise<WorkspaceNotebookFallbackResult>>(async () => ({
      folderId: "drive-folder-1",
      folderName: "Cuaderno - Algoritmo",
      fileCount: 2,
      notebookUrl: notebookRepository.workspaceCreatingUrl,
    }));

    const result = await notebookRepository.exportCourseToGeminiNotebook({
      accessToken: "token-123",
      email: "alumno@est.ucab.edu.ve",
      courseId: 101,
      courseName: "Algoritmo",
      files: [{ name: "Guia.pdf", mimeType: "application/pdf", content: "contenido" }],
      onWorkspaceFallback,
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(onWorkspaceFallback).toHaveBeenCalledTimes(1);
    expect(result).toEqual({
      mode: "drive-fallback",
      notebookId: "drive-folder-1",
      notebookName: "Cuaderno - Algoritmo",
      notebookUrl: "https://notebook.google.com/notebook",
      fileCount: 2,
      failedCount: 0,
    });
  });

  it("invokes onWorkspaceFallback when Notebook API returns 403 WORKSPACE_ACCOUNT_NOT_SUPPORTED", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      Response.json(
        {
          error: "Workspace account not supported",
          code: "WORKSPACE_ACCOUNT_NOT_SUPPORTED",
        },
        { status: 403 },
      ),
    );
    const onWorkspaceFallback = vi.fn<() => Promise<WorkspaceNotebookFallbackResult>>(async () => ({
      folderId: "drive-folder-2",
      folderName: "Cuaderno - Bases",
      fileCount: 1,
      notebookUrl: notebookRepository.workspaceCreatingUrl,
    }));

    const result = await notebookRepository.exportCourseToGeminiNotebook({
      accessToken: "token-123",
      courseId: 202,
      courseName: "Bases",
      files: [],
      onWorkspaceFallback,
    });

    expect(onWorkspaceFallback).toHaveBeenCalledTimes(1);
    expect(result.mode).toBe("drive-fallback");
    expect(result.notebookUrl).toBe("https://notebook.google.com/notebook");
  });
});
