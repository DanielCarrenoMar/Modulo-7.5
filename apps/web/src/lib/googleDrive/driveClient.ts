import type { CanvasCourse, CanvasFile } from "@modulo7/shared";
import { useSyncExternalStore } from "react";
import { createCanvasClient } from "../canvas/client.ts";
import {
  finishDownloadProgress,
  getNavigatorOnline,
  isCellularConnection,
  startDownloadProgress,
} from "../pwa/connectivity.ts";
import {
  getStoredCourseFiles,
  getStoredFavoriteCourses,
  getStoredFileBlob,
  onDatabaseReset,
} from "../storage/db.ts";
import { getStoredOfflineSyncOnCellular } from "../storage/preferences.ts";

export const GOOGLE_DRIVE_ROOT_FOLDER_NAME = "modulo 7.5";
export const GOOGLE_DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";

const BYTES_PER_MEGABYTE = 1024 * 1024;
const SESSION_REFRESH_BUFFER_MS = 60_000;
const DRIVE_SESSION_KEY = "modulo7:google-drive-session";
const DRIVE_DUPLICATION_KEY = "modulo7:google-drive-duplication-enabled";
const DRIVE_LIMIT_MB_KEY = "modulo7:google-drive-limit-mb";
const DRIVE_SYNCED_FILES_KEY = "modulo7:google-drive-synced-files";
const DEFAULT_DRIVE_LIMIT_MB = 25;

export interface GoogleDriveSession {
  accessToken: string;
  expiresAt: number;
  refreshToken?: string;
  email?: string;
}

export interface DriveFileEntry {
  id: string;
  name: string;
  mimeType?: string;
}

type DriveListener = () => void;
let driveListeners: DriveListener[] = [];

function notifyDriveListeners(): void {
  for (const listener of driveListeners) {
    listener();
  }
}

export function subscribeGoogleDrive(listener: DriveListener): () => void {
  driveListeners = [...driveListeners, listener];
  const onStorage = () => {
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    driveListeners = driveListeners.filter((item) => item !== listener);
    window.removeEventListener("storage", onStorage);
  };
}

let cachedSessionRaw: string | null | undefined;
let cachedSessionParsed: GoogleDriveSession | null = null;

export function getStoredGoogleDriveSession(): GoogleDriveSession | null {
  const raw = localStorage.getItem(DRIVE_SESSION_KEY);
  if (raw === cachedSessionRaw) {
    return cachedSessionParsed;
  }
  cachedSessionRaw = raw;
  if (!raw) {
    cachedSessionParsed = null;
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<GoogleDriveSession>;
    if (
      typeof parsed.accessToken === "string" &&
      parsed.accessToken.length > 0 &&
      typeof parsed.expiresAt === "number" &&
      (parsed.expiresAt > Date.now() ||
        (typeof parsed.refreshToken === "string" && parsed.refreshToken.length > 0))
    ) {
      cachedSessionParsed = {
        accessToken: parsed.accessToken,
        expiresAt: parsed.expiresAt,
        ...(typeof parsed.refreshToken === "string" && parsed.refreshToken.length > 0
          ? { refreshToken: parsed.refreshToken }
          : {}),
        ...(typeof parsed.email === "string" ? { email: parsed.email } : {}),
      };
      return cachedSessionParsed;
    }
  } catch {
    // Ignore malformed session payload
  }
  cachedSessionParsed = null;
  return null;
}

export function setStoredGoogleDriveSession(session: GoogleDriveSession | null): void {
  if (session) {
    localStorage.setItem(DRIVE_SESSION_KEY, JSON.stringify(session));
  } else {
    localStorage.removeItem(DRIVE_SESSION_KEY);
  }
  cachedSessionRaw = undefined;
  notifyDriveListeners();
}

export function useGoogleDriveSession(): GoogleDriveSession | null {
  return useSyncExternalStore(subscribeGoogleDrive, getStoredGoogleDriveSession, () => null);
}

export function getStoredGoogleDriveDuplicationEnabled(): boolean {
  return localStorage.getItem(DRIVE_DUPLICATION_KEY) === "true";
}

export function setStoredGoogleDriveDuplicationEnabled(enabled: boolean): void {
  localStorage.setItem(DRIVE_DUPLICATION_KEY, enabled ? "true" : "false");
  notifyDriveListeners();
}

export function useGoogleDriveDuplicationEnabled(): boolean {
  return useSyncExternalStore(
    subscribeGoogleDrive,
    getStoredGoogleDriveDuplicationEnabled,
    () => false,
  );
}

export function getStoredGoogleDriveLimitMb(): number {
  const raw = localStorage.getItem(DRIVE_LIMIT_MB_KEY);
  if (raw === null) {
    return DEFAULT_DRIVE_LIMIT_MB;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return DEFAULT_DRIVE_LIMIT_MB;
  }
  return parsed;
}

export function setStoredGoogleDriveLimitMb(limitMb: number): void {
  const normalized = Number.isFinite(limitMb) && limitMb >= 0 ? limitMb : DEFAULT_DRIVE_LIMIT_MB;
  localStorage.setItem(DRIVE_LIMIT_MB_KEY, String(normalized));
  notifyDriveListeners();
}

export function useGoogleDriveLimitMb(): number {
  return useSyncExternalStore(
    subscribeGoogleDrive,
    getStoredGoogleDriveLimitMb,
    () => DEFAULT_DRIVE_LIMIT_MB,
  );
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

export function getWorkerBaseUrl(): string {
  const configured = import.meta.env.VITE_WORKER_BASE_URL;
  if (typeof configured === "string" && configured.trim().length > 0) {
    return configured.trim().replace(/\/+$/, "");
  }
  return "";
}

const DRIVE_OAUTH_STATE_KEY = "modulo7:google-drive-oauth-state";

export function getGoogleDriveRedirectUri(): string {
  return `${window.location.origin}/settings/google-drive`;
}

export function getStoredGoogleDriveOAuthState(): string | null {
  try {
    return sessionStorage.getItem(DRIVE_OAUTH_STATE_KEY);
  } catch {
    return null;
  }
}

export function clearStoredGoogleDriveOAuthState(): void {
  try {
    sessionStorage.removeItem(DRIVE_OAUTH_STATE_KEY);
  } catch {
    // Ignore storage unavailability
  }
}

export async function fetchGoogleDriveAuthUrl(redirectUri?: string): Promise<string> {
  const endpoint = new URL(`${getWorkerBaseUrl()}/google-drive/auth/url`, window.location.origin);
  const resolvedRedirectUri = redirectUri ?? getGoogleDriveRedirectUri();
  endpoint.searchParams.set("redirect_uri", resolvedRedirectUri);

  const response = await fetch(endpoint.toString(), {
    method: "GET",
    headers: { Accept: "application/json" },
  });
  if (!response.ok) {
    throw Error(`Unable to start Google Drive OAuth (${response.status})`);
  }
  const data = (await response.json()) as { url?: string; state?: string };
  if (!data.url) {
    throw Error("Google Drive OAuth URL missing in response");
  }
  if (typeof data.state === "string" && data.state.length > 0) {
    try {
      sessionStorage.setItem(DRIVE_OAUTH_STATE_KEY, data.state);
    } catch {
      // Ignore storage unavailability
    }
  }
  return data.url;
}

export async function exchangeGoogleDriveAuthCode(
  code: string,
  redirectUri?: string,
): Promise<GoogleDriveSession> {
  const response = await fetch(`${getWorkerBaseUrl()}/google-drive/auth/exchange`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      code,
      redirectUri: redirectUri ?? getGoogleDriveRedirectUri(),
    }),
  });
  if (!response.ok) {
    throw Error(`Unable to complete Google Drive OAuth (${response.status})`);
  }
  const data = (await response.json()) as Partial<GoogleDriveSession>;
  if (typeof data.accessToken !== "string" || typeof data.expiresAt !== "number") {
    throw Error("Invalid Google Drive OAuth session response");
  }
  return {
    accessToken: data.accessToken,
    expiresAt: data.expiresAt,
    ...(typeof data.refreshToken === "string" && data.refreshToken.length > 0
      ? { refreshToken: data.refreshToken }
      : {}),
    ...(typeof data.email === "string" ? { email: data.email } : {}),
  };
}

export async function refreshGoogleDriveAuthToken(refreshToken: string): Promise<{
  accessToken: string;
  expiresAt: number;
  refreshToken?: string;
}> {
  const response = await fetch(`${getWorkerBaseUrl()}/google-drive/auth/refresh`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ refreshToken }),
  });
  if (!response.ok) {
    throw Error(`Unable to refresh Google Drive OAuth (${response.status})`);
  }
  const data = (await response.json()) as Partial<GoogleDriveSession>;
  if (typeof data.accessToken !== "string" || typeof data.expiresAt !== "number") {
    throw Error("Invalid Google Drive OAuth refresh response");
  }
  return {
    accessToken: data.accessToken,
    expiresAt: data.expiresAt,
    ...(typeof data.refreshToken === "string" && data.refreshToken.length > 0
      ? { refreshToken: data.refreshToken }
      : {}),
  };
}

let inFlightSessionRefresh: Promise<GoogleDriveSession | null> | null = null;

export async function ensureValidGoogleDriveSession(): Promise<GoogleDriveSession | null> {
  const current = getStoredGoogleDriveSession();
  if (!current) {
    return null;
  }
  if (current.expiresAt - SESSION_REFRESH_BUFFER_MS > Date.now()) {
    return current;
  }
  if (!current.refreshToken) {
    setStoredGoogleDriveSession(null);
    return null;
  }
  if (inFlightSessionRefresh) {
    return inFlightSessionRefresh;
  }
  const refreshToken = current.refreshToken;
  inFlightSessionRefresh = (async () => {
    try {
      const refreshed = await refreshGoogleDriveAuthToken(refreshToken);
      const updatedSession: GoogleDriveSession = {
        accessToken: refreshed.accessToken,
        expiresAt: refreshed.expiresAt,
        refreshToken: refreshed.refreshToken ?? refreshToken,
        ...(current.email ? { email: current.email } : {}),
      };
      setStoredGoogleDriveSession(updatedSession);
      return updatedSession;
    } catch {
      setStoredGoogleDriveSession(null);
      return null;
    } finally {
      inFlightSessionRefresh = null;
    }
  })();
  return inFlightSessionRefresh;
}

export async function findOrCreateDriveFolder(
  accessToken: string,
  name: string,
  parentId?: string,
): Promise<{ id: string; created: boolean }> {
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

export async function listDriveFilesInFolder(
  accessToken: string,
  folderId: string,
): Promise<DriveFileEntry[]> {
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

export async function uploadFileToDrive(
  accessToken: string,
  folderId: string,
  file: { name: string; mimeType: string; content: Blob | string },
): Promise<string> {
  const transferId = startDownloadProgress(file.name, null, "drive_upload");
  try {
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
  } finally {
    finishDownloadProgress(transferId);
  }
}

export function canRunDriveAutoSync(): boolean {
  if (!getNavigatorOnline() || !getStoredGoogleDriveDuplicationEnabled()) {
    return false;
  }
  if (isCellularConnection() && !getStoredOfflineSyncOnCellular()) {
    return false;
  }
  return true;
}

export async function syncFileToCourseDriveFolder(options: {
  courseName: string;
  file: {
    name: string;
    mimeType: string;
    sizeBytes: number;
    content: Blob | string;
  };
}): Promise<boolean> {
  if (!canRunDriveAutoSync()) {
    return false;
  }
  const limitBytes = getStoredGoogleDriveLimitMb() * BYTES_PER_MEGABYTE;
  if (options.file.sizeBytes > limitBytes) {
    return false;
  }
  const session = await ensureValidGoogleDriveSession();
  if (!session) {
    return false;
  }
  const { id: rootFolderId } = await findOrCreateDriveFolder(
    session.accessToken,
    GOOGLE_DRIVE_ROOT_FOLDER_NAME,
  );
  const { id: courseFolderId, created } = await findOrCreateDriveFolder(
    session.accessToken,
    options.courseName,
    rootFolderId,
  );
  const cacheKey = `${courseFolderId}:${options.file.name}`;
  if (getSyncedFilesCache()[cacheKey]) {
    return false;
  }
  const existingFiles = created
    ? []
    : await listDriveFilesInFolder(session.accessToken, courseFolderId);
  const existing = existingFiles.find((entry) => entry.name === options.file.name);
  if (existing?.id) {
    markFileSyncedInCache(cacheKey, existing.id);
    return false;
  }
  const uploadedId = await uploadFileToDrive(session.accessToken, courseFolderId, options.file);
  markFileSyncedInCache(cacheKey, uploadedId);
  return true;
}

let inFlightDriveSync: Promise<number> | null = null;
let driveSyncEpoch = 0;

export function cancelInFlightDriveSync(): void {
  inFlightDriveSync = null;
  driveSyncEpoch += 1;
}

onDatabaseReset(() => {
  cancelInFlightDriveSync();
});

export function syncAllFavoriteCoursesToDrive(canvasToken: string): Promise<number> {
  if (!canvasToken || !canRunDriveAutoSync()) {
    return Promise.resolve(0);
  }
  if (inFlightDriveSync) {
    return inFlightDriveSync;
  }

  const expectedEpoch = driveSyncEpoch;
  const promise = (async (): Promise<number> => {
    const initialSession = await ensureValidGoogleDriveSession();
    if (!initialSession || !canRunDriveAutoSync() || expectedEpoch !== driveSyncEpoch) {
      return 0;
    }

    const client = createCanvasClient(canvasToken);
    let favoriteCourses: CanvasCourse[] = await getStoredFavoriteCourses();
    if (favoriteCourses.length === 0) {
      favoriteCourses = await client.getFavoriteCourses();
    }
    if (
      favoriteCourses.length === 0 ||
      !canRunDriveAutoSync() ||
      expectedEpoch !== driveSyncEpoch
    ) {
      return 0;
    }

    const { id: rootFolderId } = await findOrCreateDriveFolder(
      initialSession.accessToken,
      GOOGLE_DRIVE_ROOT_FOLDER_NAME,
    );

    let uploadedCount = 0;

    for (const course of favoriteCourses) {
      if (!canRunDriveAutoSync() || expectedEpoch !== driveSyncEpoch) {
        break;
      }
      const limitBytes = getStoredGoogleDriveLimitMb() * BYTES_PER_MEGABYTE;
      let courseFiles: CanvasFile[] = await getStoredCourseFiles(course.id);
      if (courseFiles.length === 0) {
        try {
          courseFiles = await client.getCourseFiles(course.id);
        } catch {
          continue;
        }
      }

      const candidates = courseFiles.filter((file) => Boolean(file.url) && file.size <= limitBytes);
      if (candidates.length === 0) {
        continue;
      }

      const courseSession = await ensureValidGoogleDriveSession();
      if (!courseSession || !canRunDriveAutoSync() || expectedEpoch !== driveSyncEpoch) {
        break;
      }

      const { id: courseFolderId, created } = await findOrCreateDriveFolder(
        courseSession.accessToken,
        course.name,
        rootFolderId,
      );
      const existingFiles = created
        ? []
        : await listDriveFilesInFolder(courseSession.accessToken, courseFolderId);
      const existingNames = new Set(existingFiles.map((entry) => entry.name));
      const syncedCache = getSyncedFilesCache();

      for (const file of candidates) {
        if (!canRunDriveAutoSync() || expectedEpoch !== driveSyncEpoch) {
          break;
        }
        const fileName = file.display_name || file.filename;
        const cacheKey = `${courseFolderId}:${fileName}`;
        if (existingNames.has(fileName) || syncedCache[cacheKey]) {
          continue;
        }

        const uploadSession = await ensureValidGoogleDriveSession();
        if (!uploadSession || !canRunDriveAutoSync() || expectedEpoch !== driveSyncEpoch) {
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
            const downloaded = await client.downloadFile(file.url, {
              expectedSizeBytes: file.size > 0 ? file.size : undefined,
            });
            content = downloaded.blob;
            mimeType = file["content-type"] || downloaded.contentType || mimeType;
          } catch {
            continue;
          }
        }

        try {
          const uploadedId = await uploadFileToDrive(uploadSession.accessToken, courseFolderId, {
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
  notebookUrl: string;
}

export async function exportCourseToNotebook(options: {
  accessToken: string;
  courseId: number;
  courseName: string;
  notebookName?: string;
  notebookUrl?: string;
  files: readonly NotebookExportSourceFile[];
}): Promise<ExportCourseToNotebookResult> {
  const targetNotebookUrl = options.notebookUrl?.trim() || "https://notebooklm.google.com/";
  const { id: rootFolderId } = await findOrCreateDriveFolder(
    options.accessToken,
    GOOGLE_DRIVE_ROOT_FOLDER_NAME,
  );
  const duplicationEnabled = getStoredGoogleDriveDuplicationEnabled();

  if (duplicationEnabled) {
    const { id: courseFolderId } = await findOrCreateDriveFolder(
      options.accessToken,
      options.courseName,
      rootFolderId,
    );
    const existingFiles = await listDriveFilesInFolder(options.accessToken, courseFolderId);
    return {
      mode: "reused",
      folderId: courseFolderId,
      folderName: options.courseName,
      fileCount: existingFiles.length,
      notebookUrl: targetNotebookUrl,
    };
  }

  const notebookFolderName = options.notebookName?.trim() || `Cuaderno - ${options.courseName}`;
  const { id: notebookFolderId, created } = await findOrCreateDriveFolder(
    options.accessToken,
    notebookFolderName,
    rootFolderId,
  );
  const existingFiles = created
    ? []
    : await listDriveFilesInFolder(options.accessToken, notebookFolderId);
  const existingNames = new Set(existingFiles.map((f) => f.name));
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
  for (const source of sourcesToUpload) {
    const cacheKey = `${notebookFolderId}:${source.name}`;
    if (existingNames.has(source.name) || syncedCache[cacheKey]) {
      continue;
    }
    const uploadedId = await uploadFileToDrive(options.accessToken, notebookFolderId, source);
    markFileSyncedInCache(cacheKey, uploadedId);
    uploadedCount += 1;
  }

  return {
    mode: "created",
    folderId: notebookFolderId,
    folderName: notebookFolderName,
    fileCount: existingFiles.length + uploadedCount,
    notebookUrl: targetNotebookUrl,
  };
}
