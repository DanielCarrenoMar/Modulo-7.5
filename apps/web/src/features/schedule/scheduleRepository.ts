import type { ScheduleBlock, ScheduleImportMeta } from "@modulo7/shared";
import { getMetaValue, getModulo7Db, saveMetaValue } from "../../lib/sync/db.ts";

const SCHEDULE_SYNC_META_KEY = "scheduleSyncState";

export interface ScheduleLocalSnapshot {
  meta: ScheduleImportMeta | null;
  blocks: ScheduleBlock[];
  updatedAt: string | null;
  deletedAt: string | null;
  pendingSync: boolean;
}

interface StoredScheduleSyncState {
  meta: ScheduleImportMeta | null;
  updatedAt: string | null;
  deletedAt: string | null;
  pendingSync: boolean;
}

export interface SaveScheduleLocalOptions {
  updatedAt?: string;
  pendingSync?: boolean;
}

export interface ClearScheduleLocalOptions {
  deletedAt?: string;
  pendingSync?: boolean;
}

export async function getLocalScheduleSnapshot(): Promise<ScheduleLocalSnapshot> {
  const db = getModulo7Db();
  const [blocks, syncState] = await Promise.all([
    db.scheduleBlocks.toArray(),
    getMetaValue<StoredScheduleSyncState>(SCHEDULE_SYNC_META_KEY),
  ]);

  blocks.sort(
    (a, b) =>
      a.dayOfWeek - b.dayOfWeek ||
      a.startMinutes - b.startMinutes ||
      a.courseName.localeCompare(b.courseName, "es"),
  );

  return {
    meta: syncState?.deletedAt ? null : (syncState?.meta ?? null),
    blocks: syncState?.deletedAt ? [] : blocks,
    updatedAt: syncState?.updatedAt ?? null,
    deletedAt: syncState?.deletedAt ?? null,
    pendingSync: Boolean(syncState?.pendingSync),
  };
}

export async function saveLocalScheduleData(
  blocks: readonly ScheduleBlock[],
  meta: ScheduleImportMeta,
  options?: SaveScheduleLocalOptions,
): Promise<ScheduleLocalSnapshot> {
  const db = getModulo7Db();
  const updatedAt = options?.updatedAt ?? new Date().toISOString();
  const pendingSync = options?.pendingSync ?? false;

  await db.transaction("rw", db.scheduleBlocks, db.meta, async () => {
    await db.scheduleBlocks.clear();
    if (blocks.length > 0) {
      await db.scheduleBlocks.bulkPut([...blocks]);
    }
    const nextState: StoredScheduleSyncState = {
      meta,
      updatedAt,
      deletedAt: null,
      pendingSync,
    };
    await db.meta.put({ key: SCHEDULE_SYNC_META_KEY, value: nextState });
  });

  return {
    meta,
    blocks: [...blocks].sort(
      (a, b) =>
        a.dayOfWeek - b.dayOfWeek ||
        a.startMinutes - b.startMinutes ||
        a.courseName.localeCompare(b.courseName, "es"),
    ),
    updatedAt,
    deletedAt: null,
    pendingSync,
  };
}

export async function clearLocalScheduleData(
  options?: ClearScheduleLocalOptions,
): Promise<ScheduleLocalSnapshot> {
  const db = getModulo7Db();
  const deletedAt = options?.deletedAt ?? new Date().toISOString();
  const pendingSync = options?.pendingSync ?? false;

  await db.transaction("rw", db.scheduleBlocks, db.meta, async () => {
    await db.scheduleBlocks.clear();
    const nextState: StoredScheduleSyncState = {
      meta: null,
      updatedAt: deletedAt,
      deletedAt,
      pendingSync,
    };
    await db.meta.put({ key: SCHEDULE_SYNC_META_KEY, value: nextState });
  });

  return {
    meta: null,
    blocks: [],
    updatedAt: deletedAt,
    deletedAt,
    pendingSync,
  };
}

export async function markLocalScheduleSynced(): Promise<void> {
  const current = await getMetaValue<StoredScheduleSyncState>(SCHEDULE_SYNC_META_KEY);
  if (!current || !current.pendingSync) {
    return;
  }
  await saveMetaValue(SCHEDULE_SYNC_META_KEY, {
    ...current,
    pendingSync: false,
  });
}

export const localScheduleRepository = {
  getSnapshot: getLocalScheduleSnapshot,
  save: saveLocalScheduleData,
  clear: clearLocalScheduleData,
  markSynced: markLocalScheduleSynced,
};
