import {
  detectAssignmentDiffs,
  type CanvasCourse,
  type CanvasFile,
  type CanvasModule,
} from "@modulo7/shared";
import { createCanvasClient } from "../canvas/client.ts";
import { isCanvasApiError } from "../canvas/errors.ts";
import {
  clearDownloadProgress,
  finishDownloadProgress,
  getNavigatorOnline,
  setLastSyncedAt,
  setSyncInProgress,
  startDownloadProgress,
  updateDownloadProgress,
} from "../pwa/connectivity.ts";
import {
  getStoredCourseAssignments,
  getStoredFileBlob,
  getStoredImageBlob,
  onDatabaseReset,
  saveAssignmentDiffs,
  saveCourseAnnouncements,
  saveCourseAssignments,
  saveCourseConferences,
  saveCourseDetail,
  saveCourseFiles,
  saveCourseFrontPage,
  saveCourseModules,
  saveCoursePage,
  saveCoursePeople,
  saveCourseTabs,
  saveFavoriteCourses,
  saveFileBlob,
  saveImageBlob,
  saveMetaValue,
  setCourseFilesForbidden,
} from "../storage/db.ts";
import {
  getStoredAutoDownloadLimitMb,
  getStoredOfflineSyncEnabled,
} from "../storage/preferences.ts";
import {
  extractImageUrlsFromHtml,
  isAutoDownloadableImageUrl,
  notifyImageBlobCached,
} from "./imageCache.ts";

const BYTES_PER_MEGABYTE = 1024 * 1024;

let inFlightSync: { token: string; promise: Promise<CanvasCourse[]> } | null = null;
let syncEpoch = 0;

export function cancelInFlightOfflineSync(): void {
  inFlightSync = null;
  syncEpoch += 1;
  clearDownloadProgress();
  setSyncInProgress(false);
}

onDatabaseReset(() => {
  cancelInFlightOfflineSync();
});

export function collectLinkedFileIds(modules: readonly CanvasModule[]): Record<number, true> {
  const linked: Record<number, true> = {};
  for (const courseModule of modules) {
    for (const item of courseModule.items ?? []) {
      if (item.type === "File" && typeof item.content_id === "number") {
        linked[item.content_id] = true;
      }
    }
  }
  return linked;
}

export type DownloadFileResult =
  | { ok: true; blob: Blob; contentType: string }
  | { ok: false; error: "quota_exceeded" | "network_error"; status?: number; message?: string };

async function resolveFreshFileMetadata(
  token: string,
  courseId: number,
  fileId: number,
): Promise<CanvasFile | null> {
  const client = createCanvasClient(token);
  try {
    return await client.getCourseFile(courseId, fileId);
  } catch {
    try {
      return await client.getFile(fileId);
    } catch {
      return null;
    }
  }
}

export async function downloadAndCacheFile(
  token: string,
  courseId: number,
  file: CanvasFile,
): Promise<DownloadFileResult> {
  const client = createCanvasClient(token);
  const downloadLabel = file.display_name || file.filename || "Archivo";
  const downloadId = startDownloadProgress(downloadLabel, file.size > 0 ? file.size : null);

  async function attemptDownload(targetFile: CanvasFile) {
    const { blob, contentType } = await client.downloadFile(targetFile.url, {
      expectedSizeBytes: targetFile.size > 0 ? targetFile.size : undefined,
      onProgress: (progress) => {
        updateDownloadProgress(downloadId, progress);
      },
    });
    const mimeType = targetFile["content-type"] || contentType || "application/octet-stream";
    const sizeBytes = targetFile.size > 0 ? targetFile.size : blob.size;
    const saveResult = await saveFileBlob({
      fileId: targetFile.id,
      courseId,
      blob,
      sizeBytes,
      mimeType,
      displayName: targetFile.display_name,
      filename: targetFile.filename,
      updatedAt: targetFile.updated_at ?? (Reflect.construct(Date, []) as Date).toISOString(),
    });
    if (!saveResult.ok) {
      return {
        ok: false as const,
        error:
          saveResult.error === "quota_exceeded"
            ? ("quota_exceeded" as const)
            : ("network_error" as const),
      };
    }
    return { ok: true as const, blob, contentType: mimeType };
  }

  try {
    return await attemptDownload(file);
  } catch (error) {
    const status = isCanvasApiError(error) ? error.status : undefined;
    if (status === 401 || status === 403 || status === 404) {
      const refreshed = await resolveFreshFileMetadata(token, courseId, file.id);
      if (refreshed?.url && refreshed.url !== file.url) {
        try {
          return await attemptDownload(refreshed);
        } catch (retryError) {
          return {
            ok: false,
            error: "network_error",
            status: isCanvasApiError(retryError) ? retryError.status : undefined,
            message: isCanvasApiError(retryError) ? retryError.message : undefined,
          };
        }
      }
    }
    return {
      ok: false,
      error: "network_error",
      status,
      message: isCanvasApiError(error) ? error.message : undefined,
    };
  } finally {
    finishDownloadProgress(downloadId);
  }
}

async function readBlobBytes(blob: Blob): Promise<ArrayBuffer | undefined> {
  if (typeof blob.arrayBuffer === "function") {
    return blob.arrayBuffer();
  }
  try {
    const response = Reflect.construct(Response, [blob]) as Response;
    return await response.arrayBuffer();
  } catch {
    return undefined;
  }
}

async function downloadAndCacheImage(
  token: string,
  courseId: number,
  imageUrl: string,
  expectedEpoch: number,
): Promise<void> {
  if (expectedEpoch !== syncEpoch || !getNavigatorOnline() || !getStoredOfflineSyncEnabled()) {
    return;
  }

  const existing = await getStoredImageBlob(imageUrl);
  if (existing) {
    return;
  }

  const client = createCanvasClient(token);
  const { blob, contentType } = await client.downloadFile(imageUrl);
  if (expectedEpoch !== syncEpoch) {
    return;
  }

  const currentLimitBytes = getStoredAutoDownloadLimitMb() * BYTES_PER_MEGABYTE;
  if (blob.size > currentLimitBytes) {
    return;
  }

  const bytes = await readBlobBytes(blob);
  if (expectedEpoch !== syncEpoch) {
    return;
  }

  const saveResult = await saveImageBlob({
    url: imageUrl,
    courseId,
    blob,
    bytes,
    sizeBytes: blob.size,
    mimeType: contentType || blob.type || "image/png",
    updatedAt: (Reflect.construct(Date, []) as Date).toISOString(),
  });
  if (saveResult.ok) {
    notifyImageBlobCached(imageUrl);
  }
}

async function syncSingleFavoriteCourse(
  token: string,
  courseId: number,
  expectedEpoch: number,
  fallbackCourse?: CanvasCourse,
): Promise<void> {
  if (expectedEpoch !== syncEpoch || !getNavigatorOnline() || !getStoredOfflineSyncEnabled()) {
    return;
  }
  const client = createCanvasClient(token);

  const [
    courseResult,
    tabsResult,
    frontPageResult,
    modulesResult,
    assignmentsResult,
    announcementsResult,
    filesResult,
    peopleResult,
    conferencesResult,
  ] = await Promise.allSettled([
    client.getCourse(courseId),
    client.getCourseTabs(courseId),
    client.getCourseFrontPage(courseId),
    client.getCourseModules(courseId),
    client.getCourseAssignments(courseId),
    client.getCourseAnnouncements(courseId),
    client.getCourseFiles(courseId),
    client.getCoursePeople(courseId),
    client.getCourseConferences(courseId),
  ]);

  if (courseResult.status === "fulfilled") {
    await saveCourseDetail(courseResult.value);
  }

  if (tabsResult.status === "fulfilled") {
    await saveCourseTabs(courseId, tabsResult.value);
  }

  if (frontPageResult.status === "fulfilled") {
    await saveCourseFrontPage(courseId, frontPageResult.value);
  }

  const modules = modulesResult.status === "fulfilled" ? modulesResult.value : [];
  if (modulesResult.status === "fulfilled") {
    await saveCourseModules(courseId, modules);
  }

  if (assignmentsResult.status === "fulfilled") {
    const previousAssignments = await getStoredCourseAssignments(courseId);
    const currentAssignments = assignmentsResult.value;
    if (previousAssignments.length > 0) {
      const diffs = detectAssignmentDiffs(previousAssignments, currentAssignments);
      if (diffs.length > 0) {
        await saveAssignmentDiffs(diffs);
      }
    }
    await saveCourseAssignments(courseId, currentAssignments);
  }

  if (announcementsResult.status === "fulfilled") {
    await saveCourseAnnouncements(courseId, announcementsResult.value);
  }

  if (peopleResult.status === "fulfilled") {
    await saveCoursePeople(courseId, peopleResult.value);
  }

  if (conferencesResult.status === "fulfilled") {
    await saveCourseConferences(courseId, conferencesResult.value);
  }

  // Fetch pages referenced in modules so they are available offline and searchable.
  const pageUrls: string[] = [];
  for (const courseModule of modules) {
    for (const item of courseModule.items ?? []) {
      if (item.type === "Page" && item.page_url && !pageUrls.includes(item.page_url)) {
        pageUrls.push(item.page_url);
      }
    }
  }
  await Promise.allSettled(
    pageUrls.map(async (pageUrl) => {
      const page = await client.getCoursePage(courseId, pageUrl);
      await saveCoursePage(courseId, page);
    }),
  );

  // Persist files and auto-download those within the configured size limit.
  const linkedIds = collectLinkedFileIds(modules);
  let filesToAutoDownload: CanvasFile[] = [];

  if (filesResult.status === "fulfilled") {
    if (expectedEpoch !== syncEpoch) {
      return;
    }
    await setCourseFilesForbidden(courseId, false);
    await saveCourseFiles(courseId, filesResult.value, linkedIds);
    filesToAutoDownload = filesResult.value;
  } else if (isCanvasApiError(filesResult.reason) && filesResult.reason.status === 403) {
    await setCourseFilesForbidden(courseId, true);
    const linkedFileIdList = Object.keys(linkedIds).map(Number);
    if (linkedFileIdList.length > 0 && expectedEpoch === syncEpoch) {
      const resolvedLinked = await Promise.all(
        linkedFileIdList.map((fileId) => resolveFreshFileMetadata(token, courseId, fileId)),
      );
      const validLinkedFiles = resolvedLinked.filter(
        (file): file is CanvasFile => file !== null && Boolean(file.url),
      );
      if (validLinkedFiles.length > 0) {
        await saveCourseFiles(courseId, validLinkedFiles, linkedIds);
        filesToAutoDownload = validLinkedFiles;
      }
    }
  }

  if (filesToAutoDownload.length > 0 && expectedEpoch === syncEpoch) {
    const autoDownloadLimitBytes = getStoredAutoDownloadLimitMb() * BYTES_PER_MEGABYTE;
    const autoDownloadCandidates = filesToAutoDownload.filter(
      (file) => file.size <= autoDownloadLimitBytes,
    );
    await Promise.allSettled(
      autoDownloadCandidates.map(async (file) => {
        if (expectedEpoch !== syncEpoch || !getNavigatorOnline()) {
          return;
        }
        const currentLimitBytes = getStoredAutoDownloadLimitMb() * BYTES_PER_MEGABYTE;
        if (file.size > currentLimitBytes) {
          return;
        }
        const existingBlob = await getStoredFileBlob(file.id);
        if (existingBlob) {
          return;
        }
        await downloadAndCacheFile(token, courseId, file);
      }),
    );
  }

  // Auto-download course cover image, front page images, and people avatars.
  if (expectedEpoch === syncEpoch && getNavigatorOnline()) {
    const rawImageUrls: Array<string | null | undefined> = [
      courseResult.status === "fulfilled" ? courseResult.value.image_download_url : null,
      fallbackCourse?.image_download_url,
      ...(frontPageResult.status === "fulfilled"
        ? extractImageUrlsFromHtml(frontPageResult.value?.body)
        : []),
      ...(peopleResult.status === "fulfilled"
        ? peopleResult.value.map((person) => person.avatar_url)
        : []),
    ];

    const uniqueImageUrls: string[] = [];
    const seenImageUrls: Record<string, true> = {};
    for (const rawUrl of rawImageUrls) {
      const normalized = isAutoDownloadableImageUrl(rawUrl);
      if (normalized && !seenImageUrls[normalized]) {
        seenImageUrls[normalized] = true;
        uniqueImageUrls.push(normalized);
      }
    }

    if (uniqueImageUrls.length > 0) {
      await Promise.allSettled(
        uniqueImageUrls.map((imageUrl) =>
          downloadAndCacheImage(token, courseId, imageUrl, expectedEpoch),
        ),
      );
    }
  }
}

export function syncFavoriteCourseDetailsInBackground(
  token: string,
  favoriteCourses: readonly CanvasCourse[],
): Promise<void> {
  if (
    !token ||
    !getNavigatorOnline() ||
    !getStoredOfflineSyncEnabled() ||
    favoriteCourses.length === 0
  ) {
    return Promise.resolve();
  }
  if (inFlightSync && inFlightSync.token === token) {
    return inFlightSync.promise.then(() => undefined);
  }

  const currentEpoch = syncEpoch;
  setSyncInProgress(true);

  const promise = (async (): Promise<CanvasCourse[]> => {
    const client = createCanvasClient(token);
    const [profileResult, colorsResult] = await Promise.allSettled([
      client.getProfile(),
      client.getUserColors(),
    ]);

    if (currentEpoch !== syncEpoch) {
      return [...favoriteCourses];
    }

    if (profileResult.status === "fulfilled") {
      await saveMetaValue("profile", profileResult.value);
    }
    if (colorsResult.status === "fulfilled") {
      await saveMetaValue("userColors", colorsResult.value);
    }

    await Promise.allSettled(
      favoriteCourses.map((course) =>
        syncSingleFavoriteCourse(token, course.id, currentEpoch, course),
      ),
    );

    if (currentEpoch === syncEpoch) {
      setLastSyncedAt();
    }

    return [...favoriteCourses];
  })().finally(() => {
    setSyncInProgress(false);
    if (inFlightSync && inFlightSync.promise === promise) {
      inFlightSync = null;
    }
  });

  inFlightSync = { token, promise };
  return promise.then(() => undefined);
}

export function syncFavoriteCoursesOffline(token: string): Promise<CanvasCourse[]> {
  if (!token || !getNavigatorOnline() || !getStoredOfflineSyncEnabled()) {
    return Promise.resolve([]);
  }
  if (inFlightSync && inFlightSync.token === token) {
    return inFlightSync.promise;
  }

  const currentEpoch = syncEpoch;
  setSyncInProgress(true);

  const promise = (async (): Promise<CanvasCourse[]> => {
    const client = createCanvasClient(token);

    const favoriteCourses = await client.getFavoriteCourses();
    if (currentEpoch !== syncEpoch) {
      return favoriteCourses;
    }

    const [profileResult, colorsResult] = await Promise.allSettled([
      client.getProfile(),
      client.getUserColors(),
    ]);

    if (currentEpoch !== syncEpoch) {
      return favoriteCourses;
    }

    if (profileResult.status === "fulfilled") {
      await saveMetaValue("profile", profileResult.value);
    }
    if (colorsResult.status === "fulfilled") {
      await saveMetaValue("userColors", colorsResult.value);
    }

    await saveFavoriteCourses(favoriteCourses);

    await Promise.allSettled(
      favoriteCourses.map((course) =>
        syncSingleFavoriteCourse(token, course.id, currentEpoch, course),
      ),
    );

    if (currentEpoch === syncEpoch) {
      setLastSyncedAt();
    }

    return favoriteCourses;
  })().finally(() => {
    setSyncInProgress(false);
    if (inFlightSync && inFlightSync.promise === promise) {
      inFlightSync = null;
    }
  });

  inFlightSync = { token, promise };
  return promise;
}
