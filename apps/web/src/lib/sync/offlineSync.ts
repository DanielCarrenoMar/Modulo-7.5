import {
  detectAssignmentDiffs,
  type CanvasCourse,
  type CanvasFile,
  type CanvasModule,
} from "@modulo7/shared";
import { createCanvasClient } from "../canvas/client.ts";
import { isCanvasApiError } from "../canvas/errors.ts";
import { getNavigatorOnline, setLastSyncedAt } from "../pwa/connectivity.ts";
import {
  getStoredCourseAssignments,
  getStoredFileBlob,
  onDatabaseReset,
  saveAssignmentDiffs,
  saveCourseAnnouncements,
  saveCourseAssignments,
  saveCourseDetail,
  saveCourseFiles,
  saveCourseFrontPage,
  saveCourseModules,
  saveCoursePage,
  saveCoursePeople,
  saveCourseTabs,
  saveFavoriteCourses,
  saveFileBlob,
  saveMetaValue,
  setCourseFilesForbidden,
} from "../storage/db.ts";
import { getStoredAutoDownloadLimitMb } from "../storage/preferences.ts";

const BYTES_PER_MEGABYTE = 1024 * 1024;

let inFlightSync: { token: string; promise: Promise<CanvasCourse[]> } | null = null;
let syncEpoch = 0;

onDatabaseReset(() => {
  inFlightSync = null;
  syncEpoch += 1;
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
  | { ok: false; error: "quota_exceeded" | "network_error" };

export async function downloadAndCacheFile(
  token: string,
  courseId: number,
  file: CanvasFile,
): Promise<DownloadFileResult> {
  const client = createCanvasClient(token);
  try {
    const { blob, contentType } = await client.downloadFile(file.url);
    const mimeType = file["content-type"] || contentType || "application/octet-stream";
    const sizeBytes = file.size > 0 ? file.size : blob.size;
    const saveResult = await saveFileBlob({
      fileId: file.id,
      courseId,
      blob,
      sizeBytes,
      mimeType,
      displayName: file.display_name,
      filename: file.filename,
      updatedAt: file.updated_at ?? (Reflect.construct(Date, []) as Date).toISOString(),
    });
    if (!saveResult.ok) {
      return {
        ok: false,
        error: saveResult.error === "quota_exceeded" ? "quota_exceeded" : "network_error",
      };
    }
    return { ok: true, blob, contentType: mimeType };
  } catch {
    return { ok: false, error: "network_error" };
  }
}

async function syncSingleFavoriteCourse(
  token: string,
  courseId: number,
  expectedEpoch: number,
): Promise<void> {
  if (expectedEpoch !== syncEpoch || !getNavigatorOnline()) {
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
  ] = await Promise.allSettled([
    client.getCourse(courseId),
    client.getCourseTabs(courseId),
    client.getCourseFrontPage(courseId),
    client.getCourseModules(courseId),
    client.getCourseAssignments(courseId),
    client.getCourseAnnouncements(courseId),
    client.getCourseFiles(courseId),
    client.getCoursePeople(courseId),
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
  if (filesResult.status === "fulfilled") {
    if (expectedEpoch !== syncEpoch) {
      return;
    }
    const linkedIds = collectLinkedFileIds(modules);
    await setCourseFilesForbidden(courseId, false);
    await saveCourseFiles(courseId, filesResult.value, linkedIds);

    const autoDownloadLimitBytes = getStoredAutoDownloadLimitMb() * BYTES_PER_MEGABYTE;
    const autoDownloadCandidates = filesResult.value.filter(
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
  } else if (isCanvasApiError(filesResult.reason) && filesResult.reason.status === 403) {
    await setCourseFilesForbidden(courseId, true);
  }
}

export function syncFavoriteCoursesOffline(token: string): Promise<CanvasCourse[]> {
  if (!token || !getNavigatorOnline()) {
    return Promise.resolve([]);
  }
  if (inFlightSync && inFlightSync.token === token) {
    return inFlightSync.promise;
  }

  const currentEpoch = syncEpoch;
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
      favoriteCourses.map((course) => syncSingleFavoriteCourse(token, course.id, currentEpoch)),
    );

    if (currentEpoch === syncEpoch) {
      setLastSyncedAt();
    }

    return favoriteCourses;
  })().finally(() => {
    if (inFlightSync && inFlightSync.promise === promise) {
      inFlightSync = null;
    }
  });

  inFlightSync = { token, promise };
  return promise;
}
