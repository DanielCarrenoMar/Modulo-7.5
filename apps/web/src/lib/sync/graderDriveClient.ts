import { googleSession, GoogleSessionExpiredError } from "../auth/googleSession.ts";
import type { PickedDriveFile } from "./googlePicker.ts";
import {
  GRADER_FILE_KINDS,
  GRADER_FILE_SPECS,
  GRADER_TARGETS,
  isGraderVariantReady,
  type GraderFileKind,
  type GraderVariant,
  type LinkedGraderFilesMap,
  type LinkedGraderVariantFiles,
} from "./graderService.ts";

const DRIVE_FILES_API_BASE = "https://www.googleapis.com/drive/v3/files";
const DRIVE_UPLOAD_API_BASE = "https://www.googleapis.com/upload/drive/v3/files";

export interface GraderDriveError extends Error {
  readonly code:
    | "DRIVE_ACCESS_DENIED"
    | "DRIVE_NOT_FOUND"
    | "DRIVE_INVALID_JSON"
    | "DRIVE_HTTP_ERROR";
  readonly status?: number;
}

function createGraderDriveError(
  code: GraderDriveError["code"],
  message: string,
  status?: number,
): GraderDriveError {
  const error = new Error(message) as GraderDriveError;
  Object.assign(error, { code, status });
  return error;
}

function throwForDriveResponse(status: number, fileId: string, action: "leer" | "escribir"): never {
  if (status === 401) {
    throw new GoogleSessionExpiredError("Tu sesión de Google expiró. Vuelve a iniciar sesión.");
  }
  if (status === 403) {
    throw createGraderDriveError(
      "DRIVE_ACCESS_DENIED",
      `Sin permiso para ${action} el archivo de Grader en Google Drive. Verifica tu sesión de Google.`,
      status,
    );
  }
  if (status === 404) {
    throw createGraderDriveError(
      "DRIVE_NOT_FOUND",
      `No se encontró el archivo vinculado (${fileId}) en Google Drive. Pudo haber sido movido o eliminado.`,
      status,
    );
  }
  throw createGraderDriveError(
    "DRIVE_HTTP_ERROR",
    `Error al ${action} archivo de Grader en Google Drive (HTTP ${status}).`,
    status,
  );
}

interface DriveFileMetadata {
  id?: string;
  name?: string;
  mimeType?: string;
  parents?: string[];
}

interface DriveFilesListResponse {
  files?: DriveFileMetadata[];
}

function matchGraderFileKind(fileName: string): GraderFileKind | null {
  const normalized = fileName.trim();
  for (const kind of GRADER_FILE_KINDS) {
    if (GRADER_FILE_SPECS[kind].fileName === normalized) {
      return kind;
    }
  }
  return null;
}

async function queryDriveFiles(
  accessToken: string,
  query: string,
  fields: string,
): Promise<DriveFileMetadata[]> {
  const url = `${DRIVE_FILES_API_BASE}?q=${encodeURIComponent(query)}&fields=${encodeURIComponent(fields)}`;
  const response = await fetch(url, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json",
    },
  });
  if (!response.ok) {
    throwForDriveResponse(response.status, "query", "leer");
  }
  const data = (await response.json()) as DriveFilesListResponse;
  return data.files ?? [];
}

async function findDriveFolderId(
  accessToken: string,
  folderName: string,
  parentId?: string,
): Promise<string | null> {
  const escapedName = folderName.replaceAll("'", "\\'");
  const parentClause = parentId ? ` and '${parentId}' in parents` : "";
  const query = `name = '${escapedName}' and mimeType = 'application/vnd.google-apps.folder'${parentClause} and trashed = false`;
  const files = await queryDriveFiles(accessToken, query, "files(id,name)");
  return files[0]?.id ?? null;
}

async function fetchDriveFileMetadata(
  accessToken: string,
  fileId: string,
): Promise<DriveFileMetadata | null> {
  try {
    const response = await fetch(
      `${DRIVE_FILES_API_BASE}/${encodeURIComponent(fileId)}?fields=id,name,parents`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      },
    );
    if (!response.ok) {
      return null;
    }
    return (await response.json()) as DriveFileMetadata;
  } catch {
    return null;
  }
}

async function resolveVariantFromParentId(
  accessToken: string,
  parentId: string | undefined,
  cache: Map<string, GraderVariant | null>,
): Promise<GraderVariant | null> {
  if (!parentId) {
    return null;
  }
  if (cache.has(parentId)) {
    return cache.get(parentId) ?? null;
  }

  let detected: GraderVariant | null = null;
  const dataFolderMeta = await fetchDriveFileMetadata(accessToken, parentId);
  const grandParentId = dataFolderMeta?.parents?.[0];
  if (grandParentId) {
    const rootFolderMeta = await fetchDriveFileMetadata(accessToken, grandParentId);
    const rootName = rootFolderMeta?.name?.trim() ?? "";
    if (rootName === "Grader com.app.grader.debug" || rootName.includes(".debug")) {
      detected = "debug";
    } else if (rootName === "Grader com.app.grader") {
      detected = "prod";
    }
  }

  cache.set(parentId, detected);
  return detected;
}

export interface GraderPickedClassificationResult {
  linkedFiles: LinkedGraderFilesMap;
  readyVariants: GraderVariant[];
}

/**
 * Descubre automáticamente los archivos de Grader (`external_changes.json`,
 * `courses.json`, `grades.json`) en las carpetas de Google Drive de cada variante
 * usando únicamente la sesión activa de Google.
 */
export async function discoverGraderDriveFiles(): Promise<GraderPickedClassificationResult> {
  const accessToken = await googleSession.requireAccessToken();
  const linkedAt = new Date().toISOString();
  const linkedFiles: LinkedGraderFilesMap = {};
  const readyVariants: GraderVariant[] = [];

  for (const variant of ["prod", "debug"] as const) {
    const target = GRADER_TARGETS[variant];
    const [rootFolderName, subFolderName = "data"] = target.folderPath.split("/");
    if (!rootFolderName) {
      continue;
    }

    const rootFolderId = await findDriveFolderId(accessToken, rootFolderName);
    if (!rootFolderId) {
      continue;
    }

    const dataFolderId = await findDriveFolderId(accessToken, subFolderName, rootFolderId);
    if (!dataFolderId) {
      continue;
    }

    const files = await queryDriveFiles(
      accessToken,
      `'${dataFolderId}' in parents and trashed = false`,
      "files(id,name,mimeType)",
    );

    const variantFiles: LinkedGraderVariantFiles = {};
    for (const file of files) {
      if (!file.id || !file.name) {
        continue;
      }
      const kind = matchGraderFileKind(file.name);
      if (!kind) {
        continue;
      }
      variantFiles[kind] = {
        variant,
        fileKind: kind,
        fileId: file.id,
        name: file.name,
        mimeType: file.mimeType || "application/json",
        folderPath: target.folderPath,
        linkedAt,
      };
    }

    if (isGraderVariantReady(variantFiles)) {
      linkedFiles[variant] = variantFiles;
      readyVariants.push(variant);
    }
  }

  return { linkedFiles, readyVariants };
}

/**
 * Clasifica archivos seleccionados mediante Google Picker (scope `drive.file`)
 * por nombre (`external_changes.json`, `courses.json`, `grades.json`) y carpeta
 * padre para identificar automáticamente `prod` y/o `debug`.
 */
export async function classifyPickedGraderFiles(
  pickedFiles: readonly PickedDriveFile[],
): Promise<GraderPickedClassificationResult> {
  const accessToken = await googleSession.requireAccessToken();
  const linkedAt = new Date().toISOString();
  const parentVariantCache = new Map<string, GraderVariant | null>();

  const groupedByKey = new Map<
    string,
    { detectedVariant: GraderVariant | null; files: Partial<Record<GraderFileKind, PickedDriveFile>> }
  >();

  for (const file of pickedFiles) {
    const kind = matchGraderFileKind(file.name);
    if (!kind) {
      continue;
    }

    const meta = await fetchDriveFileMetadata(accessToken, file.id);
    const parentId = meta?.parents?.[0];
    const detectedVariant = await resolveVariantFromParentId(
      accessToken,
      parentId,
      parentVariantCache,
    );
    const groupKey = detectedVariant ? `variant:${detectedVariant}` : `parent:${parentId ?? "default"}`;
    const existing = groupedByKey.get(groupKey) ?? {
      detectedVariant,
      files: {},
    };
    existing.files[kind] = file;
    groupedByKey.set(groupKey, existing);
  }

  const linkedFiles: LinkedGraderFilesMap = {};
  const readyVariants: GraderVariant[] = [];
  const unassignedGroups: Array<Partial<Record<GraderFileKind, PickedDriveFile>>> = [];

  for (const group of groupedByKey.values()) {
    const variantFiles: LinkedGraderVariantFiles = {};
    const targetVariant = group.detectedVariant;

    if (targetVariant) {
      for (const kind of GRADER_FILE_KINDS) {
        const file = group.files[kind];
        if (!file) {
          continue;
        }
        variantFiles[kind] = {
          variant: targetVariant,
          fileKind: kind,
          fileId: file.id,
          name: file.name,
          mimeType: file.mimeType || "application/json",
          folderPath: GRADER_TARGETS[targetVariant].folderPath,
          linkedAt,
        };
      }
      if (isGraderVariantReady(variantFiles)) {
        linkedFiles[targetVariant] = variantFiles;
        if (!readyVariants.includes(targetVariant)) {
          readyVariants.push(targetVariant);
        }
      }
    } else {
      unassignedGroups.push(group.files);
    }
  }

  // Fallback compatible con drive.file cuando Google no permite leer la carpeta padre.
  const fallbackOrder: GraderVariant[] = (["prod", "debug"] as const).filter(
    (variant) => !linkedFiles[variant],
  );
  for (const groupFiles of unassignedGroups) {
    const candidateVariant = fallbackOrder.shift();
    if (!candidateVariant) {
      break;
    }
    const variantFiles: LinkedGraderVariantFiles = {};
    for (const kind of GRADER_FILE_KINDS) {
      const file = groupFiles[kind];
      if (!file) {
        continue;
      }
      variantFiles[kind] = {
        variant: candidateVariant,
        fileKind: kind,
        fileId: file.id,
        name: file.name,
        mimeType: file.mimeType || "application/json",
        folderPath: GRADER_TARGETS[candidateVariant].folderPath,
        linkedAt,
      };
    }
    if (isGraderVariantReady(variantFiles)) {
      linkedFiles[candidateVariant] = variantFiles;
      readyVariants.push(candidateVariant);
    }
  }

  return { linkedFiles, readyVariants };
}

export async function readGraderJsonFile<T>(fileId: string): Promise<T | null> {
  const accessToken = await googleSession.requireAccessToken();
  const url = `${DRIVE_FILES_API_BASE}/${encodeURIComponent(fileId)}?alt=media`;
  const response = await fetch(url, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (!response.ok) {
    throwForDriveResponse(response.status, fileId, "leer");
  }

  const rawText = await response.text();
  if (rawText.trim().length === 0) {
    return null;
  }

  try {
    return JSON.parse(rawText) as T;
  } catch {
    throw createGraderDriveError(
      "DRIVE_INVALID_JSON",
      "El archivo de Grader en Google Drive no contiene JSON válido.",
    );
  }
}

export async function writeGraderJsonFile(fileId: string, payload: unknown): Promise<void> {
  const accessToken = await googleSession.requireAccessToken();
  const url = `${DRIVE_UPLOAD_API_BASE}/${encodeURIComponent(fileId)}?uploadType=media`;
  const response = await fetch(url, {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json; charset=UTF-8",
    },
    body: JSON.stringify(payload, null, 2),
  });

  if (!response.ok) {
    throwForDriveResponse(response.status, fileId, "escribir");
  }
}
