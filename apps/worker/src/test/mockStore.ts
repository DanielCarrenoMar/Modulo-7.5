import type { Phase3Store, StoredGradeState, StoredUserRecord } from "../db/repositories.ts";

export interface InMemoryPhase3Store extends Phase3Store {
  snapshot(): {
    users: StoredUserRecord[];
    gradeStatesByUser: Record<string, StoredGradeState[]>;
    sentRemindersByUser: Record<string, string[]>;
  };
}

export function createInMemoryPhase3Store(): InMemoryPhase3Store {
  const usersById: Record<string, StoredUserRecord> = {};
  const gradeStatesByUser: Record<string, StoredGradeState[]> = {};
  const sentRemindersByUser: Record<string, string[]> = {};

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
    snapshot() {
      return {
        users: Object.values(usersById),
        gradeStatesByUser: { ...gradeStatesByUser },
        sentRemindersByUser: { ...sentRemindersByUser },
      };
    },
  };
}
