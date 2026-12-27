import {
  mergeCustomCalendarEvents,
  type AppUpdateRecord,
  type CustomCalendarEvent,
} from "@modulo7/shared";
import type {
  ActiveTokenHashEntry,
  ConcurrentMetricRecord,
  PresenceGranularity,
  WorkerStore,
  StoredAssignmentState,
  StoredFileState,
  StoredGradeState,
  StoredUserRecord,
  StoredUserScheduleRecord,
} from "../db/repositories.ts";

export interface InMemoryWorkerStore extends WorkerStore {
  setAppUpdates(updates: readonly AppUpdateRecord[]): void;
  snapshot(): {
    users: StoredUserRecord[];
    calendarEventsByUser: Record<string, CustomCalendarEvent[]>;
    deletedCanvasEventUidsByUser: Record<string, string[]>;
    gradeStatesByUser: Record<string, StoredGradeState[]>;
    assignmentStatesByUser: Record<string, StoredAssignmentState[]>;
    fileStatesByUser: Record<string, StoredFileState[]>;
    sentRemindersByUser: Record<string, string[]>;
    schedulesByUser: Record<string, StoredUserScheduleRecord>;
    appUpdates: AppUpdateRecord[];
    activeTokenHashes: ActiveTokenHashEntry[];
    concurrentMetrics: ConcurrentMetricRecord[];
  };
}

export function createInMemoryWorkerStore(): InMemoryWorkerStore {
  const usersById: Record<string, StoredUserRecord> = {};
  const calendarEventsByUser: Record<string, CustomCalendarEvent[]> = {};
  const deletedCanvasEventUidsByUser: Record<string, string[]> = {};
  const gradeStatesByUser: Record<string, StoredGradeState[]> = {};
  const assignmentStatesByUser: Record<string, StoredAssignmentState[]> = {};
  const fileStatesByUser: Record<string, StoredFileState[]> = {};
  const sentRemindersByUser: Record<string, string[]> = {};
  const schedulesByUser: Record<string, StoredUserScheduleRecord> = {};
  const activeTokenHashMap = new Map<string, ActiveTokenHashEntry>();
  const concurrentMetricMap = new Map<string, ConcurrentMetricRecord>();
  let appUpdates: AppUpdateRecord[] = [];

  return {
    async getUserById(userId) {
      return usersById[userId] ?? null;
    },
    async getUserByFeedToken(feedToken) {
      return Object.values(usersById).find((record) => record.feedToken === feedToken) ?? null;
    },
    async listActiveUsers() {
      return Object.values(usersById);
    },
    async getRegisteredUserIds(userIds) {
      const registered = new Set<string>();
      for (const rawId of userIds) {
        const id = rawId.trim();
        if (id.length > 0 && usersById[id]) {
          registered.add(id);
        }
      }
      return registered;
    },
    async upsertUser(record) {
      usersById[record.userId] = record;
    },
    async deleteUser(userId) {
      Reflect.deleteProperty(usersById, userId);
      Reflect.deleteProperty(calendarEventsByUser, userId);
      Reflect.deleteProperty(deletedCanvasEventUidsByUser, userId);
      Reflect.deleteProperty(gradeStatesByUser, userId);
      Reflect.deleteProperty(assignmentStatesByUser, userId);
      Reflect.deleteProperty(fileStatesByUser, userId);
      Reflect.deleteProperty(sentRemindersByUser, userId);
      Reflect.deleteProperty(schedulesByUser, userId);
    },
    async getCalendarEvents(userId) {
      return [...(calendarEventsByUser[userId] ?? [])];
    },
    async upsertCalendarEvents(userId, events, fallbackUpdatedAt) {
      const normalized = events.map((event) => ({
        ...event,
        updatedAt: event.updatedAt ?? fallbackUpdatedAt,
        deletedAt: event.deletedAt ?? null,
      }));
      calendarEventsByUser[userId] = mergeCustomCalendarEvents(
        calendarEventsByUser[userId] ?? [],
        normalized,
      );
    },
    async softDeleteCalendarEvent(userId, eventId, deletedAt) {
      const existing = calendarEventsByUser[userId] ?? [];
      calendarEventsByUser[userId] = existing.map((event) =>
        event.id === eventId ? { ...event, deletedAt, updatedAt: deletedAt } : event,
      );
    },
    async clearCalendarEventsData(userId) {
      Reflect.deleteProperty(calendarEventsByUser, userId);
      Reflect.deleteProperty(deletedCanvasEventUidsByUser, userId);
    },
    async getDeletedCanvasEventUids(userId) {
      return [...(deletedCanvasEventUidsByUser[userId] ?? [])];
    },
    async addDeletedCanvasEventUids(userId, uids) {
      const existing = new Set(deletedCanvasEventUidsByUser[userId] ?? []);
      for (const uid of uids) {
        if (typeof uid === "string" && uid.trim().length > 0) {
          existing.add(uid);
        }
      }
      deletedCanvasEventUidsByUser[userId] = Array.from(existing);
    },
    async getGradeStates(userId) {
      return [...(gradeStatesByUser[userId] ?? [])];
    },
    async upsertGradeStates(userId, states) {
      gradeStatesByUser[userId] = [...states];
    },
    async clearGradeStates(userId) {
      Reflect.deleteProperty(gradeStatesByUser, userId);
    },
    async getFileStates(userId) {
      return [...(fileStatesByUser[userId] ?? [])];
    },
    async upsertFileStates(userId, states) {
      fileStatesByUser[userId] = [...states];
    },
    async clearFileStates(userId) {
      Reflect.deleteProperty(fileStatesByUser, userId);
    },
    async getAssignmentStates(userId) {
      return [...(assignmentStatesByUser[userId] ?? [])];
    },
    async upsertAssignmentStates(userId, states) {
      assignmentStatesByUser[userId] = [...states];
    },
    async clearAssignmentStates(userId) {
      Reflect.deleteProperty(assignmentStatesByUser, userId);
    },
    async getSentReminderKeys(userId) {
      return [...(sentRemindersByUser[userId] ?? [])];
    },
    async markRemindersSent(userId, reminderKeys) {
      const existing = sentRemindersByUser[userId] ?? [];
      const seen: Record<string, true> = {};
      const merged: string[] = [];
      for (const key of [...existing, ...reminderKeys]) {
        if (!seen[key]) {
          seen[key] = true;
          merged.push(key);
        }
      }
      sentRemindersByUser[userId] = merged;
    },
    async listAppUpdates(limit = 20) {
      const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
      return [...appUpdates]
        .sort((left, right) => {
          const timeDiff = Date.parse(right.publishedAt) - Date.parse(left.publishedAt);
          if (!Number.isNaN(timeDiff) && timeDiff !== 0) {
            return timeDiff;
          }
          return right.id - left.id;
        })
        .slice(0, safeLimit);
    },
    setAppUpdates(updates) {
      appUpdates = [...updates];
    },
    async getUserSchedule(userId) {
      const entry = schedulesByUser[userId];
      if (!entry) {
        return null;
      }
      return {
        ...entry,
        meta: entry.meta ? { ...entry.meta } : null,
        blocks: [...entry.blocks],
        customBlocks: entry.customBlocks ? entry.customBlocks.map((b) => ({ ...b })) : [],
        customization: entry.customization
          ? {
              ...entry.customization,
              fieldVisibility: { ...entry.customization.fieldVisibility },
            }
          : undefined,
      };
    },
    async upsertUserSchedule(record) {
      schedulesByUser[record.userId] = {
        ...record,
        meta: record.meta ? { ...record.meta } : null,
        blocks: [...record.blocks],
        customBlocks: record.customBlocks ? record.customBlocks.map((b) => ({ ...b })) : [],
        customization: record.customization
          ? {
              ...record.customization,
              fieldVisibility: { ...record.customization.fieldVisibility },
            }
          : undefined,
      };
    },
    async deleteUserSchedule(userId) {
      Reflect.deleteProperty(schedulesByUser, userId);
    },
    async recordActiveTokenHashes(entries) {
      for (const entry of entries) {
        const key = `${entry.granularity}:${entry.bucketStart}:${entry.tokenHash}`;
        if (!activeTokenHashMap.has(key)) {
          activeTokenHashMap.set(key, { ...entry });
        }
      }
    },
    async flushClosedPresenceBuckets(granularity: PresenceGranularity, currentBucketStart: number) {
      const countsByBucket = new Map<number, number>();
      const keysToDelete: string[] = [];

      for (const [key, entry] of activeTokenHashMap.entries()) {
        if (entry.granularity === granularity && entry.bucketStart < currentBucketStart) {
          countsByBucket.set(entry.bucketStart, (countsByBucket.get(entry.bucketStart) ?? 0) + 1);
          keysToDelete.push(key);
        }
      }

      for (const [bucketStart, count] of countsByBucket.entries()) {
        const metricKey = `${granularity}:${bucketStart}`;
        const existing = concurrentMetricMap.get(metricKey);
        concurrentMetricMap.set(metricKey, {
          granularity,
          bucketStart,
          uniqueTokens: existing ? Math.max(existing.uniqueTokens, count) : count,
        });
      }

      for (const key of keysToDelete) {
        activeTokenHashMap.delete(key);
      }
    },
    snapshot() {
      return {
        users: Object.values(usersById),
        calendarEventsByUser: { ...calendarEventsByUser },
        deletedCanvasEventUidsByUser: { ...deletedCanvasEventUidsByUser },
        gradeStatesByUser: { ...gradeStatesByUser },
        assignmentStatesByUser: { ...assignmentStatesByUser },
        fileStatesByUser: { ...fileStatesByUser },
        sentRemindersByUser: { ...sentRemindersByUser },
        schedulesByUser: { ...schedulesByUser },
        appUpdates: [...appUpdates],
        activeTokenHashes: Array.from(activeTokenHashMap.values()),
        concurrentMetrics: Array.from(concurrentMetricMap.values()),
      };
    },
  };
}
