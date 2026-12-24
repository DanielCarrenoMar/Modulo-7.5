import { assignmentsToCalendarEvents, customEventsToCalendarEvents } from "@modulo7/shared";
import { getAllStoredCustomEvents, getDeletedCalendarEventUids, getModulo7Db } from "../sync/db.ts";
import { fetchMcpBridgeWithAuth, getMcpBridgeConfig, normalizeMcpBridgeUrl } from "./mcpBridge.ts";

export interface McpLibrarySyncResult {
  ok: boolean;
  reason?: "disabled" | "unreachable";
  syncedFiles: number;
  skippedFiles: number;
  totalFiles: number;
  calendarEvents: number;
  error?: string;
}

interface SyncStatusResponse {
  ok?: boolean;
  files?: Record<string, { updated_at?: string; sha256?: string }>;
}

let inFlightSync: Promise<McpLibrarySyncResult> | null = null;

async function runSync(options?: {
  force?: boolean;
  signal?: AbortSignal;
}): Promise<McpLibrarySyncResult> {
  const config = getMcpBridgeConfig();
  if (!config.enabled && !options?.force) {
    return {
      ok: false,
      reason: "disabled",
      syncedFiles: 0,
      skippedFiles: 0,
      totalFiles: 0,
      calendarEvents: 0,
    };
  }

  const baseUrl = normalizeMcpBridgeUrl(config.url);
  const db = getModulo7Db();

  const [courses, modules, fileBlobs, assignments, customEvents, deletedUids] = await Promise.all([
    db.courses.toArray(),
    db.modules.toArray(),
    db.fileBlobs.toArray(),
    db.assignments.toArray(),
    getAllStoredCustomEvents(),
    getDeletedCalendarEventUids(),
  ]);

  const courseNameById: Record<number, string> = {};
  for (const course of courses) {
    courseNameById[course.id] = course.name;
  }

  const deletedUidSet = new Set(deletedUids);
  const canvasEvents = assignmentsToCalendarEvents(assignments, courseNameById).filter(
    (event) => !deletedUidSet.has(event.uid),
  );
  const localCustomEvents = customEventsToCalendarEvents(customEvents, {
    maxOverdueMs: Number.POSITIVE_INFINITY,
  });
  const allCalendarEvents = [...canvasEvents, ...localCustomEvents].map((event) => ({
    uid: event.uid,
    source: event.source,
    course_id: event.courseId,
    course_name: event.courseName,
    title: event.title,
    due_at: event.dueAt,
    due_date: event.dueAt.slice(0, 10),
    weight_percent: event.weightPercent ?? null,
    description: event.description ?? null,
    html_url: event.url ?? null,
    file_origin: event.fileOrigin ?? null,
  }));

  const catalogPayload = {
    courses: courses.map((course) => ({
      id: course.id,
      name: course.name,
      course_code: course.course_code ?? "",
      is_favorite: course.isFavorite,
    })),
    modules: modules.map((mod) => ({
      id: mod.id,
      course_id: mod.courseId,
      name: mod.name,
      position: mod.position ?? 0,
      file_ids: (mod.items ?? [])
        .filter((item) => item.type === "File" && typeof item.content_id === "number")
        .map((item) => item.content_id as number),
    })),
    downloaded_file_ids: fileBlobs.map((blob) => blob.fileId),
    calendar_events: allCalendarEvents,
  };

  try {
    const catalogResp = await fetchMcpBridgeWithAuth(
      "/sync/catalog",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(catalogPayload),
        signal: options?.signal,
      },
      { baseUrl },
    );
    if (!catalogResp.ok) {
      return {
        ok: false,
        reason: "unreachable",
        syncedFiles: 0,
        skippedFiles: 0,
        totalFiles: fileBlobs.length,
        calendarEvents: allCalendarEvents.length,
        error: `HTTP ${catalogResp.status}`,
      };
    }

    let existingFiles: Record<string, { updated_at?: string }> = {};
    const statusResp = await fetchMcpBridgeWithAuth(
      "/sync/status",
      { signal: options?.signal },
      { baseUrl },
    );
    if (statusResp.ok) {
      const statusData = (await statusResp.json()) as SyncStatusResponse;
      existingFiles = statusData.files ?? {};
    }

    let syncedFiles = 0;
    let skippedFiles = 0;

    for (const fileBlob of fileBlobs) {
      const existing = existingFiles[String(fileBlob.fileId)];
      if (existing && existing.updated_at === fileBlob.updatedAt) {
        skippedFiles += 1;
        continue;
      }

      const uploadResp = await fetchMcpBridgeWithAuth(
        "/sync/file",
        {
          method: "POST",
          headers: {
            "Content-Type": fileBlob.mimeType || fileBlob.blob.type || "application/octet-stream",
            "X-File-Id": String(fileBlob.fileId),
            "X-Course-Id": String(fileBlob.courseId),
            "X-File-Name": encodeURIComponent(fileBlob.filename || fileBlob.displayName),
            "X-Display-Name": encodeURIComponent(fileBlob.displayName || fileBlob.filename),
            "X-Updated-At": fileBlob.updatedAt,
          },
          body: fileBlob.blob,
          signal: options?.signal,
        },
        { baseUrl },
      );

      if (uploadResp.ok) {
        syncedFiles += 1;
      }
    }

    return {
      ok: true,
      syncedFiles,
      skippedFiles,
      totalFiles: fileBlobs.length,
      calendarEvents: allCalendarEvents.length,
    };
  } catch (error) {
    return {
      ok: false,
      reason: "unreachable",
      syncedFiles: 0,
      skippedFiles: 0,
      totalFiles: fileBlobs.length,
      calendarEvents: allCalendarEvents.length,
      error: error instanceof Error ? error.message : "No se pudo conectar al bridge.",
    };
  }
}

export function syncLibraryToMcpBridge(options?: {
  force?: boolean;
  signal?: AbortSignal;
}): Promise<McpLibrarySyncResult> {
  if (inFlightSync) {
    return inFlightSync;
  }
  inFlightSync = runSync(options).finally(() => {
    inFlightSync = null;
  });
  return inFlightSync;
}
