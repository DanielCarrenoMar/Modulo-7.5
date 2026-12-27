import type { CanvasFile, CanvasModule } from "@modulo7/shared";
import { createCanvasRepository } from "../canvas/canvasRepository.ts";
import { isCanvasApiError } from "../canvas/errors.ts";
import { runWithConcurrency, type CanvasRequestPriority } from "../canvas/requestScheduler.ts";
import { driveRepository } from "../external/drive/driveRepository.ts";
import {
  startHeaderActivity,
  type HeaderActivityHandle,
} from "../ui/headerActivity/headerActivityStore.ts";
import {
  getStoredCourse,
  getStoredFileBlob,
  saveCourseFiles,
  saveFileBlob,
  setCourseFilesForbidden,
} from "./db.ts";
import { getStoredAutoDownloadLimitMb } from "../ui/preferences/preferencesStore.ts";
import { syncLibraryToMcpBridge } from "../mcp/mcpSync.ts";
import {
  BYTES_PER_MEGABYTE,
  FILE_DOWNLOAD_ACTIVITY_GROUP,
  canRunOfflineSync,
  isCurrentSyncEpoch,
  onSyncCancelled,
  type OfflineSyncTrigger,
} from "./syncState.ts";

export type TransferProgressUpdate = { name: string; percent: number | null };
export type TransferProgressReporter = (
  transferKey: string,
  update: TransferProgressUpdate | null,
) => void;

export interface DownloadFileOptions {
  onTransferProgress?: TransferProgressReporter;
}

export type DownloadFileResult =
  | { ok: true; blob: Blob; contentType: string }
  | { ok: false; error: "quota_exceeded" | "network_error"; status?: number; message?: string };

let inFlightFileDownloads: Record<number, Promise<DownloadFileResult>> = {};

onSyncCancelled(() => {
  inFlightFileDownloads = {};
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

export async function resolveFreshFileMetadata(
  token: string,
  courseId: number,
  fileId: number,
  priority: CanvasRequestPriority = "background",
): Promise<CanvasFile | null> {
  const client = createCanvasRepository(token, { priority });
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
  options?: DownloadFileOptions,
): Promise<DownloadFileResult> {
  const inFlight = inFlightFileDownloads[file.id];
  if (inFlight) {
    return inFlight;
  }

  const client = createCanvasRepository(token);
  const downloadLabel = file.display_name || file.filename || "Archivo";
  const initialPercent = file.size > 0 ? 0 : null;
  const transferKey = `file-${file.id}`;
  const reporter = options?.onTransferProgress;
  let activity: HeaderActivityHandle | null = null;
  if (reporter) {
    reporter(transferKey, { name: downloadLabel, percent: initialPercent });
  } else {
    activity = startHeaderActivity({
      title: "Descargando",
      detail: downloadLabel,
      percent: initialPercent,
      group: FILE_DOWNLOAD_ACTIVITY_GROUP,
      priority: 20,
    });
  }

  async function attemptDownload(targetFile: CanvasFile) {
    const { blob, contentType } = await client.downloadFile(targetFile.url, {
      expectedSizeBytes: targetFile.size > 0 ? targetFile.size : undefined,
      onProgress: (progress) => {
        if (reporter) {
          reporter(transferKey, { name: downloadLabel, percent: progress.percent });
        } else {
          activity?.update({ percent: progress.percent });
        }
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
    if (driveRepository.canRunAutoSync()) {
      void getStoredCourse(courseId)
        .then((course) =>
          driveRepository.syncFileToCourseFolder({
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
    void syncLibraryToMcpBridge();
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
      if (reporter) {
        reporter(transferKey, null);
      } else {
        activity?.finish();
      }
      if (task && inFlightFileDownloads[file.id] === task) {
        delete inFlightFileDownloads[file.id];
      }
    }
  })();

  inFlightFileDownloads[file.id] = task;
  return task;
}

export interface SyncCourseFilesOptions {
  token: string;
  courseId: number;
  modules: readonly CanvasModule[];
  filesResult: PromiseSettledResult<CanvasFile[] | null>;
  shouldFetchFiles: boolean;
  expectedEpoch: number;
  trigger: OfflineSyncTrigger;
  onTransferProgress?: TransferProgressReporter;
}

export async function syncCourseFiles({
  token,
  courseId,
  modules,
  filesResult,
  shouldFetchFiles,
  expectedEpoch,
  trigger,
  onTransferProgress,
}: SyncCourseFilesOptions): Promise<void> {
  const linkedIds = collectLinkedFileIds(modules);
  let filesToAutoDownload: CanvasFile[] = [];

  if (filesResult.status === "fulfilled" && filesResult.value !== null) {
    if (!isCurrentSyncEpoch(expectedEpoch)) {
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
    if (linkedFileIdList.length > 0 && isCurrentSyncEpoch(expectedEpoch)) {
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

  if (
    filesToAutoDownload.length === 0 ||
    !isCurrentSyncEpoch(expectedEpoch) ||
    !canRunOfflineSync(trigger)
  ) {
    return;
  }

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
    if (!isCurrentSyncEpoch(expectedEpoch) || !canRunOfflineSync(trigger)) {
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
      await downloadAndCacheFile(token, courseId, file, { onTransferProgress });
    } catch {
      // Keep syncing remaining files if one fails.
    }
  });
}
