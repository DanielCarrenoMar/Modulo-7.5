import {
  cloneDefaultScheduleCustomization,
  sanitizeCustomScheduleBlocks,
  sanitizeScheduleCustomization,
  type CustomScheduleBlock,
  type ScheduleBlock,
  type ScheduleCustomization,
  type ScheduleImportMeta,
} from "@modulo7/shared";
import { getMetaValue, getModulo7Db, saveMetaValue } from "../../lib/sync/db.ts";

const SCHEDULE_SYNC_META_KEY = "scheduleSyncState";

export interface ScheduleLocalSnapshot {
  meta: ScheduleImportMeta | null;
  blocks: ScheduleBlock[];
  customBlocks: CustomScheduleBlock[];
  customization: ScheduleCustomization;
  updatedAt: string | null;
  deletedAt: string | null;
  pendingSync: boolean;
}

interface StoredScheduleSyncState {
  meta: ScheduleImportMeta | null;
  customBlocks?: CustomScheduleBlock[];
  customization?: ScheduleCustomization;
  updatedAt: string | null;
  deletedAt: string | null;
  pendingSync: boolean;
}

export interface SaveScheduleLocalOptions {
  updatedAt?: string;
  pendingSync?: boolean;
  customBlocks?: readonly CustomScheduleBlock[];
  customization?: ScheduleCustomization;
}

export interface ClearScheduleLocalOptions {
  deletedAt?: string;
  pendingSync?: boolean;
}

function sortScheduleBlocks(blocks: readonly ScheduleBlock[]): ScheduleBlock[] {
  return [...blocks].sort(
    (a, b) =>
      a.dayOfWeek - b.dayOfWeek ||
      a.startMinutes - b.startMinutes ||
      a.courseName.localeCompare(b.courseName, "es"),
  );
}

function sortCustomBlocks(blocks: readonly CustomScheduleBlock[]): CustomScheduleBlock[] {
  return [...blocks].sort(
    (a, b) =>
      a.dayOfWeek - b.dayOfWeek ||
      a.startMinutes - b.startMinutes ||
      a.title.localeCompare(b.title, "es"),
  );
}

export async function getLocalScheduleSnapshot(): Promise<ScheduleLocalSnapshot> {
  const db = getModulo7Db();
  const [blocks, syncState] = await Promise.all([
    db.scheduleBlocks.toArray(),
    getMetaValue<StoredScheduleSyncState>(SCHEDULE_SYNC_META_KEY),
  ]);

  const isDeleted = Boolean(syncState?.deletedAt);
  const customBlocks = isDeleted
    ? []
    : sortCustomBlocks(sanitizeCustomScheduleBlocks(syncState?.customBlocks ?? []));
  const customization = isDeleted
    ? cloneDefaultScheduleCustomization()
    : sanitizeScheduleCustomization(syncState?.customization);

  return {
    meta: isDeleted ? null : (syncState?.meta ?? null),
    blocks: isDeleted ? [] : sortScheduleBlocks(blocks),
    customBlocks,
    customization,
    updatedAt: syncState?.updatedAt ?? null,
    deletedAt: syncState?.deletedAt ?? null,
    pendingSync: Boolean(syncState?.pendingSync),
  };
}

export async function saveLocalScheduleData(
  blocks: readonly ScheduleBlock[],
  meta: ScheduleImportMeta | null,
  options?: SaveScheduleLocalOptions,
): Promise<ScheduleLocalSnapshot> {
  const db = getModulo7Db();
  const updatedAt = options?.updatedAt ?? new Date().toISOString();
  const pendingSync = options?.pendingSync ?? false;

  let resolvedCustomBlocks: CustomScheduleBlock[] = [];
  let resolvedCustomization: ScheduleCustomization = cloneDefaultScheduleCustomization();

  await db.transaction("rw", db.scheduleBlocks, db.meta, async () => {
    const existingEntry = await db.meta.get(SCHEDULE_SYNC_META_KEY);
    const existingState = existingEntry?.value as StoredScheduleSyncState | undefined;

    resolvedCustomBlocks =
      options?.customBlocks !== undefined
        ? sortCustomBlocks(sanitizeCustomScheduleBlocks(options.customBlocks))
        : existingState?.deletedAt
          ? []
          : sortCustomBlocks(sanitizeCustomScheduleBlocks(existingState?.customBlocks ?? []));

    resolvedCustomization =
      options?.customization !== undefined
        ? sanitizeScheduleCustomization(options.customization)
        : existingState?.deletedAt
          ? cloneDefaultScheduleCustomization()
          : sanitizeScheduleCustomization(existingState?.customization);

    await db.scheduleBlocks.clear();
    if (blocks.length > 0) {
      await db.scheduleBlocks.bulkPut([...blocks]);
    }
    const nextState: StoredScheduleSyncState = {
      meta,
      customBlocks: resolvedCustomBlocks,
      customization: resolvedCustomization,
      updatedAt,
      deletedAt: null,
      pendingSync,
    };
    await db.meta.put({ key: SCHEDULE_SYNC_META_KEY, value: nextState });
  });

  return {
    meta,
    blocks: sortScheduleBlocks(blocks),
    customBlocks: resolvedCustomBlocks,
    customization: resolvedCustomization,
    updatedAt,
    deletedAt: null,
    pendingSync,
  };
}

export async function saveLocalCustomBlocks(
  customBlocks: readonly CustomScheduleBlock[],
  options?: { updatedAt?: string; pendingSync?: boolean },
): Promise<ScheduleLocalSnapshot> {
  const current = await getLocalScheduleSnapshot();
  return saveLocalScheduleData(current.blocks, current.meta, {
    customBlocks,
    customization: current.customization,
    updatedAt: options?.updatedAt,
    pendingSync: options?.pendingSync,
  });
}

export async function saveLocalScheduleCustomization(
  customization: ScheduleCustomization,
  options?: { updatedAt?: string; pendingSync?: boolean },
): Promise<ScheduleLocalSnapshot> {
  const current = await getLocalScheduleSnapshot();
  return saveLocalScheduleData(current.blocks, current.meta, {
    customBlocks: current.customBlocks,
    customization,
    updatedAt: options?.updatedAt,
    pendingSync: options?.pendingSync,
  });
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
      customBlocks: [],
      customization: cloneDefaultScheduleCustomization(),
      updatedAt: deletedAt,
      deletedAt,
      pendingSync,
    };
    await db.meta.put({ key: SCHEDULE_SYNC_META_KEY, value: nextState });
  });

  return {
    meta: null,
    blocks: [],
    customBlocks: [],
    customization: cloneDefaultScheduleCustomization(),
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
  saveCustomBlocks: saveLocalCustomBlocks,
  saveCustomization: saveLocalScheduleCustomization,
  clear: clearLocalScheduleData,
  markSynced: markLocalScheduleSynced,
};
