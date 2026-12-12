import { getWorkerBaseUrl, googleSession } from "../../lib/auth/googleSession.ts";

const MAX_NOTEBOOK_EXPORT_FILES = 20;
const WORKSPACE_NOTEBOOK_CREATING_URL = "https://notebook.google.com/notebook";

export interface NotebookSourceInput {
  id?: number;
  name: string;
  mimeType: string;
  content: Blob | string;
}

export interface CreateGeminiNotebookResult {
  mode?: "notebook" | "drive-fallback";
  notebookId: string;
  notebookName: string;
  notebookUrl: string;
  fileCount: number;
  uploadedCount?: number;
  reusedCount?: number;
  failedCount: number;
}

export interface WorkspaceNotebookFallbackResult {
  folderId: string;
  folderName: string;
  fileCount: number;
  uploadedCount?: number;
  reusedCount?: number;
  notebookUrl: string;
}

export interface NotebookRepository {
  readonly maxExportFiles: number;
  readonly workspaceCreatingUrl: string;
  isWorkspaceGoogleAccount: (email?: string) => boolean;
  extractNotebookId: (resourceName: string) => string;
  buildNotebookUrl: (notebookId: string) => string;
  createNotebook: (
    accessToken: string,
    displayName: string,
  ) => Promise<{ notebookId: string; notebookName: string }>;
  uploadBinarySource: (
    accessToken: string,
    notebookId: string,
    file: { name: string; mimeType: string; content: Blob },
  ) => Promise<void>;
  createTextSource: (
    accessToken: string,
    notebookId: string,
    displayName: string,
    content: string,
  ) => Promise<void>;
  exportCourseToGeminiNotebook: (options: {
    accessToken?: string;
    email?: string;
    courseId: number;
    courseName: string;
    notebookName?: string;
    files: readonly NotebookSourceInput[];
    onWorkspaceFallback?: () => Promise<WorkspaceNotebookFallbackResult>;
  }) => Promise<CreateGeminiNotebookResult>;
}

interface NotebookApiResponse {
  name?: string;
  displayName?: string;
}

interface WorkerErrorPayload {
  error?: string;
  code?: string;
}

class NotebookApiError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = "NotebookApiError";
    this.status = status;
    this.code = code;
  }
}

function isWorkspaceGoogleAccount(email?: string): boolean {
  const normalized = email?.trim().toLowerCase();
  if (!normalized || !normalized.includes("@")) {
    return false;
  }
  const domain = normalized.slice(normalized.lastIndexOf("@") + 1);
  return domain !== "gmail.com" && domain !== "googlemail.com";
}

function isWorkspaceUnsupportedError(error: unknown): boolean {
  if (!(error instanceof NotebookApiError)) {
    return false;
  }
  if (error.status !== 403) {
    return false;
  }
  return error.code === "WORKSPACE_ACCOUNT_NOT_SUPPORTED" || /workspace/i.test(error.message);
}

async function readWorkerError(response: Response, fallback: string): Promise<NotebookApiError> {
  try {
    const payload = (await response.json()) as WorkerErrorPayload;
    if (typeof payload.error === "string" && payload.error.trim().length > 0) {
      const code = typeof payload.code === "string" ? payload.code.trim() : undefined;
      return new NotebookApiError(payload.error.trim(), response.status, code);
    }
  } catch {
    // Ignore invalid JSON error bodies
  }
  return new NotebookApiError(`${fallback} (${response.status})`, response.status);
}

function extractNotebookId(resourceName: string): string {
  return resourceName.replace(/^notebooks\//, "").trim();
}

function buildNotebookUrl(notebookId: string): string {
  return `https://notebooklm.google.com/notebook/${encodeURIComponent(notebookId)}`;
}

async function createNotebook(
  accessToken: string,
  displayName: string,
): Promise<{ notebookId: string; notebookName: string }> {
  const response = await fetch(`${getWorkerBaseUrl()}/notebook/notebooks`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ display_name: displayName }),
  });

  if (!response.ok) {
    throw await readWorkerError(response, "No se pudo crear el cuaderno en Gemini Notebook");
  }

  const data = (await response.json()) as NotebookApiResponse;
  const notebookId = typeof data.name === "string" ? extractNotebookId(data.name) : "";
  if (!notebookId) {
    throw Error("La respuesta de Gemini Notebook no incluyó el identificador del cuaderno.");
  }

  return {
    notebookId,
    notebookName: data.displayName?.trim() || displayName,
  };
}

async function uploadBinarySource(
  accessToken: string,
  notebookId: string,
  file: { name: string; mimeType: string; content: Blob },
): Promise<void> {
  const endpoint = new URL(
    `${getWorkerBaseUrl()}/notebook/notebooks/${encodeURIComponent(notebookId)}/sources/upload`,
    window.location.origin,
  );
  endpoint.searchParams.set("displayName", file.name);

  const response = await fetch(endpoint.toString(), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": file.mimeType || "application/octet-stream",
    },
    body: file.content,
  });

  if (!response.ok) {
    throw await readWorkerError(response, `No se pudo subir "${file.name}"`);
  }
}

async function createTextSource(
  accessToken: string,
  notebookId: string,
  displayName: string,
  content: string,
): Promise<void> {
  const response = await fetch(
    `${getWorkerBaseUrl()}/notebook/notebooks/${encodeURIComponent(notebookId)}/sources`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        displayName,
        textContent: { content },
      }),
    },
  );

  if (!response.ok) {
    throw await readWorkerError(response, `No se pudo agregar "${displayName}"`);
  }
}

async function exportCourseToGeminiNotebook(options: {
  accessToken?: string;
  email?: string;
  courseId: number;
  courseName: string;
  notebookName?: string;
  files: readonly NotebookSourceInput[];
  onWorkspaceFallback?: () => Promise<WorkspaceNotebookFallbackResult>;
}): Promise<CreateGeminiNotebookResult> {
  let accessToken = options.accessToken;
  let email = options.email;

  if (!accessToken) {
    const validSession = await googleSession.ensureValid();
    if (!validSession) {
      throw Error(
        "Tu sesión de Google expiró. Vuelve a iniciar sesión en Ajustes → Servicios de Google.",
      );
    }
    accessToken = validSession.accessToken;
    email = email ?? validSession.email;
  }

  const runWorkspaceFallback = async (): Promise<CreateGeminiNotebookResult> => {
    const fallback = await options.onWorkspaceFallback!();
    return {
      mode: "drive-fallback",
      notebookId: fallback.folderId,
      notebookName: fallback.folderName,
      notebookUrl: fallback.notebookUrl || WORKSPACE_NOTEBOOK_CREATING_URL,
      fileCount: fallback.fileCount,
      ...(typeof fallback.uploadedCount === "number"
        ? { uploadedCount: fallback.uploadedCount }
        : {}),
      ...(typeof fallback.reusedCount === "number" ? { reusedCount: fallback.reusedCount } : {}),
      failedCount: 0,
    };
  };

  if (options.onWorkspaceFallback && isWorkspaceGoogleAccount(email)) {
    return runWorkspaceFallback();
  }

  const targetTitle =
    options.notebookName?.trim() || `M75-${options.courseId}-${options.courseName}`;

  let notebookId: string;
  let notebookName: string;
  try {
    const created = await createNotebook(accessToken, targetTitle);
    notebookId = created.notebookId;
    notebookName = created.notebookName;
  } catch (error) {
    if (options.onWorkspaceFallback && isWorkspaceUnsupportedError(error)) {
      return runWorkspaceFallback();
    }
    throw error;
  }

  const sourcesToUpload: NotebookSourceInput[] =
    options.files.length > 0
      ? options.files.slice(0, MAX_NOTEBOOK_EXPORT_FILES)
      : [
          {
            name: `${options.courseName} - Resumen.txt`,
            mimeType: "text/plain",
            content: `Fuentes del curso ${options.courseName} (ID ${options.courseId}) exportadas desde Módulo 7.5.`,
          },
        ];

  let fileCount = 0;
  let failedCount = 0;

  for (const source of sourcesToUpload) {
    try {
      if (typeof source.content === "string") {
        await createTextSource(accessToken, notebookId, source.name, source.content);
      } else {
        await uploadBinarySource(accessToken, notebookId, {
          name: source.name,
          mimeType: source.mimeType,
          content: source.content,
        });
      }
      fileCount += 1;
    } catch {
      failedCount += 1;
    }
  }

  return {
    mode: "notebook",
    notebookId,
    notebookName,
    notebookUrl: buildNotebookUrl(notebookId),
    fileCount,
    failedCount,
  };
}

export const notebookRepository: NotebookRepository = {
  maxExportFiles: MAX_NOTEBOOK_EXPORT_FILES,
  workspaceCreatingUrl: WORKSPACE_NOTEBOOK_CREATING_URL,
  isWorkspaceGoogleAccount,
  extractNotebookId,
  buildNotebookUrl,
  createNotebook,
  uploadBinarySource,
  createTextSource,
  exportCourseToGeminiNotebook,
};
