import { detectAssignmentDiffs, type CanvasCourse, type CanvasCourseTab } from "@modulo7/shared";
import { createCanvasRepository } from "../canvas/canvasRepository.ts";
import { runWithConcurrency } from "../canvas/requestScheduler.ts";
import {
  clearPendingDashboardPositions,
  getPendingDashboardPositions,
  getStoredCourse,
  getStoredCourseAssignments,
  getStoredDashboardPositions,
  saveAssignmentDiffs,
  saveCourseAnnouncements,
  saveCourseAssignments,
  saveCourseConferences,
  saveCourseDetail,
  saveCourseFrontPage,
  saveCourseModules,
  saveCoursePage,
  saveCoursePeople,
  saveCourseTabs,
  saveDashboardPositions,
  sortCoursesByDashboardPositions,
} from "./db.ts";
import { syncCourseFiles, type TransferProgressReporter } from "./fileSync.ts";
import { isAutoDownloadableImageUrl } from "./imageCache.ts";
import { cacheCourseContentImages, downloadAndCacheImage } from "./imageSync.ts";
import { canRunOfflineSync, isCurrentSyncEpoch, type OfflineSyncTrigger } from "./syncState.ts";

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

export async function fetchOrderedFavoriteCourses(token: string): Promise<CanvasCourse[]> {
  const client = createCanvasRepository(token);
  const pending = await getPendingDashboardPositions();

  if (pending) {
    const [courses] = await Promise.all([
      client.getFavoriteCourses(),
      saveDashboardPositions(pending.positions),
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
  const remotePositions = positionsResponse?.dashboard_positions;
  const hasRemotePositions =
    Boolean(remotePositions) && Object.keys(remotePositions as Record<string, number>).length > 0;
  if (hasRemotePositions && remotePositions) {
    await saveDashboardPositions(remotePositions);
    return sortCoursesByDashboardPositions(courses, remotePositions);
  }
  const storedPositions = await getStoredDashboardPositions();
  return sortCoursesByDashboardPositions(courses, storedPositions);
}

export async function syncSingleFavoriteCourse(
  token: string,
  courseId: number,
  expectedEpoch: number,
  fallbackCourse?: CanvasCourse,
  trigger: OfflineSyncTrigger = "auto",
  onTransferProgress?: TransferProgressReporter,
): Promise<void> {
  if (!isCurrentSyncEpoch(expectedEpoch) || !canRunOfflineSync(trigger)) {
    return;
  }
  const client = createCanvasRepository(token, { priority: "background" });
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
    if (isCurrentSyncEpoch(expectedEpoch)) {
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

  await syncCourseFiles({
    token,
    courseId,
    modules,
    filesResult,
    shouldFetchFiles,
    expectedEpoch,
    trigger,
    onTransferProgress,
  });

  await cacheCourseContentImages({
    token,
    courseId,
    preferredCoverUrl,
    frontPageBody: frontPageResult.status === "fulfilled" ? frontPageResult.value?.body : undefined,
    avatarUrls:
      peopleResult.status === "fulfilled"
        ? peopleResult.value.map((person) => person.avatar_url)
        : [],
    expectedEpoch,
    trigger,
  });
}
