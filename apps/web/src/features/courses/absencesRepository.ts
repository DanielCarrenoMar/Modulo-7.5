import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getStoredPat } from "../../lib/auth/canvasSession.ts";
import { getNavigatorOnline } from "../../lib/platform/connectivity.ts";
import {
  getGlobalStateFromWorker,
  updateGlobalStateOnWorker,
  type RemoteCourseAbsenceEntry,
} from "../../lib/platform/pushApi.ts";
import { getModulo7Db, type StoredCourseAbsence } from "../../lib/sync/db.ts";
import { getStoredServerSyncEnabled } from "../../lib/ui/preferences/preferencesStore.ts";

export function courseAbsenceQueryKey(courseId: number) {
  return ["course-absence", courseId] as const;
}

export async function getCourseAbsence(courseId: number): Promise<StoredCourseAbsence> {
  const db = getModulo7Db();
  const existing = await db.courseAbsences.get(courseId);
  if (existing) {
    return {
      courseId: existing.courseId,
      count: Math.max(0, Math.floor(existing.count)),
      updatedAt: existing.updatedAt,
    };
  }
  return {
    courseId,
    count: 0,
    updatedAt: new Date(0).toISOString(),
  };
}

export async function getAllCourseAbsences(): Promise<StoredCourseAbsence[]> {
  const db = getModulo7Db();
  const rows = await db.courseAbsences.toArray();
  return rows.map((row) => ({
    courseId: row.courseId,
    count: Math.max(0, Math.floor(row.count)),
    updatedAt: row.updatedAt,
  }));
}

export async function setCourseAbsenceCount(
  courseId: number,
  nextCount: number,
): Promise<StoredCourseAbsence> {
  const db = getModulo7Db();
  const record: StoredCourseAbsence = {
    courseId,
    count: Math.max(0, Math.floor(nextCount)),
    updatedAt: new Date().toISOString(),
  };
  await db.courseAbsences.put(record);
  return record;
}

export async function adjustCourseAbsenceCount(
  courseId: number,
  delta: number,
): Promise<StoredCourseAbsence> {
  const db = getModulo7Db();
  return db.transaction("rw", db.courseAbsences, async () => {
    const existing = await db.courseAbsences.get(courseId);
    const currentCount = existing ? Math.max(0, Math.floor(existing.count)) : 0;
    const record: StoredCourseAbsence = {
      courseId,
      count: Math.max(0, currentCount + Math.trunc(delta)),
      updatedAt: new Date().toISOString(),
    };
    await db.courseAbsences.put(record);
    return record;
  });
}

function toTimestampMs(iso: string): number {
  const parsed = Date.parse(iso);
  return Number.isNaN(parsed) ? 0 : parsed;
}

/**
 * Merges local IndexedDB course absences with remote global-state using per-course
 * last-write-wins (`updatedAt`). No-ops when remote sync is disabled or offline.
 */
export async function syncCourseAbsencesWithWorker(
  token?: string,
): Promise<Record<string, RemoteCourseAbsenceEntry> | null> {
  const activeToken = (token ?? getStoredPat() ?? "").trim();
  if (!activeToken || !getStoredServerSyncEnabled() || !getNavigatorOnline()) {
    return null;
  }

  try {
    const [localRows, remoteResponse] = await Promise.all([
      getAllCourseAbsences(),
      getGlobalStateFromWorker(activeToken),
    ]);
    if (!remoteResponse.synced) {
      return null;
    }

    const remoteMap = remoteResponse.state?.courseAbsences ?? {};
    const merged: Record<string, RemoteCourseAbsenceEntry> = {};
    const db = getModulo7Db();
    let needsRemotePush = false;
    const localUpdates: StoredCourseAbsence[] = [];

    const allKeys = new Set<string>([
      ...Object.keys(remoteMap),
      ...localRows.map((row) => String(row.courseId)),
    ]);

    const localByKey = new Map<string, StoredCourseAbsence>();
    for (const row of localRows) {
      localByKey.set(String(row.courseId), row);
    }

    for (const key of allKeys) {
      const courseId = Number(key);
      if (!Number.isInteger(courseId) || courseId <= 0) {
        continue;
      }
      const local = localByKey.get(key);
      const remote = remoteMap[key];

      if (local && !remote) {
        merged[key] = { count: local.count, updatedAt: local.updatedAt };
        needsRemotePush = true;
      } else if (!local && remote) {
        const cleanCount = Math.max(0, Math.floor(remote.count));
        merged[key] = { count: cleanCount, updatedAt: remote.updatedAt };
        localUpdates.push({ courseId, count: cleanCount, updatedAt: remote.updatedAt });
      } else if (local && remote) {
        const localMs = toTimestampMs(local.updatedAt);
        const remoteMs = toTimestampMs(remote.updatedAt);
        if (localMs > remoteMs) {
          merged[key] = { count: local.count, updatedAt: local.updatedAt };
          needsRemotePush = true;
        } else if (remoteMs > localMs) {
          const cleanCount = Math.max(0, Math.floor(remote.count));
          merged[key] = { count: cleanCount, updatedAt: remote.updatedAt };
          localUpdates.push({ courseId, count: cleanCount, updatedAt: remote.updatedAt });
        } else {
          merged[key] = { count: local.count, updatedAt: local.updatedAt };
        }
      }
    }

    if (localUpdates.length > 0) {
      await db.courseAbsences.bulkPut(localUpdates);
    }

    if (needsRemotePush) {
      await updateGlobalStateOnWorker(activeToken, {
        courseAbsences: merged,
      });
    }

    return merged;
  } catch {
    return null;
  }
}

export async function pushCourseAbsencesIfEnabled(token?: string): Promise<void> {
  const activeToken = (token ?? getStoredPat() ?? "").trim();
  if (!activeToken || !getStoredServerSyncEnabled() || !getNavigatorOnline()) {
    return;
  }
  try {
    const localRows = await getAllCourseAbsences();
    const courseAbsences: Record<string, RemoteCourseAbsenceEntry> = {};
    for (const row of localRows) {
      courseAbsences[String(row.courseId)] = {
        count: row.count,
        updatedAt: row.updatedAt,
      };
    }
    await updateGlobalStateOnWorker(activeToken, { courseAbsences });
  } catch {
    // Local persistence succeeded; next sync will reconcile with remote.
  }
}

export function useCourseAbsence(courseId: number, options?: { enabled?: boolean }) {
  return useQuery<StoredCourseAbsence>({
    queryKey: courseAbsenceQueryKey(courseId),
    queryFn: () => getCourseAbsence(courseId),
    enabled: (options?.enabled ?? true) && Number.isFinite(courseId) && courseId > 0,
    staleTime: Number.POSITIVE_INFINITY,
  });
}

export function useAdjustCourseAbsenceMutation(courseId: number) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (delta: number) => {
      const record = await adjustCourseAbsenceCount(courseId, delta);
      void pushCourseAbsencesIfEnabled();
      return record;
    },
    onMutate: async (delta: number) => {
      const key = courseAbsenceQueryKey(courseId);
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<StoredCourseAbsence>(key);
      const currentCount = previous?.count ?? 0;
      const optimistic: StoredCourseAbsence = {
        courseId,
        count: Math.max(0, currentCount + Math.trunc(delta)),
        updatedAt: new Date().toISOString(),
      };
      queryClient.setQueryData(key, optimistic);
      return { previous };
    },
    onError: (_err, _delta, context) => {
      if (context?.previous) {
        queryClient.setQueryData(courseAbsenceQueryKey(courseId), context.previous);
      }
    },
    onSuccess: (record) => {
      queryClient.setQueryData(courseAbsenceQueryKey(courseId), record);
    },
  });
}
