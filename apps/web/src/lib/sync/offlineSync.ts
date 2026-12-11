import type { CanvasCourse } from "@modulo7/shared";
import { createCanvasRepository } from "../../repository/canvasRepository.ts";
import { runWithConcurrency } from "../canvas/requestScheduler.ts";
import { canRunDriveAutoSync, syncAllFavoriteCoursesToDrive } from "../../repository/driveRepository.ts";
import { setLastSyncedAt, setSyncInProgress } from "../pwa/connectivity.ts";
import { saveFavoriteCourses, saveMetaValue } from "../storage/db.ts";
import { syncCalendarEventsWithWorker } from "./calendarSync.ts";
import { fetchOrderedFavoriteCourses, syncSingleFavoriteCourse } from "./courseSync.ts";
import { cacheCourseCoverImages } from "./imageSync.ts";
import {
  canRunOfflineSync,
  clearInFlightSyncIfMatches,
  getInFlightSync,
  getSyncEpoch,
  isCurrentSyncEpoch,
  setInFlightSync,
  type OfflineSyncOptions,
  type OfflineSyncTrigger,
} from "./syncState.ts";

function runFavoriteCoursesSync(
  token: string,
  trigger: OfflineSyncTrigger,
  resolveCourses: () => Promise<CanvasCourse[]>,
  persistCourses: boolean,
): Promise<CanvasCourse[]> {
  const existing = getInFlightSync();
  if (existing && existing.token === token) {
    if (trigger === "manual") {
      existing.trigger = "manual";
    }
    return existing.promise;
  }

  const currentEpoch = getSyncEpoch();
  setSyncInProgress(true);

  const promise = (async (): Promise<CanvasCourse[]> => {
    const client = createCanvasRepository(token, { priority: "background" });

    const courses = await resolveCourses();
    if (!isCurrentSyncEpoch(currentEpoch)) {
      return courses;
    }

    const [profileResult, colorsResult] = await Promise.allSettled([
      client.getProfile(),
      client.getUserColors(),
    ]);

    if (!isCurrentSyncEpoch(currentEpoch)) {
      return courses;
    }

    if (profileResult.status === "fulfilled") {
      await saveMetaValue("profile", profileResult.value);
    }
    if (colorsResult.status === "fulfilled") {
      await saveMetaValue("userColors", colorsResult.value);
    }
    if (persistCourses) {
      await saveFavoriteCourses(courses);
    }

    await cacheCourseCoverImages(token, courses, currentEpoch, trigger);

    await runWithConcurrency(courses, 2, async (course) => {
      try {
        await syncSingleFavoriteCourse(token, course.id, currentEpoch, course, trigger);
      } catch {
        // Keep syncing remaining courses if one fails.
      }
    });

    if (isCurrentSyncEpoch(currentEpoch)) {
      setLastSyncedAt();
      void syncCalendarEventsWithWorker(token);
      if (canRunDriveAutoSync()) {
        void syncAllFavoriteCoursesToDrive(token);
      }
    }

    return courses;
  })().finally(() => {
    setSyncInProgress(false);
    clearInFlightSyncIfMatches(promise);
  });

  setInFlightSync({ token, trigger, promise });
  return promise;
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
  return runFavoriteCoursesSync(
    token,
    trigger,
    () => Promise.resolve([...favoriteCourses]),
    false,
  ).then(() => undefined);
}

export function syncFavoriteCoursesOffline(
  token: string,
  options?: OfflineSyncOptions,
): Promise<CanvasCourse[]> {
  const trigger = options?.trigger ?? "auto";
  if (!token || !canRunOfflineSync(trigger)) {
    return Promise.resolve([]);
  }
  return runFavoriteCoursesSync(token, trigger, () => fetchOrderedFavoriteCourses(token), true);
}
