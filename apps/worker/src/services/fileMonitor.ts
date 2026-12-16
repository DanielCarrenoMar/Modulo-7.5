import type { CanvasFile } from "@modulo7/shared";
import type { StoredFileState } from "../db/repositories.ts";

export interface CourseCanvasFile {
  courseId: number;
  file: CanvasFile;
}

export interface FileNotificationUpdate {
  fileId: number;
  courseId: number;
  courseName: string;
  displayName: string;
  changeKind: "created" | "updated";
  stateHash: string;
}

export interface DetectFileUpdatesResult {
  updates: FileNotificationUpdate[];
  nextStates: StoredFileState[];
}

export interface FilePushNotificationPayload {
  kind: "file_update";
  title: string;
  body: string;
  tag: string;
  url: string;
  data: Record<string, unknown>;
}

/**
 * Detects newly created or modified Canvas files across courses.
 */
export function detectFileUpdates(
  userId: string,
  courseFiles: readonly CourseCanvasFile[],
  previousStates: readonly StoredFileState[],
  courseNameById: Readonly<Record<number, string>>,
  nowIso: string = Reflect.construct(Date, []).toISOString(),
): DetectFileUpdatesResult {
  const previousByFileId = new Map<number, StoredFileState>();
  for (const state of previousStates) {
    previousByFileId.set(state.fileId, state);
  }

  const nextByFileId = new Map<number, StoredFileState>(previousByFileId);
  const updates: FileNotificationUpdate[] = [];

  for (const { courseId, file } of courseFiles) {
    if (file.hidden || file.locked_for_user) {
      continue;
    }

    const displayName = file.display_name || file.filename || `Archivo ${file.id}`;
    const stateHash = [
      file.id,
      displayName,
      file.filename ?? "",
      file.size ?? 0,
      file.updated_at ?? "null",
      file.folder_id ?? "null",
    ].join(":");

    nextByFileId.set(file.id, {
      userId,
      fileId: file.id,
      courseId,
      displayName,
      size: file.size ?? 0,
      fileUpdatedAt: file.updated_at ?? null,
      stateHash,
      updatedAt: nowIso,
    });

    const prev = previousByFileId.get(file.id);
    if (prev && prev.stateHash === stateHash) {
      continue;
    }

    const courseName = courseNameById[courseId] ?? `Curso ${courseId}`;
    updates.push({
      fileId: file.id,
      courseId,
      courseName,
      displayName,
      changeKind: prev ? "updated" : "created",
      stateHash,
    });
  }

  return {
    updates,
    nextStates: Array.from(nextByFileId.values()),
  };
}

/**
 * Groups file updates per course (>= 2 updates -> single course summary).
 */
export function buildFilePushMessages(
  updates: readonly FileNotificationUpdate[],
): FilePushNotificationPayload[] {
  if (updates.length === 0) {
    return [];
  }

  const byCourse = new Map<number, FileNotificationUpdate[]>();
  for (const update of updates) {
    const existing = byCourse.get(update.courseId);
    if (existing) {
      existing.push(update);
    } else {
      byCourse.set(update.courseId, [update]);
    }
  }

  const payloads: FilePushNotificationPayload[] = [];
  for (const [courseId, courseUpdates] of byCourse) {
    if (courseUpdates.length === 1) {
      const single = courseUpdates[0]!;
      const title =
        single.changeKind === "created"
          ? `Nuevo archivo: ${single.courseName}`
          : `Archivo actualizado: ${single.courseName}`;
      payloads.push({
        kind: "file_update",
        title,
        body: single.displayName,
        tag: `file-${single.fileId}`,
        url: `/courses/${courseId}/files/${single.fileId}`,
        data: {
          courseId,
          fileId: single.fileId,
          changeKind: single.changeKind,
        },
      });
      continue;
    }

    const courseName = courseUpdates[0]!.courseName;
    const createdCount = courseUpdates.filter((item) => item.changeKind === "created").length;
    const updatedCount = courseUpdates.length - createdCount;
    const summaryParts: string[] = [];
    if (createdCount > 0) {
      summaryParts.push(createdCount === 1 ? "1 archivo nuevo" : `${createdCount} archivos nuevos`);
    }
    if (updatedCount > 0) {
      summaryParts.push(updatedCount === 1 ? "1 actualizado" : `${updatedCount} actualizados`);
    }

    payloads.push({
      kind: "file_update",
      title: `Archivos en ${courseName}`,
      body: summaryParts.join(" y "),
      tag: `files-course-${courseId}`,
      url: `/courses/${courseId}`,
      data: {
        courseId,
        fileIds: courseUpdates.map((item) => item.fileId),
        createdCount,
        updatedCount,
      },
    });
  }

  return payloads;
}
