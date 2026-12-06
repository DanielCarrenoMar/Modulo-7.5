import { afterEach, describe, expect, it, vi } from "vitest";
import {
  exportCourseToGeminiNotebook,
  isWorkspaceGoogleAccount,
  WORKSPACE_NOTEBOOK_CREATING_URL,
  type WorkspaceNotebookFallbackResult,
} from "./notebookClient.ts";

describe("isWorkspaceGoogleAccount", () => {
  it("returns false for personal Gmail or missing email and true for institutional/enterprise domains", () => {
    expect(isWorkspaceGoogleAccount(undefined)).toBe(false);
    expect(isWorkspaceGoogleAccount("")).toBe(false);
    expect(isWorkspaceGoogleAccount("persona@gmail.com")).toBe(false);
    expect(isWorkspaceGoogleAccount("persona@googlemail.com")).toBe(false);
    expect(isWorkspaceGoogleAccount("estudiante@est.ucab.edu.ve")).toBe(true);
    expect(isWorkspaceGoogleAccount("profesor@ucab.edu.ve")).toBe(true);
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
      notebookUrl: WORKSPACE_NOTEBOOK_CREATING_URL,
    }));

    const result = await exportCourseToGeminiNotebook({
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
      notebookUrl: "https://notebook.google.com/notebook/creating",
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
      notebookUrl: WORKSPACE_NOTEBOOK_CREATING_URL,
    }));

    const result = await exportCourseToGeminiNotebook({
      accessToken: "token-123",
      courseId: 202,
      courseName: "Bases",
      files: [],
      onWorkspaceFallback,
    });

    expect(onWorkspaceFallback).toHaveBeenCalledTimes(1);
    expect(result.mode).toBe("drive-fallback");
    expect(result.notebookUrl).toBe("https://notebook.google.com/notebook/creating");
  });
});
