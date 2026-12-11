import { getWorkerBaseUrl } from "../../repository/driveRepository.ts";

export const MAX_NOTEBOOK_EXPORT_FILES = 20;
export const WORKSPACE_NOTEBOOK_CREATING_URL = "https://notebook.google.com/notebook";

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

interface NotebookApiResponse {
  name?: string;
  displayName?: string;
}

interface WorkerErrorPayload {
  error?: string;
  code?: string;
}

export class NotebookApiError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = "NotebookApiError";
    this.status = status;
    this.code = code;
  }
}

export function isWorkspaceGoogleAccount(email?: string): boolean {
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

export function extractNotebookId(resourceName: string): string {
  return resourceName.replace(/^notebooks\//, "").trim();
}

export function buildNotebookUrl(notebookId: string): string {
  return `https://notebooklm.google.com/notebook/${encodeURIComponent(notebookId)}`;
}

/**
 * Crea un cuaderno en la API de Gemini Notebook a través del proxy del Worker.
 */
export async function createGeminiNotebook(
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

/**
 * Sube un archivo binario como fuente a un cuaderno de Gemini Notebook.
 */
export async function uploadNotebookBinarySource(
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

/**
 * Crea una fuente de texto plano en un cuaderno de Gemini Notebook.
 */
export async function createNotebookTextSource(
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

/**
 * Crea un cuaderno en Gemini Notebook para un curso y sube las fuentes seleccionadas.
 * Si la cuenta es de Google Workspace / empresarial, ejecuta el callback de respaldo
 * para subir los documentos a Google Drive y abrir NotebookLM web.
 */
export async function exportCourseToGeminiNotebook(options: {
  accessToken: string;
  email?: string;
  courseId: number;
  courseName: string;
  notebookName?: string;
  files: readonly NotebookSourceInput[];
  onWorkspaceFallback?: () => Promise<WorkspaceNotebookFallbackResult>;
}): Promise<CreateGeminiNotebookResult> {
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

  if (options.onWorkspaceFallback && isWorkspaceGoogleAccount(options.email)) {
    return runWorkspaceFallback();
  }

  const targetTitle =
    options.notebookName?.trim() || `M75-${options.courseId}-${options.courseName}`;

  let notebookId: string;
  let notebookName: string;
  try {
    const created = await createGeminiNotebook(options.accessToken, targetTitle);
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
        await createNotebookTextSource(
          options.accessToken,
          notebookId,
          source.name,
          source.content,
        );
      } else {
        await uploadNotebookBinarySource(options.accessToken, notebookId, {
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
