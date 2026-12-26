import { googleSession, GoogleSessionExpiredError } from "../../auth/googleSession.ts";
import type { PickedDriveFile } from "../drive/googlePicker.ts";
import {
  GRADER_FILE_KINDS,
  GRADER_FILE_SPECS,
  GRADER_TARGETS,
  isGraderVariantReady,
  type GraderFileKind,
  type GraderVariant,
  type LinkedGraderFile,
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
      `Sin permiso para ${action} el archivo vinculado en Google Drive. Vuelve a seleccionarlo en Google Picker.`,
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
  parents?: string[];
}

export function matchGraderFileKind(fileName: string): GraderFileKind | null {
  const normalized = fileName.trim();
  for (const kind of GRADER_FILE_KINDS) {
    if (GRADER_FILE_SPECS[kind].fileName === normalized) {
      return kind;
    }
  }
  return null;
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

export interface GraderPickedGroup {
  detectedVariant: GraderVariant | null;
  files: LinkedGraderVariantFiles;
  isComplete: boolean;
}

export interface GraderPickedGroupingResult {
  groups: GraderPickedGroup[];
  ignoredFileNames: string[];
}

interface InternalGroupBuilder {
  key: string | null;
  detectedVariant: GraderVariant | null;
  files: LinkedGraderVariantFiles;
}

/**
 * Agrupa archivos seleccionados mediante Google Picker (scope `drive.file`)
 * en una o más integraciones de Grader por nombre (`external_changes.json`,
 * `courses.json`, `grades.json`) y carpeta padre cuando esté disponible.
 */
export async function groupPickedGraderFiles(
  pickedFiles: readonly PickedDriveFile[],
): Promise<GraderPickedGroupingResult> {
  const accessToken = await googleSession.requireAccessToken();
  const linkedAt = new Date().toISOString();
  const parentVariantCache = new Map<string, GraderVariant | null>();
  const builders: InternalGroupBuilder[] = [];
  const ignoredFileNames: string[] = [];

  for (const file of pickedFiles) {
    const kind = matchGraderFileKind(file.name);
    if (!kind) {
      ignoredFileNames.push(file.name);
      continue;
    }

    const meta = await fetchDriveFileMetadata(accessToken, file.id);
    const parentId = meta?.parents?.[0];
    const detectedVariant = await resolveVariantFromParentId(
      accessToken,
      parentId,
      parentVariantCache,
    );

    const groupKey = detectedVariant
      ? `variant:${detectedVariant}`
      : parentId
        ? `parent:${parentId}`
        : null;

    let targetGroup =
      (groupKey
        ? builders.find((group) => group.key === groupKey && !group.files[kind])
        : undefined) ??
      builders.find((group) => !group.key && !group.files[kind]);

    if (!targetGroup) {
      targetGroup = {
        key: groupKey,
        detectedVariant,
        files: {},
      };
      builders.push(targetGroup);
    } else if (!targetGroup.detectedVariant && detectedVariant) {
      targetGroup.detectedVariant = detectedVariant;
    }

    const linkedFile: LinkedGraderFile = {
      ...(detectedVariant ? { variant: detectedVariant } : {}),
      fileKind: kind,
      fileId: file.id,
      name: file.name,
      mimeType: file.mimeType || "application/json",
      ...(detectedVariant ? { folderPath: GRADER_TARGETS[detectedVariant].folderPath } : {}),
      linkedAt,
    };

    targetGroup.files[kind] = linkedFile;
  }

  const groups: GraderPickedGroup[] = builders.map((builder) => ({
    detectedVariant: builder.detectedVariant,
    files: builder.files,
    isComplete: isGraderVariantReady(builder.files),
  }));

  return { groups, ignoredFileNames };
}

export interface GraderPickedClassificationResult {
  linkedFiles: LinkedGraderFilesMap;
  readyVariants: GraderVariant[];
}

export async function classifyPickedGraderFiles(
  pickedFiles: readonly PickedDriveFile[],
): Promise<GraderPickedClassificationResult> {
  const { groups } = await groupPickedGraderFiles(pickedFiles);
  const linkedFiles: LinkedGraderFilesMap = {};
  const readyVariants: GraderVariant[] = [];
  const fallbackOrder: GraderVariant[] = ["prod", "debug"];

  for (const group of groups) {
    if (!group.isComplete) {
      continue;
    }
    const targetVariant =
      group.detectedVariant && !linkedFiles[group.detectedVariant]
        ? group.detectedVariant
        : fallbackOrder.find((variant) => !linkedFiles[variant]);
    if (!targetVariant) {
      continue;
    }
    linkedFiles[targetVariant] = group.files;
    readyVariants.push(targetVariant);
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
