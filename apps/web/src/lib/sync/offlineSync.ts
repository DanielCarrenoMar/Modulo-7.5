import {
  detectAssignmentDiffs,
  formatCustomEventUid,
  isActiveCustomEvent,
  mergeCustomCalendarEvents,
  parseCustomEventIdFromUid,
  resolveNewerCustomEvent,
  type CanvasCourse,
  type CanvasCourseTab,
  type CanvasFile,
  type CanvasModule,
  type CustomCalendarEvent,
} from "@modulo7/shared";
import type { QueryClient } from "@tanstack/react-query";
import { createCanvasClient } from "../canvas/client.ts";
import { isCanvasApiError } from "../canvas/errors.ts";
import { runWithConcurrency, type CanvasRequestPriority } from "../canvas/requestScheduler.ts";
import {
  canRunDriveAutoSync,
  syncAllFavoriteCoursesToDrive,
  syncFileToCourseDriveFolder,
} from "../googleDrive/driveClient.ts";
import {
  clearDownloadProgress,
  finishDownloadProgress,
  getNavigatorOnline,
  isCellularConnection,
  setLastSyncedAt,
  setSyncInProgress,
  startDownloadProgress,
  updateDownloadProgress,
} from "../pwa/connectivity.ts";
import {
  deleteCalendarEventOnWorker,
  getCalendarEventsFromWorker,
  syncCalendarEventsOnWorker,
} from "../push/pushApi.ts";
import {
  addDeletedCalendarEventUid,
  addPendingDeletedCustomEventId,
  addPendingUpdatedCustomEventId,
  clearPendingDashboardPositions,
  deleteCustomEvent,
  getAllStoredCustomEvents,
  getDeletedCalendarEventUids,
  getPendingDashboardPositions,
  getPendingDeletedCustomEventIds,
  getPendingUpdatedCustomEventIds,
  getStoredCourse,
  getStoredCourseAssignments,
  getStoredFileBlob,
  getStoredImageBlob,
  mergeCustomEvents,
  mergeDeletedCalendarEventUids,
  onDatabaseReset,
  removePendingDeletedCustomEventId,
  removePendingUpdatedCustomEventId,
  saveAssignmentDiffs,
  saveCourseAnnouncements,
  saveCourseAssignments,
  saveCourseConferences,
  saveCourseDetail,
  saveCourseFiles,
  saveCourseFrontPage,
  saveCourseModules,
  saveCoursePage,
  updateCustomEvent,
  saveCoursePeople,
  saveCourseTabs,
  saveFavoriteCourses,
  saveFileBlob,
  saveImageBlob,
  saveMetaValue,
  setCourseFilesForbidden,
  sortCoursesByDashboardPositions,
} from "../storage/db.ts";
import {
  getStoredAutoDownloadLimitMb,
  getStoredOfflineSyncEnabled,
  getStoredOfflineSyncOnCellular,
  setStoredServerSyncEnabled,
} from "../storage/preferences.ts";
import {
  extractImageUrlsFromHtml,
  isAutoDownloadableImageUrl,
  notifyImageBlobCached,
} from "./imageCache.ts";

const BYTES_PER_MEGABYTE = 1024 * 1024;

export type OfflineSyncTrigger = "auto" | "manual";

export interface OfflineSyncOptions {
  trigger?: OfflineSyncTrigger;
}

let inFlightSync: {
  token: string;
  trigger: OfflineSyncTrigger;
  promise: Promise<CanvasCourse[]>;
} | null = null;
let inFlightImageDownloads: Record<string, Promise<void>> = {};
let inFlightFileDownloads: Record<number, Promise<DownloadFileResult>> = {};
let syncEpoch = 0;

export function canRunOfflineSync(trigger: OfflineSyncTrigger = "auto"): boolean {
  if (!getNavigatorOnline() || !getStoredOfflineSyncEnabled()) {
    return false;
  }
  if (trigger === "auto" && isCellularConnection() && !getStoredOfflineSyncOnCellular()) {
    return false;
  }
  return true;
}

export function cancelInFlightOfflineSync(): void {
  inFlightSync = null;
  inFlightImageDownloads = {};
  inFlightFileDownloads = {};
  syncEpoch += 1;
  clearDownloadProgress();
  setSyncInProgress(false);
}

export function cancelInFlightAutoOfflineSync(): void {
  if (inFlightSync?.trigger === "auto") {
    cancelInFlightOfflineSync();
  }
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

export async function resolveFreshFileMetadata(
  token: string,
  courseId: number,
  fileId: number,
  priority: CanvasRequestPriority = "background",
): Promise<CanvasFile | null> {
  const client = createCanvasClient(token, { priority });
  try {
    return await client.getCourseFile(courseId, fileId);
  } catch (error) {
    if (!isCanvasApiError(error) || (error.status !== 403 && error.status !== 404)) {
      return null;
    }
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
  const inFlight = inFlightFileDownloads[file.id];
  if (inFlight) {
    return inFlight;
  }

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
    if (canRunDriveAutoSync()) {
      void getStoredCourse(courseId)
        .then((course) =>
          syncFileToCourseDriveFolder({
            courseName: course?.name ?? `Curso ${courseId}`,
            file: {
              name: targetFile.display_name || targetFile.filename,
              mimeType,
              sizeBytes,
              content: blob,
            },
          }),
        )
        .catch(() => {});
    }
    return { ok: true as const, blob, contentType: mimeType };
  }

  let task: Promise<DownloadFileResult> | undefined;
  task = (async () => {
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
              ok: false as const,
              error: "network_error" as const,
              status: isCanvasApiError(retryError) ? retryError.status : undefined,
              message: isCanvasApiError(retryError) ? retryError.message : undefined,
            };
          }
        }
      }
      return {
        ok: false as const,
        error: "network_error" as const,
        status,
        message: isCanvasApiError(error) ? error.message : undefined,
      };
    } finally {
      finishDownloadProgress(downloadId);
      if (task && inFlightFileDownloads[file.id] === task) {
        delete inFlightFileDownloads[file.id];
      }
    }
  })();

  inFlightFileDownloads[file.id] = task;
  return task;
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
  options?: { isCourseCover?: boolean; trigger?: OfflineSyncTrigger },
): Promise<void> {
  const trigger = options?.trigger ?? "auto";
  if (expectedEpoch !== syncEpoch || !canRunOfflineSync(trigger)) {
    return;
  }

  const isCourseCover = Boolean(options?.isCourseCover);
  const inFlight = inFlightImageDownloads[imageUrl];
  if (inFlight) {
    await inFlight;
    if (isCourseCover && expectedEpoch === syncEpoch) {
      const existingAfterWait = await getStoredImageBlob(imageUrl);
      if (existingAfterWait && !existingAfterWait.isCourseCover) {
        await saveImageBlob({ ...existingAfterWait, isCourseCover: true });
        notifyImageBlobCached(imageUrl, { courseId, isCourseCover: true });
      }
    }
    return;
  }

  const task = (async () => {
    const existing = await getStoredImageBlob(imageUrl);
    if (existing) {
      if (isCourseCover && !existing.isCourseCover) {
        await saveImageBlob({ ...existing, isCourseCover: true });
        notifyImageBlobCached(imageUrl, { courseId, isCourseCover: true });
      }
      return;
    }

    const client = createCanvasClient(token, {
      priority: trigger === "manual" ? "high" : "background",
    });
    const { blob, contentType } = await client.downloadFile(imageUrl);
    if (expectedEpoch !== syncEpoch) {
      return;
    }

    const normalizedType = (contentType || blob.type || "").toLowerCase();
    if (blob.size <= 0 || normalizedType.startsWith("text/html")) {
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
      isCourseCover,
    });
    if (saveResult.ok) {
      notifyImageBlobCached(imageUrl, { courseId, isCourseCover });
    }
  })().finally(() => {
    if (inFlightImageDownloads[imageUrl] === task) {
      delete inFlightImageDownloads[imageUrl];
    }
  });

  inFlightImageDownloads[imageUrl] = task;
  await task;
}

async function cacheCourseCoverImages(
  token: string,
  courses: readonly CanvasCourse[],
  expectedEpoch: number,
  trigger: OfflineSyncTrigger = "auto",
): Promise<void> {
  if (expectedEpoch !== syncEpoch || !canRunOfflineSync(trigger)) {
    return;
  }
  await runWithConcurrency(courses, 3, async (course) => {
    const normalized = isAutoDownloadableImageUrl(course.image_download_url);
    if (!normalized) {
      return;
    }
    try {
      await downloadAndCacheImage(token, course.id, normalized, expectedEpoch, {
        isCourseCover: true,
        trigger,
      });
    } catch {
      // Keep syncing remaining course cover images if one fails.
    }
  });
}

function findCourseTab(
  tabs: readonly CanvasCourseTab[],
  tabId: string,
): CanvasCourseTab | undefined {
  return tabs.find((tab) => tab.id.toLowerCase() === tabId);
}

function isCourseTabHidden(tab: CanvasCourseTab | undefined): boolean {
  return Boolean(
    tab && (tab.hidden === true || tab.visibility === "admins" || tab.visibility === "none"),
  );
}

async function syncSingleFavoriteCourse(
  token: string,
  courseId: number,
  expectedEpoch: number,
  fallbackCourse?: CanvasCourse,
  trigger: OfflineSyncTrigger = "auto",
): Promise<void> {
  if (expectedEpoch !== syncEpoch || !canRunOfflineSync(trigger)) {
    return;
  }
  const client = createCanvasClient(token, { priority: "background" });
  const storedCourse = await getStoredCourse(courseId);

  const [
    courseResult,
    tabsResult,
    frontPageResult,
    modulesResult,
    assignmentsResult,
    announcementsResult,
    peopleResult,
  ] = await Promise.allSettled([
    client.getCourse(courseId),
    client.getCourseTabs(courseId),
    client.getCourseFrontPage(courseId),
    client.getCourseModules(courseId),
    client.getCourseAssignments(courseId),
    client.getCourseAnnouncements(courseId),
    client.getCoursePeople(courseId),
  ]);

  const tabs = tabsResult.status === "fulfilled" ? tabsResult.value : undefined;
  const conferencesTab = tabs ? findCourseTab(tabs, "conferences") : undefined;
  const shouldFetchConferences = Boolean(conferencesTab && !isCourseTabHidden(conferencesTab));
  const filesTab = tabs ? findCourseTab(tabs, "files") : undefined;
  const filesExplicitlyHidden = isCourseTabHidden(filesTab);
  const skipFilesBecauseForbidden =
    trigger !== "manual" && Boolean(storedCourse?.filesAccessForbidden);
  const shouldFetchFiles = !filesExplicitlyHidden && !skipFilesBecauseForbidden;

  const [filesResult, conferencesResult] = await Promise.allSettled([
    shouldFetchFiles ? client.getCourseFiles(courseId) : Promise.resolve(null),
    shouldFetchConferences ? client.getCourseConferences(courseId) : Promise.resolve(null),
  ]);

  const persistIfCurrent = async (task: () => Promise<void>): Promise<void> => {
    if (expectedEpoch === syncEpoch) {
      await task();
    }
  };

  const preferredCoverUrl =
    isAutoDownloadableImageUrl(
      courseResult.status === "fulfilled" ? courseResult.value.image_download_url : null,
    ) ?? isAutoDownloadableImageUrl(fallbackCourse?.image_download_url);

  await persistIfCurrent(async () => {
    if (courseResult.status === "fulfilled") {
      await saveCourseDetail(courseResult.value);
    }

    // Prioritize course cover image before heavy file downloads so course cards work offline quickly.
    if (canRunOfflineSync(trigger) && preferredCoverUrl) {
      try {
        await downloadAndCacheImage(token, courseId, preferredCoverUrl, expectedEpoch, {
          isCourseCover: true,
          trigger,
        });
      } catch {
        // Keep syncing course content even if the cover download fails.
      }
    }
  });

  const modules = modulesResult.status === "fulfilled" ? modulesResult.value : [];

  await persistIfCurrent(async () => {
    if (tabsResult.status === "fulfilled") {
      await saveCourseTabs(courseId, tabsResult.value);
    }
    if (frontPageResult.status === "fulfilled") {
      await saveCourseFrontPage(courseId, frontPageResult.value);
    }
    if (modulesResult.status === "fulfilled") {
      await saveCourseModules(courseId, modules);
    }
    if (assignmentsResult.status === "fulfilled") {
      const previousAssignments = await getStoredCourseAssignments(courseId);
      await persistIfCurrent(async () => {
        const currentAssignments = assignmentsResult.value;
        if (previousAssignments.length > 0) {
          const diffs = detectAssignmentDiffs(previousAssignments, currentAssignments);
          if (diffs.length > 0) {
            await saveAssignmentDiffs(diffs);
          }
        }
        await saveCourseAssignments(courseId, currentAssignments);
      });
    }
    if (announcementsResult.status === "fulfilled") {
      await saveCourseAnnouncements(courseId, announcementsResult.value);
    }
    if (peopleResult.status === "fulfilled") {
      await saveCoursePeople(courseId, peopleResult.value);
    }
    if (conferencesResult.status === "fulfilled" && conferencesResult.value !== null) {
      await saveCourseConferences(courseId, conferencesResult.value);
    }
  });

  // Fetch pages referenced in modules so they are available offline and searchable.
  const pageUrls: string[] = [];
  for (const courseModule of modules) {
    for (const item of courseModule.items ?? []) {
      if (item.type === "Page" && item.page_url && !pageUrls.includes(item.page_url)) {
        pageUrls.push(item.page_url);
      }
    }
  }
  await runWithConcurrency(pageUrls, 2, async (pageUrl) => {
    try {
      const page = await client.getCoursePage(courseId, pageUrl);
      await persistIfCurrent(() => saveCoursePage(courseId, page));
    } catch {
      // Keep syncing remaining module pages if one fails.
    }
  });

  // Persist files and auto-download those within the configured size limit.
  const linkedIds = collectLinkedFileIds(modules);
  let filesToAutoDownload: CanvasFile[] = [];

  if (filesResult.status === "fulfilled" && filesResult.value !== null) {
    if (expectedEpoch !== syncEpoch) {
      return;
    }
    await setCourseFilesForbidden(courseId, false);
    await saveCourseFiles(courseId, filesResult.value, linkedIds);
    filesToAutoDownload = filesResult.value;
  } else if (
    !shouldFetchFiles ||
    (filesResult.status === "rejected" &&
      isCanvasApiError(filesResult.reason) &&
      filesResult.reason.status === 403)
  ) {
    await setCourseFilesForbidden(courseId, true);
    const linkedFileIdList = Object.keys(linkedIds).map(Number);
    if (linkedFileIdList.length > 0 && expectedEpoch === syncEpoch) {
      const resolvedLinked = await runWithConcurrency(linkedFileIdList, 2, (fileId) =>
        resolveFreshFileMetadata(token, courseId, fileId, "background"),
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

  if (filesToAutoDownload.length > 0 && expectedEpoch === syncEpoch && canRunOfflineSync(trigger)) {
    const autoDownloadLimitBytes = getStoredAutoDownloadLimitMb() * BYTES_PER_MEGABYTE;
    const seenFileIds: Record<number, true> = {};
    const autoDownloadCandidates = filesToAutoDownload.filter((file) => {
      if (file.size > autoDownloadLimitBytes || seenFileIds[file.id]) {
        return false;
      }
      seenFileIds[file.id] = true;
      return true;
    });
    await runWithConcurrency(autoDownloadCandidates, 2, async (file) => {
      if (expectedEpoch !== syncEpoch || !canRunOfflineSync(trigger)) {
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
      try {
        await downloadAndCacheFile(token, courseId, file);
      } catch {
        // Keep syncing remaining files if one fails.
      }
    });
  }

  // Auto-download course cover image, front page images, and people avatars.
  if (expectedEpoch === syncEpoch && canRunOfflineSync(trigger)) {
    const rawImageUrls: Array<string | null | undefined> = [
      preferredCoverUrl,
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
      await runWithConcurrency(uniqueImageUrls, 3, async (imageUrl) => {
        try {
          await downloadAndCacheImage(token, courseId, imageUrl, expectedEpoch, { trigger });
        } catch {
          // Keep syncing remaining images if one fails.
        }
      });
    }
  }
}

export interface CalendarEventsSyncResult {
  deletedEventUids: string[];
  customEvents: CustomCalendarEvent[];
}

const inFlightCalendarSyncByToken = new Map<string, Promise<CalendarEventsSyncResult>>();

export interface SaveCustomEventsOptimisticallyOptions {
  events: readonly CustomCalendarEvent[];
  token: string;
  queryClient?: QueryClient;
  courseColors?: Readonly<Record<number, string>>;
  shouldSyncWithServer?: boolean;
}

/**
 * Persists custom events locally first, marks them pending for retry, updates React Query
 * immediately, and syncs to the worker in the background without blocking the caller.
 */
export async function saveCustomEventsOptimistically({
  events,
  token,
  queryClient,
  courseColors,
  shouldSyncWithServer = true,
}: SaveCustomEventsOptimisticallyOptions): Promise<CustomCalendarEvent[]> {
  if (events.length === 0) {
    return [];
  }

  const nowIso = Reflect.construct(Date, []).toISOString();
  const normalizedEvents: CustomCalendarEvent[] = events.map((event) => ({
    ...event,
    updatedAt: event.updatedAt ?? nowIso,
    deletedAt: event.deletedAt ?? null,
  }));

  const nextActiveEvents =
    normalizedEvents.length === 1 && normalizedEvents[0]
      ? await updateCustomEvent(normalizedEvents[0])
      : await mergeCustomEvents(normalizedEvents);

  for (const event of normalizedEvents) {
    await addPendingUpdatedCustomEventId(event.id);
  }

  queryClient?.setQueryData<CustomCalendarEvent[]>(["calendar", "custom-events"], nextActiveEvents);

  if (shouldSyncWithServer && token && getNavigatorOnline()) {
    void syncCalendarEventsOnWorker(token, {
      customEvents: normalizedEvents,
      ...(courseColors && Object.keys(courseColors).length > 0 ? { courseColors } : {}),
    })
      .then(async () => {
        for (const event of normalizedEvents) {
          await removePendingUpdatedCustomEventId(event.id);
        }
      })
      .catch(() => {
        // Keep pending IDs so the next sync retries.
      });
  }

  return nextActiveEvents;
}

export interface DeleteCalendarEventOptimisticallyOptions {
  uid: string;
  token: string;
  queryClient: QueryClient;
}

/**
 * Deletes a calendar event locally first, registers pending sync state, updates React Query
 * immediately, and deletes on the worker in the background without blocking the caller.
 */
export async function deleteCalendarEventOptimistically({
  uid,
  token,
  queryClient,
}: DeleteCalendarEventOptimisticallyOptions): Promise<void> {
  const customEventId = parseCustomEventIdFromUid(uid);
  if (customEventId !== null) {
    const remaining = await deleteCustomEvent(customEventId);
    await removePendingUpdatedCustomEventId(customEventId);
    await addPendingDeletedCustomEventId(customEventId);
    queryClient.setQueryData<CustomCalendarEvent[]>(["calendar", "custom-events"], remaining);

    if (token && getNavigatorOnline()) {
      void deleteCalendarEventOnWorker(token, uid)
        .then(() => removePendingDeletedCustomEventId(customEventId))
        .catch(() => {
          // Keep pending deletion ID so the next sync retries.
        });
    }
    return;
  }

  await addDeletedCalendarEventUid(uid);
  queryClient.setQueryData<string[]>(["calendar", "deleted-uids"], (previous = []) =>
    previous.includes(uid) ? previous : [...previous, uid],
  );
  if (token && getNavigatorOnline()) {
    void deleteCalendarEventOnWorker(token, uid).catch(() => {
      // Keep local deletion even if network sync fails; it reconciles on reconnect.
    });
  }
}

export async function syncCalendarEventsWithWorker(
  token: string,
): Promise<CalendarEventsSyncResult> {
  const existingInFlight = inFlightCalendarSyncByToken.get(token);
  if (existingInFlight) {
    return existingInFlight;
  }

  const syncPromise = runSyncCalendarEventsWithWorker(token).finally(() => {
    inFlightCalendarSyncByToken.delete(token);
  });
  inFlightCalendarSyncByToken.set(token, syncPromise);
  return syncPromise;
}

async function runSyncCalendarEventsWithWorker(
  token: string,
): Promise<CalendarEventsSyncResult> {
  const [localDeleted, localAllCustomEvents, pendingDeletedCustomIds, pendingUpdatedCustomIds] =
    await Promise.all([
      getDeletedCalendarEventUids(),
      getAllStoredCustomEvents(),
      getPendingDeletedCustomEventIds(),
      getPendingUpdatedCustomEventIds(),
    ]);
  const localActiveCustomEvents = localAllCustomEvents.filter(isActiveCustomEvent);
  if (!token || !getNavigatorOnline()) {
    return {
      deletedEventUids: localDeleted,
      customEvents: localActiveCustomEvents,
    };
  }

  try {
    const remainingPendingDeletedCustomIds = new Set(pendingDeletedCustomIds);
    for (const eventId of pendingDeletedCustomIds) {
      try {
        await deleteCalendarEventOnWorker(token, formatCustomEventUid(eventId));
        await removePendingDeletedCustomEventId(eventId);
        remainingPendingDeletedCustomIds.delete(eventId);
      } catch {
        // Keep pending so remote GET does not resurrect it before deletion succeeds.
      }
    }

    const remainingPendingUpdatedCustomIds = new Set(pendingUpdatedCustomIds);
    const pendingUpdatedToPush = localAllCustomEvents.filter(
      (event) =>
        remainingPendingUpdatedCustomIds.has(event.id) &&
        !remainingPendingDeletedCustomIds.has(event.id),
    );
    if (pendingUpdatedToPush.length > 0) {
      try {
        await syncCalendarEventsOnWorker(token, { customEvents: pendingUpdatedToPush });
        for (const event of pendingUpdatedToPush) {
          await removePendingUpdatedCustomEventId(event.id);
          remainingPendingUpdatedCustomIds.delete(event.id);
        }
      } catch {
        // Keep pending so remote GET does not overwrite local edits before sync succeeds.
      }
    }

    const remote = await getCalendarEventsFromWorker(token);
    if (!remote.synced) {
      return {
        deletedEventUids: localDeleted,
        customEvents: localActiveCustomEvents,
      };
    }

    // Re-read pending sets and local events in case an optimistic mutation happened while GET was in flight.
    const [latestPendingDeletedIds, latestPendingUpdatedIds, latestLocalAllCustomEvents] =
      await Promise.all([
        getPendingDeletedCustomEventIds(),
        getPendingUpdatedCustomEventIds(),
        getAllStoredCustomEvents(),
      ]);
    for (const id of latestPendingDeletedIds) {
      remainingPendingDeletedCustomIds.add(id);
    }
    for (const id of latestPendingUpdatedIds) {
      remainingPendingUpdatedCustomIds.add(id);
    }

    setStoredServerSyncEnabled(true);
    const remoteDeleted = Array.isArray(remote.deletedEventUids) ? remote.deletedEventUids : [];
    const remoteCustomEvents = Array.isArray(remote.customEvents)
      ? remote.customEvents.filter(
          (event) =>
            !remainingPendingDeletedCustomIds.has(event.id) &&
            !remainingPendingUpdatedCustomEventIds.has(event.id),
        )
      : [];

    const [mergedDeleted, mergedActiveCustomEvents] = await Promise.all([
      mergeDeletedCalendarEventUids(remoteDeleted),
      mergeCustomEvents(remoteCustomEvents),
    ]);

    const remoteDeletedSet = new Set(remoteDeleted);
    const hasPendingLocalDeletions = localDeleted.some((uid) => !remoteDeletedSet.has(uid));

    const remoteCustomById = new Map(remoteCustomEvents.map((event) => [event.id, event]));
    const customEventsToPush = latestLocalAllCustomEvents.filter((localEvent) => {
      if (remainingPendingDeletedCustomIds.has(localEvent.id)) {
        return false;
      }
      const remoteEvent = remoteCustomById.get(localEvent.id);
      if (!remoteEvent) {
        return isActiveCustomEvent(localEvent);
      }
      return (
        resolveNewerCustomEvent(remoteEvent, localEvent) === localEvent &&
        JSON.stringify(remoteEvent) !== JSON.stringify(localEvent)
      );
    });

    if (hasPendingLocalDeletions || customEventsToPush.length > 0) {
      const mergedAllForPush = mergeCustomCalendarEvents(
        latestLocalAllCustomEvents,
        remoteCustomEvents,
      ).filter(
        (event) =>
          !remainingPendingDeletedCustomIds.has(event.id) &&
          (isActiveCustomEvent(event) || remoteCustomById.has(event.id)),
      );
      const updated = await syncCalendarEventsOnWorker(token, {
        ...(hasPendingLocalDeletions ? { deletedEventUids: mergedDeleted } : {}),
        ...(customEventsToPush.length > 0 ? { customEvents: mergedAllForPush } : {}),
      });
      const finalDeleted =
        Array.isArray(updated.deletedEventUids) && updated.deletedEventUids.length > 0
          ? await mergeDeletedCalendarEventUids(updated.deletedEventUids)
          : mergedDeleted;
      const updatedCustomEvents = Array.isArray(updated.customEvents)
        ? updated.customEvents.filter((event) => !remainingPendingDeletedCustomIds.has(event.id))
        : [];
      const finalCustomEvents =
        updatedCustomEvents.length > 0
          ? await mergeCustomEvents(updatedCustomEvents)
          : mergedActiveCustomEvents;

      return {
        deletedEventUids: finalDeleted,
        customEvents: finalCustomEvents,
      };
    }

    return {
      deletedEventUids: mergedDeleted,
      customEvents: mergedActiveCustomEvents,
    };
  } catch {
    return {
      deletedEventUids: localDeleted,
      customEvents: localActiveCustomEvents,
    };
  }
}

export async function syncDeletedCalendarEventsWithWorker(token: string): Promise<string[]> {
  const result = await syncCalendarEventsWithWorker(token);
  return result.deletedEventUids;
}

export function syncFavoriteCourseDetailsInBackground(
  token: string,
  favoriteCourses: readonly CanvasCourse[],
  options?: OfflineSyncOptions,
): Promise<void> {
  const trigger = options?.trigger ?? "auto";
  if (!token || !canRunOfflineSync(trigger) || favoriteCourses.length === 0) {
    return Promise.resolve();
  }
  if (inFlightSync && inFlightSync.token === token) {
    if (trigger === "manual") {
      inFlightSync.trigger = "manual";
    }
    return inFlightSync.promise.then(() => undefined);
  }

  const currentEpoch = syncEpoch;
  setSyncInProgress(true);

  const promise = (async (): Promise<CanvasCourse[]> => {
    const client = createCanvasClient(token, { priority: "background" });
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

    await cacheCourseCoverImages(token, favoriteCourses, currentEpoch, trigger);

    await runWithConcurrency(favoriteCourses, 2, async (course) => {
      try {
        await syncSingleFavoriteCourse(token, course.id, currentEpoch, course, trigger);
      } catch {
        // Keep syncing remaining courses if one fails.
      }
    });

    if (currentEpoch === syncEpoch) {
      setLastSyncedAt();
      void syncCalendarEventsWithWorker(token);
      if (canRunDriveAutoSync()) {
        void syncAllFavoriteCoursesToDrive(token);
      }
    }

    return [...favoriteCourses];
  })().finally(() => {
    setSyncInProgress(false);
    if (inFlightSync && inFlightSync.promise === promise) {
      inFlightSync = null;
    }
  });

  inFlightSync = { token, trigger, promise };
  return promise.then(() => undefined);
}

export async function fetchOrderedFavoriteCourses(token: string): Promise<CanvasCourse[]> {
  const client = createCanvasClient(token);
  const pending = await getPendingDashboardPositions();

  if (pending) {
    const [courses] = await Promise.all([
      client.getFavoriteCourses(),
      client
        .updateDashboardPositions(pending.positions)
        .then(() => clearPendingDashboardPositions())
        .catch(() => undefined),
    ]);
    return sortCoursesByDashboardPositions(courses, pending.positions);
  }

  const [courses, positionsResponse] = await Promise.all([
    client.getFavoriteCourses(),
    client.getDashboardPositions().catch(() => null),
  ]);
  return sortCoursesByDashboardPositions(courses, positionsResponse?.dashboard_positions);
}

export function syncFavoriteCoursesOffline(
  token: string,
  options?: OfflineSyncOptions,
): Promise<CanvasCourse[]> {
  const trigger = options?.trigger ?? "auto";
  if (!token || !canRunOfflineSync(trigger)) {
    return Promise.resolve([]);
  }
  if (inFlightSync && inFlightSync.token === token) {
    if (trigger === "manual") {
      inFlightSync.trigger = "manual";
    }
    return inFlightSync.promise;
  }

  const currentEpoch = syncEpoch;
  setSyncInProgress(true);

  const promise = (async (): Promise<CanvasCourse[]> => {
    const client = createCanvasClient(token, { priority: "background" });

    const favoriteCourses = await fetchOrderedFavoriteCourses(token);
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

    await cacheCourseCoverImages(token, favoriteCourses, currentEpoch, trigger);

    await runWithConcurrency(favoriteCourses, 2, async (course) => {
      try {
        await syncSingleFavoriteCourse(token, course.id, currentEpoch, course, trigger);
      } catch {
        // Keep syncing remaining courses if one fails.
      }
    });

    if (currentEpoch === syncEpoch) {
      setLastSyncedAt();
      void syncCalendarEventsWithWorker(token);
      if (canRunDriveAutoSync()) {
        void syncAllFavoriteCoursesToDrive(token);
      }
    }

    return favoriteCourses;
  })().finally(() => {
    setSyncInProgress(false);
    if (inFlightSync && inFlightSync.promise === promise) {
      inFlightSync = null;
    }
  });

  inFlightSync = { token, trigger, promise };
  return promise;
}
