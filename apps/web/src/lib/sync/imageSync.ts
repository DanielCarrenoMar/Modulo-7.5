import type { CanvasCourse } from "@modulo7/shared";
import { createCanvasRepository } from "../../repository/canvasRepository.ts";
import { runWithConcurrency } from "../canvas/requestScheduler.ts";
import { getStoredImageBlob, saveImageBlob } from "../storage/db.ts";
import { getStoredAutoDownloadLimitMb } from "../preferences/preferencesStore.ts";
import {
  extractImageUrlsFromHtml,
  isAutoDownloadableImageUrl,
  notifyImageBlobCached,
} from "./imageCache.ts";
import {
  BYTES_PER_MEGABYTE,
  canRunOfflineSync,
  isCurrentSyncEpoch,
  onSyncCancelled,
  type OfflineSyncTrigger,
} from "./syncState.ts";

let inFlightImageDownloads: Record<string, Promise<void>> = {};

onSyncCancelled(() => {
  inFlightImageDownloads = {};
});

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

export async function downloadAndCacheImage(
  token: string,
  courseId: number,
  imageUrl: string,
  expectedEpoch: number,
  options?: { isCourseCover?: boolean; trigger?: OfflineSyncTrigger },
): Promise<void> {
  const trigger = options?.trigger ?? "auto";
  if (!isCurrentSyncEpoch(expectedEpoch) || !canRunOfflineSync(trigger)) {
    return;
  }

  const isCourseCover = Boolean(options?.isCourseCover);
  const inFlight = inFlightImageDownloads[imageUrl];
  if (inFlight) {
    await inFlight;
    if (isCourseCover && isCurrentSyncEpoch(expectedEpoch)) {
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

    const client = createCanvasRepository(token, {
      priority: trigger === "manual" ? "high" : "background",
    });
    const { blob, contentType } = await client.downloadFile(imageUrl);
    if (!isCurrentSyncEpoch(expectedEpoch)) {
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
    if (!isCurrentSyncEpoch(expectedEpoch)) {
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

export async function cacheCourseCoverImages(
  token: string,
  courses: readonly CanvasCourse[],
  expectedEpoch: number,
  trigger: OfflineSyncTrigger = "auto",
): Promise<void> {
  if (!isCurrentSyncEpoch(expectedEpoch) || !canRunOfflineSync(trigger)) {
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

export interface CacheCourseContentImagesOptions {
  token: string;
  courseId: number;
  preferredCoverUrl: string | null | undefined;
  frontPageBody: string | null | undefined;
  avatarUrls: ReadonlyArray<string | null | undefined>;
  expectedEpoch: number;
  trigger: OfflineSyncTrigger;
}

export async function cacheCourseContentImages({
  token,
  courseId,
  preferredCoverUrl,
  frontPageBody,
  avatarUrls,
  expectedEpoch,
  trigger,
}: CacheCourseContentImagesOptions): Promise<void> {
  if (!isCurrentSyncEpoch(expectedEpoch) || !canRunOfflineSync(trigger)) {
    return;
  }

  const rawImageUrls: Array<string | null | undefined> = [
    preferredCoverUrl,
    ...extractImageUrlsFromHtml(frontPageBody),
    ...avatarUrls,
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

  if (uniqueImageUrls.length === 0) {
    return;
  }

  await runWithConcurrency(uniqueImageUrls, 3, async (imageUrl) => {
    try {
      await downloadAndCacheImage(token, courseId, imageUrl, expectedEpoch, { trigger });
    } catch {
      // Keep syncing remaining images if one fails.
    }
  });
}
