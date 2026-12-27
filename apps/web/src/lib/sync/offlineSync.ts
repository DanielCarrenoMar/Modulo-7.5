import type { CanvasCourse } from "@modulo7/shared";
import { createCanvasRepository } from "../canvas/canvasRepository.ts";
import { runWithConcurrency } from "../canvas/requestScheduler.ts";
import { driveRepository } from "../external/drive/driveRepository.ts";
import { getLastSyncedAt, setLastSyncedAt } from "../platform/connectivity.ts";
import { startHeaderActivity } from "../ui/headerActivity/headerActivityStore.ts";
import { saveFavoriteCourses, saveMetaValue } from "./db.ts";
import { syncCalendarEventsWithWorker } from "./calendarSync.ts";
import { fetchOrderedFavoriteCourses, syncSingleFavoriteCourse } from "./courseSync.ts";
import { cacheCourseCoverImages } from "./imageSync.ts";
import {
  OFFLINE_SYNC_ACTIVITY_GROUP,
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
  const activity = startHeaderActivity({
    title: "Sincronizando archivos",
    group: OFFLINE_SYNC_ACTIVITY_GROUP,
    priority: 10,
  });
  const activeTransfers = new Map<string, { name: string; percent: number | null }>();
  const reportTransferProgress = (
    transferKey: string,
    update: { name: string; percent: number | null } | null,
  ) => {
    if (update) {
      activeTransfers.set(transferKey, update);
      activity.update({ detail: update.name, percent: update.percent });
      return;
    }
    activeTransfers.delete(transferKey);
    const latest = Array.from(activeTransfers.values()).at(-1);
    activity.update({
      detail: latest?.name ?? null,
      percent: latest?.percent ?? null,
    });
  };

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
        await syncSingleFavoriteCourse(
          token,
          course.id,
          currentEpoch,
          course,
          trigger,
          reportTransferProgress,
        );
      } catch {
        // Keep syncing remaining courses if one fails.
      }
    });

    if (isCurrentSyncEpoch(currentEpoch)) {
      setLastSyncedAt();
      void syncCalendarEventsWithWorker(token);
      if (driveRepository.canRunAutoSync()) {
        void driveRepository.syncAllFavoriteCourses(token);
      }
    }

    return courses;
  })().finally(() => {
    activity.finish();
    clearInFlightSyncIfMatches(promise);
  });

  setInFlightSync({ token, trigger, promise });
  return promise;
}

const AUTO_SYNC_COOLDOWN_MS = 5 * 60 * 1000;

function shouldSkipAutoSync(trigger: OfflineSyncTrigger): boolean {
  if (trigger !== "auto") {
    return false;
  }
  const lastSyncedAt = getLastSyncedAt();
  if (!lastSyncedAt) {
    return false;
  }
  const elapsed = Date.now() - Date.parse(lastSyncedAt);
  return Number.isFinite(elapsed) && elapsed >= 0 && elapsed < AUTO_SYNC_COOLDOWN_MS;
}

export function syncFavoriteCourseDetailsInBackground(
  token: string,
  favoriteCourses: readonly CanvasCourse[],
  options?: OfflineSyncOptions,
): Promise<void> {
  const trigger = options?.trigger ?? "auto";
  if (
    !token ||
    !canRunOfflineSync(trigger) ||
    shouldSkipAutoSync(trigger) ||
    favoriteCourses.length === 0
  ) {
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
  if (!token || !canRunOfflineSync(trigger) || shouldSkipAutoSync(trigger)) {
    return Promise.resolve([]);
  }
  return runFavoriteCoursesSync(token, trigger, () => fetchOrderedFavoriteCourses(token), true);
}
