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

interface D1UserRow {
  user_id: string;
  encrypted_pat: string;
  subscription_json: string | null;
  preferences_json: string;
  feed_token: string | null;
  course_colors_json: string;
  ai_evaluations_json: string;
  deleted_event_uids_json: string;
  updated_at: string;
}

interface D1GradeStateRow {
  user_id: string;
  assignment_id: number;
  course_id: number;
  score: number | null;
  graded_at: string | null;
  state_hash: string;
  updated_at: string;
}

interface D1ReminderRow {
  reminder_key: string;
}

function mapUserRow(row: D1UserRow): StoredUserRecord {
  return {
    userId: row.user_id,
    encryptedPat: row.encrypted_pat,
    subscription: row.subscription_json
      ? (JSON.parse(row.subscription_json) as WebPushSubscriptionPayload)
      : null,
    preferences: JSON.parse(row.preferences_json) as PushPreferences,
    feedToken: row.feed_token,
    courseColors: JSON.parse(row.course_colors_json) as Record<number, string>,
    aiEvaluations: JSON.parse(row.ai_evaluations_json) as LocalAiEvaluation[],
    deletedEventUids: JSON.parse(row.deleted_event_uids_json) as string[],
    updatedAt: row.updated_at,
  };
}

export function createD1Phase3Store(db: D1Database): Phase3Store {
  return {
    async getUserById(userId) {
      const row = await db
        .prepare("SELECT * FROM users WHERE user_id = ? LIMIT 1")
        .bind(userId)
        .first<D1UserRow>();
      return row ? mapUserRow(row) : null;
    },
    async getUserByFeedToken(feedToken) {
      const row = await db
        .prepare("SELECT * FROM users WHERE feed_token = ? LIMIT 1")
        .bind(feedToken)
        .first<D1UserRow>();
      return row ? mapUserRow(row) : null;
    },
    async listActiveUsers() {
      const result = await db.prepare("SELECT * FROM users").all<D1UserRow>();
      return result.results.map(mapUserRow);
    },
    async upsertUser(record) {
      await db
        .prepare(
          `INSERT INTO users (
            user_id, encrypted_pat, subscription_json, preferences_json,
            feed_token, course_colors_json, ai_evaluations_json, deleted_event_uids_json, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(user_id) DO UPDATE SET
            encrypted_pat = excluded.encrypted_pat,
            subscription_json = excluded.subscription_json,
            preferences_json = excluded.preferences_json,
            feed_token = excluded.feed_token,
            course_colors_json = excluded.course_colors_json,
            ai_evaluations_json = excluded.ai_evaluations_json,
            deleted_event_uids_json = excluded.deleted_event_uids_json,
            updated_at = excluded.updated_at`,
        )
        .bind(
          record.userId,
          record.encryptedPat,
          record.subscription ? JSON.stringify(record.subscription) : null,
          JSON.stringify(record.preferences),
          record.feedToken,
          JSON.stringify(record.courseColors),
          JSON.stringify(record.aiEvaluations),
          JSON.stringify(record.deletedEventUids),
          record.updatedAt,
        )
        .run();
    },
    async deleteUser(userId) {
      await db.batch([
        db.prepare("DELETE FROM sent_reminders WHERE user_id = ?").bind(userId),
        db.prepare("DELETE FROM grade_states WHERE user_id = ?").bind(userId),
        db.prepare("DELETE FROM users WHERE user_id = ?").bind(userId),
      ]);
    },
    async getGradeStates(userId) {
      const result = await db
        .prepare("SELECT * FROM grade_states WHERE user_id = ?")
        .bind(userId)
        .all<D1GradeStateRow>();
      return result.results.map((row) => ({
        userId: row.user_id,
        assignmentId: row.assignment_id,
        courseId: row.course_id,
        score: row.score,
        gradedAt: row.graded_at,
        stateHash: row.state_hash,
        updatedAt: row.updated_at,
      }));
    },
    async upsertGradeStates(userId, states) {
      if (states.length === 0) {
        return;
      }
      const statements = states.map((state) =>
        db
          .prepare(
            `INSERT INTO grade_states (
              user_id, assignment_id, course_id, score, graded_at, state_hash, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(user_id, assignment_id) DO UPDATE SET
              course_id = excluded.course_id,
              score = excluded.score,
              graded_at = excluded.graded_at,
              state_hash = excluded.state_hash,
              updated_at = excluded.updated_at`,
          )
          .bind(
            userId,
            state.assignmentId,
            state.courseId,
            state.score,
            state.gradedAt,
            state.stateHash,
            state.updatedAt,
          ),
      );
      await db.batch(statements);
    },
    async getSentReminderKeys(userId) {
      const result = await db
        .prepare("SELECT reminder_key FROM sent_reminders WHERE user_id = ?")
        .bind(userId)
        .all<D1ReminderRow>();
      return result.results.map((row) => row.reminder_key);
    },
    async markRemindersSent(userId, reminderKeys) {
      if (reminderKeys.length === 0) {
        return;
      }
      const sentAt = Reflect.construct(Date, []).toISOString();
      const statements = reminderKeys.map((key) =>
        db
          .prepare(
            `INSERT OR IGNORE INTO sent_reminders (user_id, reminder_key, sent_at)
             VALUES (?, ?, ?)`,
          )
          .bind(userId, key, sentAt),
      );
      await db.batch(statements);
    },
  };
}
