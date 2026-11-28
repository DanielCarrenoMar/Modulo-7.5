import type {
  LocalAiEvaluation,
  PushPreferences,
  WebPushSubscriptionPayload,
} from "@modulo7/shared";

export interface StoredGradeState {
  userId: string;
  assignmentId: number;
  courseId: number;
  score: number | null;
  gradedAt: string | null;
  stateHash: string;
  updatedAt: string;
}

export interface StoredUserRecord {
  userId: string;
  encryptedPat: string;
  subscription: WebPushSubscriptionPayload | null;
  preferences: PushPreferences;
  feedToken: string | null;
  courseColors: Record<number, string>;
  aiEvaluations: LocalAiEvaluation[];
  deletedEventUids: string[];
  updatedAt: string;
}

export interface Phase3Store {
  getUserById(userId: string): Promise<StoredUserRecord | null>;
  getUserByFeedToken(feedToken: string): Promise<StoredUserRecord | null>;
  listActiveUsers(): Promise<StoredUserRecord[]>;
  upsertUser(record: StoredUserRecord): Promise<void>;
  deleteUser(userId: string): Promise<void>;
  getGradeStates(userId: string): Promise<StoredGradeState[]>;
  upsertGradeStates(userId: string, states: readonly StoredGradeState[]): Promise<void>;
  getSentReminderKeys(userId: string): Promise<string[]>;
  markRemindersSent(userId: string, reminderKeys: readonly string[]): Promise<void>;
}

export function createD1Phase3Store(_db: D1Database): Phase3Store {
  throw Error("Not implemented");
}
