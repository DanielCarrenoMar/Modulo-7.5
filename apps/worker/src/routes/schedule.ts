import {
  cloneDefaultScheduleCustomization,
  hasDisallowedImagePayload,
  MAX_CUSTOM_SCHEDULE_BLOCKS,
  MAX_SCHEDULE_CUSTOMIZATION_BYTES,
  sanitizeCustomScheduleBlocks,
  sanitizeScheduleCustomization,
  type ScheduleBlock,
  type ScheduleDayOfWeek,
  type ScheduleImportMeta,
} from "@modulo7/shared";
import { Hono } from "hono";
import type { WorkerHonoEnv } from "../appEnv.ts";
import { methodNotAllowed, requireCanvasAuth, requireStore } from "../middleware.ts";

const VALID_DAYS = new Set<number>([1, 2, 3, 4, 5, 6, 7]);

function sanitizeScheduleBlock(raw: unknown): ScheduleBlock | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === "string" ? obj.id.trim() : "";
  const nrc = typeof obj.nrc === "string" ? obj.nrc.trim() : "";
  const courseName = typeof obj.courseName === "string" ? obj.courseName.trim() : "";
  const professor =
    typeof obj.professor === "string" && obj.professor.trim().length > 0
      ? obj.professor.trim()
      : null;
  const dayOfWeek = typeof obj.dayOfWeek === "number" ? obj.dayOfWeek : Number.NaN;
  const startTime = typeof obj.startTime === "string" ? obj.startTime.trim() : "";
  const endTime = typeof obj.endTime === "string" ? obj.endTime.trim() : "";
  const startMinutes = typeof obj.startMinutes === "number" ? obj.startMinutes : Number.NaN;
  const endMinutes = typeof obj.endMinutes === "number" ? obj.endMinutes : Number.NaN;
  const room =
    typeof obj.room === "string" && obj.room.trim().length > 0 ? obj.room.trim() : null;
  const credits =
    typeof obj.credits === "number" && Number.isFinite(obj.credits) && obj.credits >= 0
      ? obj.credits
      : null;

  if (
    !id ||
    !nrc ||
    !courseName ||
    !VALID_DAYS.has(dayOfWeek) ||
    !startTime ||
    !endTime ||
    !Number.isFinite(startMinutes) ||
    !Number.isFinite(endMinutes) ||
    endMinutes <= startMinutes
  ) {
    return null;
  }

  return {
    id,
    nrc,
    courseName,
    professor,
    dayOfWeek: dayOfWeek as ScheduleDayOfWeek,
    startTime,
    endTime,
    startMinutes,
    endMinutes,
    room,
    ...(credits !== null ? { credits } : {}),
  };
}

function sanitizeScheduleMeta(
  raw: unknown,
  fallbackBlocks: readonly ScheduleBlock[],
): ScheduleImportMeta | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const fileName = typeof obj.fileName === "string" ? obj.fileName.trim() : "";
  if (!fileName) {
    return null;
  }
  const importedAt =
    typeof obj.importedAt === "string" && obj.importedAt.trim().length > 0
      ? obj.importedAt.trim()
      : new Date().toISOString();
  const totalBlocks =
    typeof obj.totalBlocks === "number" && Number.isFinite(obj.totalBlocks)
      ? Math.max(0, Math.floor(obj.totalBlocks))
      : fallbackBlocks.length;
  const uniqueNrcs =
    typeof obj.uniqueNrcs === "number" && Number.isFinite(obj.uniqueNrcs)
      ? Math.max(0, Math.floor(obj.uniqueNrcs))
      : new Set(fallbackBlocks.map((b) => b.nrc)).size;
  const pageCount =
    typeof obj.pageCount === "number" && Number.isFinite(obj.pageCount)
      ? Math.max(0, Math.floor(obj.pageCount))
      : 0;

  return {
    fileName,
    importedAt,
    totalBlocks,
    uniqueNrcs,
    pageCount,
  };
}

function isIncomingNewer(incomingUpdatedAt: string, existingUpdatedAt: string): boolean {
  const incomingMs = Date.parse(incomingUpdatedAt);
  const existingMs = Date.parse(existingUpdatedAt);
  if (Number.isNaN(incomingMs)) {
    return false;
  }
  if (Number.isNaN(existingMs)) {
    return true;
  }
  return incomingMs >= existingMs;
}

export const scheduleRoutes = new Hono<WorkerHonoEnv>();

scheduleRoutes.get("/", requireStore, requireCanvasAuth, async (c) => {
  const store = c.get("store")!;
  const auth = c.get("canvasAuth");
  const user = await store.getUserById(auth.userId);
  if (!user) {
    return c.json({ synced: false, schedule: null });
  }

  const record = await store.getUserSchedule(auth.userId);
  if (!record) {
    return c.json({ synced: true, schedule: null });
  }

  return c.json({
    synced: true,
    schedule: {
      meta: record.meta,
      blocks: record.blocks,
      customBlocks: record.customBlocks ?? [],
      customization: record.customization ?? cloneDefaultScheduleCustomization(),
      updatedAt: record.updatedAt,
      deletedAt: record.deletedAt,
    },
  });
});

scheduleRoutes.put("/", requireStore, requireCanvasAuth, async (c) => {
  const store = c.get("store")!;
  const auth = c.get("canvasAuth");
  const nowIso = new Date(c.get("nowMs")).toISOString();

  const user = await store.getUserById(auth.userId);
  if (!user) {
    return c.json({ synced: false, error: "Remote sync is not enabled for this user." }, 403);
  }

  let body: Record<string, unknown>;
  try {
    body = (await c.req.json()) as Record<string, unknown>;
  } catch {
    return c.json({ error: "Invalid JSON body." }, 400);
  }

  const incomingUpdatedAt =
    typeof body.updatedAt === "string" && !Number.isNaN(Date.parse(body.updatedAt))
      ? body.updatedAt
      : nowIso;
  const incomingDeletedAt =
    typeof body.deletedAt === "string" && !Number.isNaN(Date.parse(body.deletedAt))
      ? body.deletedAt
      : null;

  if (body.customization !== undefined) {
    if (hasDisallowedImagePayload(body.customization)) {
      return c.json({ error: "Images or external URLs are not allowed in schedule customization." }, 400);
    }
    const serializedCustomization = JSON.stringify(body.customization);
    if (serializedCustomization.length > MAX_SCHEDULE_CUSTOMIZATION_BYTES) {
      return c.json({ error: "Schedule customization payload is too large." }, 400);
    }
  }

  if (body.customBlocks !== undefined) {
    if (!Array.isArray(body.customBlocks)) {
      return c.json({ error: "customBlocks must be an array." }, 400);
    }
    if (body.customBlocks.length > MAX_CUSTOM_SCHEDULE_BLOCKS) {
      return c.json({ error: "Too many custom schedule blocks." }, 400);
    }
    if (hasDisallowedImagePayload(body.customBlocks)) {
      return c.json({ error: "Images or external URLs are not allowed in custom blocks." }, 400);
    }
  }

  const rawBlocks = Array.isArray(body.blocks) ? body.blocks : [];
  const blocks: ScheduleBlock[] = [];
  for (const item of rawBlocks) {
    const clean = sanitizeScheduleBlock(item);
    if (clean) {
      blocks.push(clean);
    }
  }
  const meta = incomingDeletedAt ? null : sanitizeScheduleMeta(body.meta, blocks);
  const customBlocks = incomingDeletedAt ? [] : sanitizeCustomScheduleBlocks(body.customBlocks);
  const customization = incomingDeletedAt
    ? cloneDefaultScheduleCustomization()
    : sanitizeScheduleCustomization(body.customization);

  const hasCustomizationOrCustomBlocks =
    body.customization !== undefined || customBlocks.length > 0;

  if (!incomingDeletedAt && (!meta || blocks.length === 0) && !hasCustomizationOrCustomBlocks) {
    return c.json({ error: "A valid schedule meta and at least one block are required." }, 400);
  }

  const existing = await store.getUserSchedule(auth.userId);
  if (existing && !isIncomingNewer(incomingUpdatedAt, existing.updatedAt)) {
    return c.json({
      synced: true,
      applied: false,
      schedule: {
        meta: existing.meta,
        blocks: existing.blocks,
        customBlocks: existing.customBlocks ?? [],
        customization: existing.customization ?? cloneDefaultScheduleCustomization(),
        updatedAt: existing.updatedAt,
        deletedAt: existing.deletedAt,
      },
    });
  }

  const nextRecord = {
    userId: auth.userId,
    meta,
    blocks: incomingDeletedAt ? [] : blocks,
    customBlocks,
    customization,
    updatedAt: incomingUpdatedAt,
    deletedAt: incomingDeletedAt,
  };
  await store.upsertUserSchedule(nextRecord);

  return c.json({
    synced: true,
    applied: true,
    schedule: {
      meta: nextRecord.meta,
      blocks: nextRecord.blocks,
      customBlocks: nextRecord.customBlocks,
      customization: nextRecord.customization,
      updatedAt: nextRecord.updatedAt,
      deletedAt: nextRecord.deletedAt,
    },
  });
});

scheduleRoutes.delete("/", requireStore, requireCanvasAuth, async (c) => {
  const store = c.get("store")!;
  const auth = c.get("canvasAuth");
  const nowIso = new Date(c.get("nowMs")).toISOString();

  const user = await store.getUserById(auth.userId);
  if (!user) {
    return c.json({ synced: false, error: "Remote sync is not enabled for this user." }, 403);
  }

  const deletedAt = c.req.query("deletedAt");
  const effectiveTimestamp =
    deletedAt && !Number.isNaN(Date.parse(deletedAt)) ? deletedAt : nowIso;

  const existing = await store.getUserSchedule(auth.userId);
  if (existing && !isIncomingNewer(effectiveTimestamp, existing.updatedAt)) {
    return c.json({
      synced: true,
      applied: false,
      schedule: {
        meta: existing.meta,
        blocks: existing.blocks,
        customBlocks: existing.customBlocks ?? [],
        customization: existing.customization ?? cloneDefaultScheduleCustomization(),
        updatedAt: existing.updatedAt,
        deletedAt: existing.deletedAt,
      },
    });
  }

  const tombstone = {
    userId: auth.userId,
    meta: null,
    blocks: [],
    customBlocks: [],
    customization: cloneDefaultScheduleCustomization(),
    updatedAt: effectiveTimestamp,
    deletedAt: effectiveTimestamp,
  };
  await store.upsertUserSchedule(tombstone);

  return c.json({
    synced: true,
    applied: true,
    schedule: {
      meta: null,
      blocks: [],
      customBlocks: [],
      customization: tombstone.customization,
      updatedAt: tombstone.updatedAt,
      deletedAt: tombstone.deletedAt,
    },
  });
});

scheduleRoutes.all("/", methodNotAllowed);
