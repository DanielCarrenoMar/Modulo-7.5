import {
  sanitizeCustomScheduleBlocks,
  sanitizeScheduleCustomization,
  type AppUpdateRecord,
  type CustomCalendarEvent,
  type CustomScheduleBlock,
  type PushPreferences,
  type ScheduleBlock,
  type ScheduleCustomization,
  type ScheduleImportMeta,
  type WebPushSubscriptionPayload,
} from "@modulo7/shared";

export type PresenceGranularity = "15m" | "1d";

export interface ActiveTokenHashEntry {
  granularity: PresenceGranularity;
  bucketStart: number;
  tokenHash: string;
}

export interface ConcurrentMetricRecord {
  granularity: PresenceGranularity;
  bucketStart: number;
  uniqueTokens: number;
}

export interface StoredUserScheduleRecord {
  userId: string;
  meta: ScheduleImportMeta | null;
  blocks: ScheduleBlock[];
  customBlocks?: CustomScheduleBlock[];
  customization?: ScheduleCustomization;
  courseCredits?: Record<string, number>;
  updatedAt: string;
  deletedAt: string | null;
}

export interface StoredGradeState {
  userId: string;
  assignmentId: number;
  courseId: number;
  score: number | null;
  gradedAt: string | null;
  stateHash: string;
  updatedAt: string;
}

export interface StoredFileState {
  userId: string;
  fileId: number;
  courseId: number;
  displayName: string;
  size: number;
  fileUpdatedAt: string | null;
  stateHash: string;
  updatedAt: string;
}

export interface StoredAssignmentState {
  userId: string;
  assignmentId: number;
  courseId: number;
  name: string;
  dueAt: string | null;
  pointsPossible: number | null;
  assignmentUpdatedAt: string | null;
  stateHash: string;
  updatedAt: string;
}

export interface StoredRecentFileEntry {
  fileId: number;
  courseId: number;
  displayName: string;
  courseName?: string;
  openedAt: string;
}

export interface StoredCourseAbsenceEntry {
  count: number;
  updatedAt: string;
}

export interface StoredGlobalState {
  expandedModules?: Record<string, number[]>;
  recentFiles?: StoredRecentFileEntry[];
  courseAbsences?: Record<string, StoredCourseAbsenceEntry>;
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
  globalState?: StoredGlobalState;
  encryptedCanvasToken?: string | null;
  gradesSeededAt?: string | null;
  assignmentsSeededAt?: string | null;
  filesSeededAt?: string | null;
  updatedAt: string;
}

export interface WorkerStore {
  getUserById(userId: string): Promise<StoredUserRecord | null>;
  getUserByFeedToken(feedToken: string): Promise<StoredUserRecord | null>;
  listActiveUsers(): Promise<StoredUserRecord[]>;
  getRegisteredUserIds(userIds: readonly string[]): Promise<Set<string>>;
  upsertUser(record: StoredUserRecord): Promise<void>;
  deleteUser(userId: string): Promise<void>;
  getCalendarEvents(userId: string): Promise<CustomCalendarEvent[]>;
  upsertCalendarEvents(
    userId: string,
    events: readonly CustomCalendarEvent[],
    fallbackUpdatedAt: string,
  ): Promise<void>;
  softDeleteCalendarEvent(userId: string, eventId: string, deletedAt: string): Promise<void>;
  clearCalendarEventsData(userId: string): Promise<void>;
  getDeletedCanvasEventUids(userId: string): Promise<string[]>;
  addDeletedCanvasEventUids(
    userId: string,
    uids: readonly string[],
    deletedAt: string,
  ): Promise<void>;
  getGradeStates(userId: string): Promise<StoredGradeState[]>;
  upsertGradeStates(userId: string, states: readonly StoredGradeState[]): Promise<void>;
  clearGradeStates(userId: string): Promise<void>;
  getFileStates(userId: string): Promise<StoredFileState[]>;
  upsertFileStates(userId: string, states: readonly StoredFileState[]): Promise<void>;
  clearFileStates(userId: string): Promise<void>;
  getAssignmentStates(userId: string): Promise<StoredAssignmentState[]>;
  upsertAssignmentStates(userId: string, states: readonly StoredAssignmentState[]): Promise<void>;
  clearAssignmentStates(userId: string): Promise<void>;
  getSentReminderKeys(userId: string): Promise<string[]>;
  markRemindersSent(userId: string, reminderKeys: readonly string[]): Promise<void>;
  listAppUpdates(limit?: number): Promise<AppUpdateRecord[]>;
  getUserSchedule(userId: string): Promise<StoredUserScheduleRecord | null>;
  upsertUserSchedule(record: StoredUserScheduleRecord): Promise<void>;
  deleteUserSchedule(userId: string): Promise<void>;
  recordActiveTokenHashes(entries: readonly ActiveTokenHashEntry[]): Promise<void>;
  flushClosedPresenceBuckets(
    granularity: PresenceGranularity,
    currentBucketStart: number,
  ): Promise<void>;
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
  global_state_json: string;
  encrypted_canvas_token: string | null;
  grades_seeded_at: string | null;
  assignments_seeded_at: string | null;
  files_seeded_at: string | null;
  updated_at: string;
}

interface D1AssignmentStateRow {
  user_id: string;
  assignment_id: number;
  course_id: number;
  name: string;
  due_at: string | null;
  points_possible: number | null;
  assignment_updated_at: string | null;
  state_hash: string;
  updated_at: string;
}

interface D1FileStateRow {
  user_id: string;
  file_id: number;
  course_id: number;
  display_name: string;
  size: number;
  file_updated_at: string | null;
  state_hash: string;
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

interface D1CalendarEventRow {
  user_id: string;
  event_id: string;
  course_id: number | null;
  course_name: string | null;
  title: string;
  event_date: string;
  weight_percent: number | null;
  description: string | null;
  file_origin?: string | null;
  updated_at: string;
  deleted_at: string | null;
}

interface D1DeletedCanvasEventRow {
  event_uid: string;
}

interface D1UserScheduleRow {
  user_id: string;
  file_name: string;
  imported_at: string;
  total_blocks: number;
  unique_nrcs: number;
  page_count: number;
  blocks_json: string;
  custom_blocks_json?: string;
  customization_json?: string;
  course_credits_json?: string;
  updated_at: string;
  deleted_at: string | null;
}

function mapUserScheduleRow(row: D1UserScheduleRow): StoredUserScheduleRecord {
  const blocks = parseJsonField<ScheduleBlock[]>(row.blocks_json, []);
  const customBlocksRaw = parseJsonField<unknown>(row.custom_blocks_json, []);
  const customizationRaw = parseJsonField<unknown>(row.customization_json, {});
  const courseCredits = parseJsonField<Record<string, number>>(row.course_credits_json, {});
  const hasMeta = !row.deleted_at && row.file_name.trim().length > 0;
  return {
    userId: row.user_id,
    meta: hasMeta
      ? {
          fileName: row.file_name,
          importedAt: row.imported_at,
          totalBlocks: row.total_blocks,
          uniqueNrcs: row.unique_nrcs,
          pageCount: row.page_count,
        }
      : null,
    blocks: Array.isArray(blocks) ? blocks : [],
    customBlocks: sanitizeCustomScheduleBlocks(customBlocksRaw),
    customization: sanitizeScheduleCustomization(customizationRaw),
    courseCredits: courseCredits && typeof courseCredits === "object" ? courseCredits : {},
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at ?? null,
  };
}

function mapCalendarEventRow(row: D1CalendarEventRow): CustomCalendarEvent {
  return {
    id: row.event_id,
    ...(typeof row.course_id === "number" ? { courseId: row.course_id } : {}),
    ...(typeof row.course_name === "string" && row.course_name.length > 0
      ? { courseName: row.course_name }
      : {}),
    title: row.title,
    date: row.event_date,
    weightPercent: row.weight_percent ?? null,
    ...(typeof row.description === "string" && row.description.length > 0
      ? { description: row.description }
      : {}),
    fileOrigin:
      typeof row.file_origin === "string" && row.file_origin.trim().length > 0
        ? row.file_origin.trim()
        : null,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at ?? null,
  };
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
      assignmentNotificationsEnabled: false,
      fileNotificationsEnabled: false,
      remindersEnabled: false,
      reminderWindowsHours: [168, 72, 24],
      calendarFeedEnabled: false,
      messageNotificationsEnabled: false,
    }),
    feedToken: row.feed_token ?? null,
    courseColors: parseJsonField<Record<number, string>>(row.course_colors_json, {}),
    customEvents: parseJsonField<CustomCalendarEvent[]>(row.custom_events_json, []),
    deletedEventUids: parseJsonField<string[]>(row.deleted_event_uids_json, []),
    lastSeenAt: row.last_seen_at ?? null,
    lastSeenActivityAt: row.last_seen_activity_at ?? null,
    globalState: parseJsonField<StoredGlobalState>(row.global_state_json, {}),
    encryptedCanvasToken: row.encrypted_canvas_token ?? null,
    gradesSeededAt: row.grades_seeded_at ?? null,
    assignmentsSeededAt: row.assignments_seeded_at ?? null,
    filesSeededAt: row.files_seeded_at ?? null,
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
            last_seen_at, last_seen_activity_at, global_state_json,
            encrypted_canvas_token, grades_seeded_at, assignments_seeded_at, files_seeded_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(user_id) DO UPDATE SET
            subscription_json = excluded.subscription_json,
            preferences_json = excluded.preferences_json,
            feed_token = excluded.feed_token,
            course_colors_json = excluded.course_colors_json,
            custom_events_json = excluded.custom_events_json,
            deleted_event_uids_json = excluded.deleted_event_uids_json,
            last_seen_at = excluded.last_seen_at,
            last_seen_activity_at = excluded.last_seen_activity_at,
            global_state_json = excluded.global_state_json,
            encrypted_canvas_token = excluded.encrypted_canvas_token,
            grades_seeded_at = excluded.grades_seeded_at,
            assignments_seeded_at = excluded.assignments_seeded_at,
            files_seeded_at = excluded.files_seeded_at,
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
          JSON.stringify(record.globalState ?? {}),
          record.encryptedCanvasToken ?? null,
          record.gradesSeededAt ?? null,
          record.assignmentsSeededAt ?? null,
          record.filesSeededAt ?? null,
          record.updatedAt,
        )
        .run();
    },
    async deleteUser(userId) {
      await db.batch([
        db.prepare("DELETE FROM sent_reminders WHERE user_id = ?").bind(userId),
        db.prepare("DELETE FROM grade_states WHERE user_id = ?").bind(userId),
        db.prepare("DELETE FROM assignment_states WHERE user_id = ?").bind(userId),
        db.prepare("DELETE FROM file_states WHERE user_id = ?").bind(userId),
        db.prepare("DELETE FROM calendar_events WHERE user_id = ?").bind(userId),
        db.prepare("DELETE FROM calendar_deleted_canvas_events WHERE user_id = ?").bind(userId),
        db.prepare("DELETE FROM user_schedules WHERE user_id = ?").bind(userId),
        db.prepare("DELETE FROM users WHERE user_id = ?").bind(userId),
      ]);
    },
    async getCalendarEvents(userId) {
      const result = await db
        .prepare(
          "SELECT * FROM calendar_events WHERE user_id = ? ORDER BY event_date ASC, event_id ASC",
        )
        .bind(userId)
        .all<D1CalendarEventRow>();
      return result.results.map(mapCalendarEventRow);
    },
    async upsertCalendarEvents(userId, events, fallbackUpdatedAt) {
      if (events.length === 0) {
        return;
      }
      const statements = events.map((event) =>
        db
          .prepare(
            `INSERT INTO calendar_events (
              user_id, event_id, course_id, course_name, title, event_date,
              weight_percent, description, file_origin, updated_at, deleted_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(user_id, event_id) DO UPDATE SET
              course_id = excluded.course_id,
              course_name = excluded.course_name,
              title = excluded.title,
              event_date = excluded.event_date,
              weight_percent = excluded.weight_percent,
              description = excluded.description,
              file_origin = excluded.file_origin,
              updated_at = excluded.updated_at,
              deleted_at = excluded.deleted_at`,
          )
          .bind(
            userId,
            event.id,
            typeof event.courseId === "number" ? event.courseId : null,
            event.courseName ?? null,
            event.title,
            event.date,
            event.weightPercent ?? null,
            event.description ?? null,
            typeof event.fileOrigin === "string" && event.fileOrigin.trim().length > 0
              ? event.fileOrigin.trim()
              : null,
            event.updatedAt ?? fallbackUpdatedAt,
            event.deletedAt ?? null,
          ),
      );
      await db.batch(statements);
    },
    async softDeleteCalendarEvent(userId, eventId, deletedAt) {
      await db
        .prepare(
          `UPDATE calendar_events
           SET deleted_at = ?, updated_at = ?
           WHERE user_id = ? AND event_id = ?`,
        )
        .bind(deletedAt, deletedAt, userId, eventId)
        .run();
    },
    async clearCalendarEventsData(userId) {
      await db.batch([
        db.prepare("DELETE FROM calendar_events WHERE user_id = ?").bind(userId),
        db.prepare("DELETE FROM calendar_deleted_canvas_events WHERE user_id = ?").bind(userId),
      ]);
    },
    async getDeletedCanvasEventUids(userId) {
      const result = await db
        .prepare("SELECT event_uid FROM calendar_deleted_canvas_events WHERE user_id = ?")
        .bind(userId)
        .all<D1DeletedCanvasEventRow>();
      return result.results.map((row) => row.event_uid);
    },
    async addDeletedCanvasEventUids(userId, uids, deletedAt) {
      if (uids.length === 0) {
        return;
      }
      const statements = uids.map((uid) =>
        db
          .prepare(
            `INSERT OR IGNORE INTO calendar_deleted_canvas_events (user_id, event_uid, deleted_at)
             VALUES (?, ?, ?)`,
          )
          .bind(userId, uid, deletedAt),
      );
      await db.batch(statements);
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
    async clearGradeStates(userId) {
      await db.prepare("DELETE FROM grade_states WHERE user_id = ?").bind(userId).run();
    },
    async getFileStates(userId) {
      const result = await db
        .prepare("SELECT * FROM file_states WHERE user_id = ?")
        .bind(userId)
        .all<D1FileStateRow>();
      return result.results.map((row) => ({
        userId: row.user_id,
        fileId: row.file_id,
        courseId: row.course_id,
        displayName: row.display_name,
        size: row.size,
        fileUpdatedAt: row.file_updated_at,
        stateHash: row.state_hash,
        updatedAt: row.updated_at,
      }));
    },
    async upsertFileStates(userId, states) {
      if (states.length === 0) {
        return;
      }
      const statements = states.map((state) =>
        db
          .prepare(
            `INSERT INTO file_states (
              user_id, file_id, course_id, display_name, size, file_updated_at, state_hash, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(user_id, file_id) DO UPDATE SET
              course_id = excluded.course_id,
              display_name = excluded.display_name,
              size = excluded.size,
              file_updated_at = excluded.file_updated_at,
              state_hash = excluded.state_hash,
              updated_at = excluded.updated_at`,
          )
          .bind(
            userId,
            state.fileId,
            state.courseId,
            state.displayName,
            state.size,
            state.fileUpdatedAt,
            state.stateHash,
            state.updatedAt,
          ),
      );
      await db.batch(statements);
    },
    async clearFileStates(userId) {
      await db.prepare("DELETE FROM file_states WHERE user_id = ?").bind(userId).run();
    },
    async getAssignmentStates(userId) {
      const result = await db
        .prepare("SELECT * FROM assignment_states WHERE user_id = ?")
        .bind(userId)
        .all<D1AssignmentStateRow>();
      return result.results.map((row) => ({
        userId: row.user_id,
        assignmentId: row.assignment_id,
        courseId: row.course_id,
        name: row.name,
        dueAt: row.due_at,
        pointsPossible: row.points_possible,
        assignmentUpdatedAt: row.assignment_updated_at,
        stateHash: row.state_hash,
        updatedAt: row.updated_at,
      }));
    },
    async upsertAssignmentStates(userId, states) {
      if (states.length === 0) {
        return;
      }
      const statements = states.map((state) =>
        db
          .prepare(
            `INSERT INTO assignment_states (
              user_id, assignment_id, course_id, name, due_at, points_possible, assignment_updated_at, state_hash, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(user_id, assignment_id) DO UPDATE SET
              course_id = excluded.course_id,
              name = excluded.name,
              due_at = excluded.due_at,
              points_possible = excluded.points_possible,
              assignment_updated_at = excluded.assignment_updated_at,
              state_hash = excluded.state_hash,
              updated_at = excluded.updated_at`,
          )
          .bind(
            userId,
            state.assignmentId,
            state.courseId,
            state.name,
            state.dueAt,
            state.pointsPossible,
            state.assignmentUpdatedAt,
            state.stateHash,
            state.updatedAt,
          ),
      );
      await db.batch(statements);
    },
    async clearAssignmentStates(userId) {
      await db.prepare("DELETE FROM assignment_states WHERE user_id = ?").bind(userId).run();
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
    async getUserSchedule(userId) {
      const row = await db
        .prepare("SELECT * FROM user_schedules WHERE user_id = ? LIMIT 1")
        .bind(userId)
        .first<D1UserScheduleRow>();
      return row ? mapUserScheduleRow(row) : null;
    },
    async upsertUserSchedule(record) {
      await db
        .prepare(
          `INSERT INTO user_schedules (
            user_id, file_name, imported_at, total_blocks, unique_nrcs, page_count,
            blocks_json, custom_blocks_json, customization_json, course_credits_json, updated_at, deleted_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(user_id) DO UPDATE SET
            file_name = excluded.file_name,
            imported_at = excluded.imported_at,
            total_blocks = excluded.total_blocks,
            unique_nrcs = excluded.unique_nrcs,
            page_count = excluded.page_count,
            blocks_json = excluded.blocks_json,
            custom_blocks_json = excluded.custom_blocks_json,
            customization_json = excluded.customization_json,
            course_credits_json = excluded.course_credits_json,
            updated_at = excluded.updated_at,
            deleted_at = excluded.deleted_at`,
        )
        .bind(
          record.userId,
          record.meta?.fileName ?? "",
          record.meta?.importedAt ?? "",
          record.meta?.totalBlocks ?? record.blocks.length,
          record.meta?.uniqueNrcs ?? 0,
          record.meta?.pageCount ?? 0,
          JSON.stringify(record.blocks),
          JSON.stringify(record.customBlocks ?? []),
          JSON.stringify(record.customization ?? {}),
          JSON.stringify(record.courseCredits ?? {}),
          record.updatedAt,
          record.deletedAt ?? null,
        )
        .run();
    },
    async deleteUserSchedule(userId) {
      await db.prepare("DELETE FROM user_schedules WHERE user_id = ?").bind(userId).run();
    },
    async recordActiveTokenHashes(entries) {
      if (entries.length === 0) {
        return;
      }
      const statements = entries.map((entry) =>
        db
          .prepare(
            `INSERT OR IGNORE INTO active_token_hashes (granularity, bucket_start, token_hash)
             VALUES (?, ?, ?)`,
          )
          .bind(entry.granularity, entry.bucketStart, entry.tokenHash),
      );
      await db.batch(statements);
    },
    async flushClosedPresenceBuckets(granularity, currentBucketStart) {
      await db.batch([
        db
          .prepare(
            `INSERT INTO concurrent_metrics (granularity, bucket_start, unique_tokens)
             SELECT granularity, bucket_start, COUNT(*)
             FROM active_token_hashes
             WHERE granularity = ? AND bucket_start < ?
             GROUP BY granularity, bucket_start
             ON CONFLICT(granularity, bucket_start) DO UPDATE SET
               unique_tokens = MAX(concurrent_metrics.unique_tokens, excluded.unique_tokens)`,
          )
          .bind(granularity, currentBucketStart),
        db
          .prepare(
            `DELETE FROM active_token_hashes
             WHERE granularity = ? AND bucket_start < ?`,
          )
          .bind(granularity, currentBucketStart),
      ]);
    },
  };
}
