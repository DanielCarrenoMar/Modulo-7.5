import type { AppUpdateRecord } from "@modulo7/shared";
import type { WorkerStore, StoredGradeState, StoredUserRecord } from "../db/repositories.ts";

export interface InMemoryWorkerStore extends WorkerStore {
  setAppUpdates(updates: readonly AppUpdateRecord[]): void;
  snapshot(): {
    users: StoredUserRecord[];
    gradeStatesByUser: Record<string, StoredGradeState[]>;
    sentRemindersByUser: Record<string, string[]>;
    appUpdates: AppUpdateRecord[];
  };
}

export function createInMemoryWorkerStore(): InMemoryWorkerStore {
  const usersById: Record<string, StoredUserRecord> = {};
  const gradeStatesByUser: Record<string, StoredGradeState[]> = {};
  const sentRemindersByUser: Record<string, string[]> = {};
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
      Reflect.deleteProperty(gradeStatesByUser, userId);
      Reflect.deleteProperty(sentRemindersByUser, userId);
    },
    async getGradeStates(userId) {
      return [...(gradeStatesByUser[userId] ?? [])];
    },
    async upsertGradeStates(userId, states) {
      gradeStatesByUser[userId] = [...states];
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
    snapshot() {
      return {
        users: Object.values(usersById),
        gradeStatesByUser: { ...gradeStatesByUser },
        sentRemindersByUser: { ...sentRemindersByUser },
        appUpdates: [...appUpdates],
      };
    },
  };
}
