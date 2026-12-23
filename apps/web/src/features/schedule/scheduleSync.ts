import type {
  CustomScheduleBlock,
  ScheduleBlock,
  ScheduleCustomization,
  ScheduleImportMeta,
} from "@modulo7/shared";
import type { QueryClient } from "@tanstack/react-query";
import { getNavigatorOnline } from "../../lib/platform/connectivity.ts";
import { getStoredServerSyncEnabled } from "../../lib/ui/preferences/preferencesStore.ts";
import {
  remoteScheduleRepository,
  type RemoteScheduleRepository,
} from "./remoteScheduleRepository.ts";
import {
  localScheduleRepository,
  type ScheduleLocalSnapshot,
} from "./scheduleRepository.ts";

export const SCHEDULE_QUERY_KEY = ["schedule", "local"] as const;

const inFlightScheduleSyncByToken = new Map<string, Promise<ScheduleLocalSnapshot>>();

function parseTimestamp(value: string | null | undefined): number {
  if (!value) {
    return Number.NaN;
  }
  return Date.parse(value);
}

function isRemoteNewer(remoteUpdatedAt: string | null, localUpdatedAt: string | null): boolean {
  const remoteMs = parseTimestamp(remoteUpdatedAt);
  const localMs = parseTimestamp(localUpdatedAt);
  if (Number.isNaN(remoteMs)) {
    return false;
  }
  if (Number.isNaN(localMs)) {
    return true;
  }
  return remoteMs > localMs;
}

function hasSyncableScheduleData(snapshot: ScheduleLocalSnapshot): boolean {
  return Boolean(
    snapshot.meta ||
      snapshot.blocks.length > 0 ||
      snapshot.customBlocks.length > 0,
  );
}

function pushSnapshotInBackground(
  token: string,
  snapshot: ScheduleLocalSnapshot,
  remoteRepository: RemoteScheduleRepository,
): void {
  if (!snapshot.updatedAt) {
    return;
  }
  void remoteRepository
    .upsert(token, {
      meta: snapshot.meta,
      blocks: snapshot.blocks,
      customBlocks: snapshot.customBlocks,
      customization: snapshot.customization,
      updatedAt: snapshot.updatedAt,
      deletedAt: null,
    })
    .then(async (response) => {
      if (response.synced) {
        await localScheduleRepository.markSynced();
      }
    })
    .catch(() => {
      // Keep pendingSync=true so the next sync retries.
    });
}

export interface SaveScheduleOptimisticallyInput {
  blocks: readonly ScheduleBlock[];
  meta: ScheduleImportMeta;
  token: string;
  queryClient?: QueryClient;
  serverSyncEnabled?: boolean;
  remoteRepository?: RemoteScheduleRepository;
}

export async function saveScheduleOptimistically({
  blocks,
  meta,
  token,
  queryClient,
  serverSyncEnabled = getStoredServerSyncEnabled(),
  remoteRepository = remoteScheduleRepository,
}: SaveScheduleOptimisticallyInput): Promise<ScheduleLocalSnapshot> {
  const updatedAt = new Date().toISOString();
  const shouldSyncRemote = Boolean(serverSyncEnabled && token);
  const snapshot = await localScheduleRepository.save(blocks, meta, {
    updatedAt,
    pendingSync: shouldSyncRemote,
  });

  queryClient?.setQueryData<ScheduleLocalSnapshot>(SCHEDULE_QUERY_KEY, snapshot);

  if (shouldSyncRemote && getNavigatorOnline()) {
    pushSnapshotInBackground(token, snapshot, remoteRepository);
  }

  return snapshot;
}

export interface SaveCustomBlocksOptimisticallyInput {
  customBlocks: readonly CustomScheduleBlock[];
  token: string;
  queryClient?: QueryClient;
  serverSyncEnabled?: boolean;
  remoteRepository?: RemoteScheduleRepository;
}

export async function saveCustomBlocksOptimistically({
  customBlocks,
  token,
  queryClient,
  serverSyncEnabled = getStoredServerSyncEnabled(),
  remoteRepository = remoteScheduleRepository,
}: SaveCustomBlocksOptimisticallyInput): Promise<ScheduleLocalSnapshot> {
  const updatedAt = new Date().toISOString();
  const shouldSyncRemote = Boolean(serverSyncEnabled && token);
  const snapshot = await localScheduleRepository.saveCustomBlocks(customBlocks, {
    updatedAt,
    pendingSync: shouldSyncRemote,
  });

  queryClient?.setQueryData<ScheduleLocalSnapshot>(SCHEDULE_QUERY_KEY, snapshot);

  if (shouldSyncRemote && getNavigatorOnline()) {
    pushSnapshotInBackground(token, snapshot, remoteRepository);
  }

  return snapshot;
}

export interface SaveScheduleCustomizationOptimisticallyInput {
  customization: ScheduleCustomization;
  token: string;
  queryClient?: QueryClient;
  serverSyncEnabled?: boolean;
  remoteRepository?: RemoteScheduleRepository;
}

export async function saveScheduleCustomizationOptimistically({
  customization,
  token,
  queryClient,
  serverSyncEnabled = getStoredServerSyncEnabled(),
  remoteRepository = remoteScheduleRepository,
}: SaveScheduleCustomizationOptimisticallyInput): Promise<ScheduleLocalSnapshot> {
  const updatedAt = new Date().toISOString();
  const shouldSyncRemote = Boolean(serverSyncEnabled && token);

  queryClient?.setQueryData<ScheduleLocalSnapshot>(SCHEDULE_QUERY_KEY, (prev) =>
    prev ? { ...prev, customization, updatedAt, pendingSync: shouldSyncRemote } : prev,
  );

  const snapshot = await localScheduleRepository.saveCustomization(customization, {
    updatedAt,
    pendingSync: shouldSyncRemote,
  });

  queryClient?.setQueryData<ScheduleLocalSnapshot>(SCHEDULE_QUERY_KEY, (prev) => {
    if (prev?.updatedAt && isRemoteNewer(prev.updatedAt, snapshot.updatedAt)) {
      return prev;
    }
    return snapshot;
  });

  if (shouldSyncRemote && getNavigatorOnline()) {
    pushSnapshotInBackground(token, snapshot, remoteRepository);
  }

  return snapshot;
}

export interface ClearScheduleOptimisticallyInput {
  token: string;
  queryClient?: QueryClient;
  serverSyncEnabled?: boolean;
  remoteRepository?: RemoteScheduleRepository;
}

export async function clearScheduleOptimistically({
  token,
  queryClient,
  serverSyncEnabled = getStoredServerSyncEnabled(),
  remoteRepository = remoteScheduleRepository,
}: ClearScheduleOptimisticallyInput): Promise<ScheduleLocalSnapshot> {
  const deletedAt = new Date().toISOString();
  const shouldSyncRemote = Boolean(serverSyncEnabled && token);
  const snapshot = await localScheduleRepository.clear({
    deletedAt,
    pendingSync: shouldSyncRemote,
  });

  queryClient?.setQueryData<ScheduleLocalSnapshot>(SCHEDULE_QUERY_KEY, snapshot);

  if (shouldSyncRemote && getNavigatorOnline()) {
    void remoteRepository
      .remove(token, deletedAt)
      .then(async (response) => {
        if (response.synced) {
          await localScheduleRepository.markSynced();
        }
      })
      .catch(() => {
        // Keep pendingSync=true so the next sync retries.
      });
  }

  return snapshot;
}

export interface SyncScheduleOptions {
  remoteRepository?: RemoteScheduleRepository;
  serverSyncEnabled?: boolean;
}

export async function syncScheduleWithWorker(
  token: string,
  options?: SyncScheduleOptions,
): Promise<ScheduleLocalSnapshot> {
  const canDedupe = !options?.remoteRepository && options?.serverSyncEnabled === undefined;
  if (canDedupe) {
    const existing = inFlightScheduleSyncByToken.get(token);
    if (existing) {
      return existing;
    }
  }

  const run = async (): Promise<ScheduleLocalSnapshot> => {
    const localSnapshot = await localScheduleRepository.getSnapshot();
    const serverSyncEnabled = options?.serverSyncEnabled ?? getStoredServerSyncEnabled();
    if (!serverSyncEnabled || !token || !getNavigatorOnline()) {
      return localSnapshot;
    }

    const remoteRepository = options?.remoteRepository ?? remoteScheduleRepository;
    try {
      // 1. Push pending local edits or deletions first.
      if (localSnapshot.pendingSync) {
        if (localSnapshot.deletedAt) {
          const response = await remoteRepository.remove(token, localSnapshot.deletedAt);
          if (response.synced) {
            await localScheduleRepository.markSynced();
            return { ...localSnapshot, pendingSync: false };
          }
        } else if (localSnapshot.updatedAt) {
          const response = await remoteRepository.upsert(token, {
            meta: localSnapshot.meta,
            blocks: localSnapshot.blocks,
            customBlocks: localSnapshot.customBlocks,
            customization: localSnapshot.customization,
            updatedAt: localSnapshot.updatedAt,
            deletedAt: null,
          });
          if (response.synced) {
            await localScheduleRepository.markSynced();
            return { ...localSnapshot, pendingSync: false };
          }
        }
      }

      // 2. Pull remote schedule and reconcile last-write-wins.
      const remote = await remoteRepository.getSnapshot(token);
      if (!remote.synced) {
        return localSnapshot;
      }

      const remoteSchedule = remote.schedule;
      if (!remoteSchedule) {
        // Remote is empty: push local schedule if present and not deleted.
        if (hasSyncableScheduleData(localSnapshot) && !localSnapshot.deletedAt) {
          const updatedAt = localSnapshot.updatedAt ?? new Date().toISOString();
          await remoteRepository.upsert(token, {
            meta: localSnapshot.meta,
            blocks: localSnapshot.blocks,
            customBlocks: localSnapshot.customBlocks,
            customization: localSnapshot.customization,
            updatedAt,
            deletedAt: null,
          });
          await localScheduleRepository.markSynced();
          return { ...localSnapshot, updatedAt, pendingSync: false };
        }
        return localSnapshot;
      }

      if (isRemoteNewer(remoteSchedule.updatedAt, localSnapshot.updatedAt)) {
        if (remoteSchedule.deletedAt) {
          return localScheduleRepository.clear({
            deletedAt: remoteSchedule.deletedAt,
            pendingSync: false,
          });
        }
        return localScheduleRepository.save(
          remoteSchedule.blocks,
          remoteSchedule.meta,
          {
            customBlocks: remoteSchedule.customBlocks ?? [],
            customization: remoteSchedule.customization,
            updatedAt: remoteSchedule.updatedAt,
            pendingSync: false,
          },
        );
      } else if (
        localSnapshot.updatedAt &&
        isRemoteNewer(localSnapshot.updatedAt, remoteSchedule.updatedAt)
      ) {
        if (localSnapshot.deletedAt) {
          await remoteRepository.remove(token, localSnapshot.deletedAt);
        } else {
          await remoteRepository.upsert(token, {
            meta: localSnapshot.meta,
            blocks: localSnapshot.blocks,
            customBlocks: localSnapshot.customBlocks,
            customization: localSnapshot.customization,
            updatedAt: localSnapshot.updatedAt,
            deletedAt: null,
          });
        }
        await localScheduleRepository.markSynced();
        return { ...localSnapshot, pendingSync: false };
      }

      return localSnapshot;
    } catch {
      return localSnapshot;
    }
  };

  const promise = run();
  if (canDedupe) {
    const tracked = promise.finally(() => {
      inFlightScheduleSyncByToken.delete(token);
    });
    inFlightScheduleSyncByToken.set(token, tracked);
    return tracked;
  }
  return promise;
}
