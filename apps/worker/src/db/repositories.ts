import type {
  AppUpdateRecord,
  CustomCalendarEvent,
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
  subscription: WebPushSubscriptionPayload | null;
  preferences: PushPreferences;
  feedToken: string | null;
  courseColors: Record<number, string>;
  customEvents: CustomCalendarEvent[];
  deletedEventUids: string[];
  lastSeenAt: string | null;
  lastSeenActivityAt: string | null;
  updatedAt: string;
}

export interface WorkerStore {
  getUserById(userId: string): Promise<StoredUserRecord | null>;
  getUserByFeedToken(feedToken: string): Promise<StoredUserRecord | null>;
  listActiveUsers(): Promise<StoredUserRecord[]>;
  getRegisteredUserIds(userIds: readonly string[]): Promise<Set<string>>;
  upsertUser(record: StoredUserRecord): Promise<void>;
  deleteUser(userId: string): Promise<void>;
  getGradeStates(userId: string): Promise<StoredGradeState[]>;
  upsertGradeStates(userId: string, states: readonly StoredGradeState[]): Promise<void>;
  getSentReminderKeys(userId: string): Promise<string[]>;
  markRemindersSent(userId: string, reminderKeys: readonly string[]): Promise<void>;
  listAppUpdates(limit?: number): Promise<AppUpdateRecord[]>;
}

interface D1UserRow {
  user_id: string;
  subscription_json: string | null;
  preferences_json: string;
  feed_token: string | null;
  course_colors_json: string;
  custom_events_json: string;
  deleted_event_uids_json: string;
  last_seen_at: string | null;
  last_seen_activity_at: string | null;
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

interface D1AppUpdateRow {
  id: number;
  title: string;
  content_markdown: string;
  published_at: string;
  created_at: string;
}

function parseJsonField<T>(raw: string | null | undefined, fallback: T): T {
  if (typeof raw !== "string" || raw.trim().length === 0) {
    return fallback;
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function mapUserRow(row: D1UserRow): StoredUserRecord {
  return {
    userId: row.user_id,
    subscription: parseJsonField<WebPushSubscriptionPayload | null>(row.subscription_json, null),
    preferences: parseJsonField<PushPreferences>(row.preferences_json, {
      gradeNotificationsEnabled: false,
      remindersEnabled: false,
      reminderWindowsHours: [24, 6, 2],
      calendarFeedEnabled: false,
      messageNotificationsEnabled: false,
    }),
    feedToken: row.feed_token ?? null,
    courseColors: parseJsonField<Record<number, string>>(row.course_colors_json, {}),
    customEvents: parseJsonField<CustomCalendarEvent[]>(row.custom_events_json, []),
    deletedEventUids: parseJsonField<string[]>(row.deleted_event_uids_json, []),
    lastSeenAt: row.last_seen_at ?? null,
    lastSeenActivityAt: row.last_seen_activity_at ?? null,
    updatedAt: row.updated_at,
  };
}

export function createD1WorkerStore(db: D1Database): WorkerStore {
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
    async getRegisteredUserIds(userIds) {
      const uniqueIds = Array.from(
        new Set(userIds.map((id) => id.trim()).filter((id) => id.length > 0)),
      );
      if (uniqueIds.length === 0) {
        return new Set();
      }
      // Cloudflare D1 limits bound parameters per query (100 max), so query in chunks.
      const D1_MAX_PARAMS = 100;
      const registered = new Set<string>();
      for (let index = 0; index < uniqueIds.length; index += D1_MAX_PARAMS) {
        const chunk = uniqueIds.slice(index, index + D1_MAX_PARAMS);
        const placeholders = chunk.map(() => "?").join(", ");
        const result = await db
          .prepare(`SELECT user_id FROM users WHERE user_id IN (${placeholders})`)
          .bind(...chunk)
          .all<{ user_id: string }>();
        for (const row of result.results) {
          registered.add(row.user_id);
        }
      }
      return registered;
    },
    async upsertUser(record) {
      await db
        .prepare(
          `INSERT INTO users (
            user_id, subscription_json, preferences_json,
            feed_token, course_colors_json, custom_events_json, deleted_event_uids_json,
            last_seen_at, last_seen_activity_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(user_id) DO UPDATE SET
            subscription_json = excluded.subscription_json,
            preferences_json = excluded.preferences_json,
            feed_token = excluded.feed_token,
            course_colors_json = excluded.course_colors_json,
            custom_events_json = excluded.custom_events_json,
            deleted_event_uids_json = excluded.deleted_event_uids_json,
            last_seen_at = excluded.last_seen_at,
            last_seen_activity_at = excluded.last_seen_activity_at,
            updated_at = excluded.updated_at`,
        )
        .bind(
          record.userId,
          record.subscription ? JSON.stringify(record.subscription) : null,
          JSON.stringify(record.preferences),
          record.feedToken,
          JSON.stringify(record.courseColors),
          JSON.stringify(record.customEvents),
          JSON.stringify(record.deletedEventUids),
          record.lastSeenAt,
          record.lastSeenActivityAt,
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
    async listAppUpdates(limit = 20) {
      const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
      const result = await db
        .prepare(
          `SELECT id, title, content_markdown, published_at, created_at
           FROM app_updates
           ORDER BY published_at DESC, id DESC
           LIMIT ?`,
        )
        .bind(safeLimit)
        .all<D1AppUpdateRow>();
      return result.results.map((row) => ({
        id: row.id,
        title: row.title,
        contentMarkdown: row.content_markdown,
        publishedAt: row.published_at,
        createdAt: row.created_at,
      }));
    },
  };
}
