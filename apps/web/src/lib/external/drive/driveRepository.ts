import type { CanvasCourse, CanvasFile } from "@modulo7/shared";
import { createCanvasRepository } from "../../canvas/canvasRepository.ts";
import { googleSession } from "../../auth/googleSession.ts";
import {
  getNavigatorOnline,
  isCellularConnection,
} from "../../platform/connectivity.ts";
import { withHeaderActivity } from "../../ui/headerActivity/headerActivityStore.ts";
import {
  getStoredCourseFiles,
  getStoredFavoriteCourses,
  getStoredFileBlob,
  onDatabaseReset,
} from "../../sync/db.ts";
import { getStoredOfflineSyncOnCellular } from "../../ui/preferences/preferencesStore.ts";
import {
  getStoredGoogleDriveDuplicationEnabled,
  getStoredGoogleDriveLimitMb,
} from "./driveService.ts";

const GOOGLE_DRIVE_ROOT_FOLDER_NAME = "modulo 7.5";
const GOOGLE_DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";
const BYTES_PER_MEGABYTE = 1024 * 1024;
const DRIVE_SYNCED_FILES_KEY = "modulo7:google-drive-synced-files";

export interface DriveFileEntry {
  id: string;
  name: string;
  mimeType?: string;
}

export interface NotebookExportSourceFile {
  id?: number;
  name: string;
  mimeType: string;
  content: Blob | string;
}

export interface ExportCourseToNotebookResult {
  mode: "reused" | "created";
  folderId: string;
  folderName: string;
  fileCount: number;
  uploadedCount?: number;
  reusedCount?: number;
  notebookUrl: string;
}

export interface DriveRepository {
  readonly rootFolderName: string;
  readonly scope: string;
  findOrCreateFolder: (
    name: string,
    parentId?: string,
  ) => Promise<{ id: string; created: boolean }>;
  listFilesInFolder: (folderId: string) => Promise<DriveFileEntry[]>;
  uploadFile: (
    folderId: string,
    file: { name: string; mimeType: string; content: Blob | string },
  ) => Promise<string>;
  canRunAutoSync: () => boolean;
  syncFileToCourseFolder: (options: {
    courseName: string;
    file: {
      name: string;
      mimeType: string;
      sizeBytes: number;
      content: Blob | string;
    };
  }) => Promise<boolean>;
  cancelInFlightSync: () => void;
  syncAllFavoriteCourses: (canvasToken: string) => Promise<number>;
  exportCourseToNotebook: (options: {
    courseId: number;
    courseName: string;
    notebookName?: string;
    notebookUrl?: string;
    files: readonly NotebookExportSourceFile[];
  }) => Promise<ExportCourseToNotebookResult>;
}

function getSyncedFilesCache(): Record<string, string> {
  const raw = localStorage.getItem(DRIVE_SYNCED_FILES_KEY);
  if (!raw) {
    return {};
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, string>)
      : {};
  } catch {
    return {};
  }
}

function markFileSyncedInCache(cacheKey: string, driveFileId: string): void {
  const current = getSyncedFilesCache();
  current[cacheKey] = driveFileId;
  localStorage.setItem(DRIVE_SYNCED_FILES_KEY, JSON.stringify(current));
}

async function findOrCreateFolder(
  name: string,
  parentId?: string,
): Promise<{ id: string; created: boolean }> {
  const accessToken = await googleSession.requireAccessToken();
  const escapedName = name.replaceAll("'", "\\'");
  const parentClause = parentId ? ` and '${parentId}' in parents` : "";
  const query = `name = '${escapedName}' and mimeType = 'application/vnd.google-apps.folder'${parentClause} and trashed = false`;

  const searchUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(query)}&fields=files(id,name)`;
  const searchRes = await fetch(searchUrl, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json",
    },
  });
  if (searchRes.ok) {
    const searchData = (await searchRes.json()) as { files?: DriveFileEntry[] };
    const existing = searchData.files?.[0];
    if (existing?.id) {
      return { id: existing.id, created: false };
    }
  }

  const createRes = await fetch("https://www.googleapis.com/drive/v3/files", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      name,
      mimeType: "application/vnd.google-apps.folder",
      ...(parentId ? { parents: [parentId] } : {}),
    }),
  });
  if (!createRes.ok) {
    throw Error(`Failed to create Google Drive folder '${name}' (${createRes.status})`);
  }
  const created = (await createRes.json()) as { id: string };
  return { id: created.id, created: true };
}

async function listFilesInFolder(folderId: string): Promise<DriveFileEntry[]> {
  const accessToken = await googleSession.requireAccessToken();
  const query = `'${folderId}' in parents and trashed = false`;
  const listUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(query)}&fields=files(id,name,mimeType)`;
  const res = await fetch(listUrl, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json",
    },
  });
  if (!res.ok) {
    throw Error(`Failed to list Google Drive files (${res.status})`);
  }
  const data = (await res.json()) as { files?: DriveFileEntry[] };
  return data.files ?? [];
}

async function uploadFile(
  folderId: string,
  file: { name: string; mimeType: string; content: Blob | string },
): Promise<string> {
  const accessToken = await googleSession.requireAccessToken();
  return withHeaderActivity(
    {
      title: "Subiendo a Drive",
      detail: file.name,
      percent: null,
      group: "drive-upload",
      priority: 25,
    },
    async () => {
      const boundary = "modulo7-drive-boundary";
      const metadata = JSON.stringify({
        name: file.name,
        parents: [folderId],
      });
      const preamble = [
        `--${boundary}`,
        "Content-Type: application/json; charset=UTF-8",
        "",
        metadata,
        `--${boundary}`,
        `Content-Type: ${file.mimeType || "application/octet-stream"}`,
        "",
        "",
      ].join("\r\n");
      const epilogue = `\r\n--${boundary}--`;
      const bodyPart: BlobPart =
        typeof file.content === "string"
          ? file.content
          : typeof file.content.arrayBuffer === "function"
            ? await file.content.arrayBuffer()
            : await (Reflect.construct(Response, [file.content]) as Response).arrayBuffer();
      const multipartBody = new Blob([preamble, bodyPart, epilogue], {
        type: `multipart/related; boundary=${boundary}`,
      });

      const res = await fetch(
        "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart",
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": `multipart/related; boundary=${boundary}`,
          },
          body: multipartBody,
        },
      );
      if (!res.ok) {
        throw Error(`Failed to upload file '${file.name}' to Google Drive (${res.status})`);
      }
      const data = (await res.json()) as { id: string };
      return data.id;
    },
  );
}

function canRunAutoSync(): boolean {
  if (!getNavigatorOnline() || !getStoredGoogleDriveDuplicationEnabled()) {
    return false;
  }
  if (isCellularConnection() && !getStoredOfflineSyncOnCellular()) {
    return false;
  }
  return true;
}

async function syncFileToCourseFolder(options: {
  courseName: string;
  file: {
    name: string;
    mimeType: string;
    sizeBytes: number;
    content: Blob | string;
  };
}): Promise<boolean> {
  if (!canRunAutoSync()) {
    return false;
  }
  const limitBytes = getStoredGoogleDriveLimitMb() * BYTES_PER_MEGABYTE;
  if (options.file.sizeBytes > limitBytes) {
    return false;
  }
  const session = await googleSession.ensureValid();
  if (!session) {
    return false;
  }
  const { id: rootFolderId } = await findOrCreateFolder(GOOGLE_DRIVE_ROOT_FOLDER_NAME);
  const { id: courseFolderId, created } = await findOrCreateFolder(
    options.courseName,
    rootFolderId,
  );
  const cacheKey = `${courseFolderId}:${options.file.name}`;
  if (getSyncedFilesCache()[cacheKey]) {
    return false;
  }
  const existingFiles = created ? [] : await listFilesInFolder(courseFolderId);
  const existing = existingFiles.find((entry) => entry.name === options.file.name);
  if (existing?.id) {
    markFileSyncedInCache(cacheKey, existing.id);
    return false;
  }
  const uploadedId = await uploadFile(courseFolderId, options.file);
  markFileSyncedInCache(cacheKey, uploadedId);
  return true;
}

let inFlightDriveSync: Promise<number> | null = null;
let driveSyncEpoch = 0;

function cancelInFlightSync(): void {
  inFlightDriveSync = null;
  driveSyncEpoch += 1;
}

onDatabaseReset(() => {
  cancelInFlightSync();
});

function syncAllFavoriteCourses(canvasToken: string): Promise<number> {
  if (!canvasToken || !canRunAutoSync()) {
    return Promise.resolve(0);
  }
  if (inFlightDriveSync) {
    return inFlightDriveSync;
  }

  const expectedEpoch = driveSyncEpoch;
  const promise = (async (): Promise<number> => {
    const initialSession = await googleSession.ensureValid();
    if (!initialSession || !canRunAutoSync() || expectedEpoch !== driveSyncEpoch) {
      return 0;
    }

    const repository = createCanvasRepository(canvasToken);
    let favoriteCourses: CanvasCourse[] = await getStoredFavoriteCourses();
    if (favoriteCourses.length === 0) {
      favoriteCourses = await repository.getFavoriteCourses();
    }
    if (favoriteCourses.length === 0 || !canRunAutoSync() || expectedEpoch !== driveSyncEpoch) {
      return 0;
    }

    const { id: rootFolderId } = await findOrCreateFolder(GOOGLE_DRIVE_ROOT_FOLDER_NAME);

    let uploadedCount = 0;

    for (const course of favoriteCourses) {
      if (!canRunAutoSync() || expectedEpoch !== driveSyncEpoch) {
        break;
      }
      const limitBytes = getStoredGoogleDriveLimitMb() * BYTES_PER_MEGABYTE;
      let courseFiles: CanvasFile[] = await getStoredCourseFiles(course.id);
      if (courseFiles.length === 0) {
        try {
          courseFiles = await repository.getCourseFiles(course.id);
        } catch {
          continue;
        }
      }

      const candidates = courseFiles.filter((file) => Boolean(file.url) && file.size <= limitBytes);
      if (candidates.length === 0) {
        continue;
      }

      const courseSession = await googleSession.ensureValid();
      if (!courseSession || !canRunAutoSync() || expectedEpoch !== driveSyncEpoch) {
        break;
      }

      const { id: courseFolderId, created } = await findOrCreateFolder(course.name, rootFolderId);
      const existingFiles = created ? [] : await listFilesInFolder(courseFolderId);
      const existingNames = new Set(existingFiles.map((entry) => entry.name));
      const syncedCache = getSyncedFilesCache();

      for (const file of candidates) {
        if (!canRunAutoSync() || expectedEpoch !== driveSyncEpoch) {
          break;
        }
        const fileName = file.display_name || file.filename;
        const cacheKey = `${courseFolderId}:${fileName}`;
        if (existingNames.has(fileName) || syncedCache[cacheKey]) {
          continue;
        }

        const uploadSession = await googleSession.ensureValid();
        if (!uploadSession || !canRunAutoSync() || expectedEpoch !== driveSyncEpoch) {
          break;
        }

        let content: Blob | null = null;
        let mimeType = file["content-type"] || "application/octet-stream";

        const cachedBlob = await getStoredFileBlob(file.id);
        if (cachedBlob) {
          content = cachedBlob.blob;
          mimeType = cachedBlob.mimeType || mimeType;
        } else {
          try {
            const downloaded = await repository.downloadFile(file.url, {
              expectedSizeBytes: file.size > 0 ? file.size : undefined,
            });
            content = downloaded.blob;
            mimeType = file["content-type"] || downloaded.contentType || mimeType;
          } catch {
            continue;
          }
        }

        try {
          const uploadedId = await uploadFile(courseFolderId, {
            name: fileName,
            mimeType,
            content,
          });
          markFileSyncedInCache(cacheKey, uploadedId);
          existingNames.add(fileName);
          uploadedCount += 1;
        } catch {
          // Continue with remaining files on transient upload failure
        }
      }
    }

    return uploadedCount;
  })().finally(() => {
    if (inFlightDriveSync === promise) {
      inFlightDriveSync = null;
    }
  });

  inFlightDriveSync = promise;
  return promise;
}

async function exportCourseToNotebook(options: {
  courseId: number;
  courseName: string;
  notebookName?: string;
  notebookUrl?: string;
  files: readonly NotebookExportSourceFile[];
}): Promise<ExportCourseToNotebookResult> {
  await googleSession.requireAccessToken();

  const targetNotebookUrl = options.notebookUrl?.trim() || "https://notebooklm.google.com/";
  const { id: rootFolderId } = await findOrCreateFolder(GOOGLE_DRIVE_ROOT_FOLDER_NAME);
  const { id: courseFolderId, created } = await findOrCreateFolder(
    options.courseName,
    rootFolderId,
  );
  const existingFiles = created ? [] : await listFilesInFolder(courseFolderId);
  const existingByName = new Map(existingFiles.map((file) => [file.name, file.id]));
  const syncedCache = getSyncedFilesCache();

  const sourcesToUpload: NotebookExportSourceFile[] =
    options.files.length > 0
      ? [...options.files]
      : [
          {
            name: `${options.courseName} - Resumen.txt`,
            mimeType: "text/plain",
            content: `Fuentes del curso ${options.courseName} (ID ${options.courseId}) exportadas desde Módulo 7.5.`,
          },
        ];

  let uploadedCount = 0;
  let reusedCount = 0;

  for (const source of sourcesToUpload) {
    const cacheKey = `${courseFolderId}:${source.name}`;
    const existingId = existingByName.get(source.name);
    if (existingId) {
      if (!syncedCache[cacheKey]) {
        markFileSyncedInCache(cacheKey, existingId);
      }
      reusedCount += 1;
      continue;
    }
    if (syncedCache[cacheKey]) {
      reusedCount += 1;
      continue;
    }

    const uploadedId = await uploadFile(courseFolderId, source);
    markFileSyncedInCache(cacheKey, uploadedId);
    existingByName.set(source.name, uploadedId);
    uploadedCount += 1;
  }

  return {
    mode: uploadedCount === 0 ? "reused" : "created",
    folderId: courseFolderId,
    folderName: options.courseName,
    fileCount: reusedCount + uploadedCount,
    uploadedCount,
    reusedCount,
    notebookUrl: targetNotebookUrl,
  };
}

export const driveRepository: DriveRepository = {
  rootFolderName: GOOGLE_DRIVE_ROOT_FOLDER_NAME,
  scope: GOOGLE_DRIVE_SCOPE,
  findOrCreateFolder,
  listFilesInFolder,
  uploadFile,
  canRunAutoSync,
  syncFileToCourseFolder,
  cancelInFlightSync,
  syncAllFavoriteCourses,
  exportCourseToNotebook,
};
