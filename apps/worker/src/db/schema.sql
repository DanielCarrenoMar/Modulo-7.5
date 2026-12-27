CREATE TABLE IF NOT EXISTS users (
  user_id TEXT PRIMARY KEY,
  subscription_json TEXT,
  preferences_json TEXT NOT NULL,
  feed_token TEXT UNIQUE,
  course_colors_json TEXT NOT NULL DEFAULT '{}',
  custom_events_json TEXT NOT NULL DEFAULT '[]',
  deleted_event_uids_json TEXT NOT NULL DEFAULT '[]',
  last_seen_at TEXT,
  last_seen_activity_at TEXT,
  global_state_json TEXT NOT NULL DEFAULT '{}',
  encrypted_canvas_token TEXT,
  grades_seeded_at TEXT,
  assignments_seeded_at TEXT,
  files_seeded_at TEXT,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_users_feed_token ON users (feed_token);

CREATE TABLE IF NOT EXISTS calendar_events (
  user_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  course_id INTEGER,
  course_name TEXT,
  title TEXT NOT NULL,
  event_date TEXT NOT NULL,
  weight_percent REAL,
  description TEXT,
  file_origin TEXT,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  PRIMARY KEY (user_id, event_id),
  FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_calendar_events_user_active_date
  ON calendar_events (user_id, event_date)
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS calendar_deleted_canvas_events (
  user_id TEXT NOT NULL,
  event_uid TEXT NOT NULL,
  deleted_at TEXT NOT NULL,
  PRIMARY KEY (user_id, event_uid),
  FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS grade_states (
  user_id TEXT NOT NULL,
  assignment_id INTEGER NOT NULL,
  course_id INTEGER NOT NULL,
  score REAL,
  graded_at TEXT,
  state_hash TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, assignment_id)
);

CREATE TABLE IF NOT EXISTS sent_reminders (
  user_id TEXT NOT NULL,
  reminder_key TEXT NOT NULL,
  sent_at TEXT NOT NULL,
  PRIMARY KEY (user_id, reminder_key)
);

CREATE TABLE IF NOT EXISTS app_updates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  content_markdown TEXT NOT NULL,
  published_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_app_updates_published_at
  ON app_updates (published_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS file_states (
  user_id TEXT NOT NULL,
  file_id INTEGER NOT NULL,
  course_id INTEGER NOT NULL,
  display_name TEXT NOT NULL,
  size INTEGER NOT NULL,
  file_updated_at TEXT,
  state_hash TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, file_id)
);

CREATE INDEX IF NOT EXISTS idx_file_states_user_course
  ON file_states (user_id, course_id);

CREATE TABLE IF NOT EXISTS assignment_states (
  user_id TEXT NOT NULL,
  assignment_id INTEGER NOT NULL,
  course_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  due_at TEXT,
  points_possible REAL,
  assignment_updated_at TEXT,
  state_hash TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, assignment_id)
);

CREATE INDEX IF NOT EXISTS idx_assignment_states_user_course
  ON assignment_states (user_id, course_id);

CREATE TABLE IF NOT EXISTS user_schedules (
  user_id TEXT PRIMARY KEY,
  file_name TEXT NOT NULL DEFAULT '',
  imported_at TEXT NOT NULL DEFAULT '',
  total_blocks INTEGER NOT NULL DEFAULT 0,
  unique_nrcs INTEGER NOT NULL DEFAULT 0,
  page_count INTEGER NOT NULL DEFAULT 0,
  blocks_json TEXT NOT NULL DEFAULT '[]',
  custom_blocks_json TEXT NOT NULL DEFAULT '[]',
  customization_json TEXT NOT NULL DEFAULT '{}',
  course_credits_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS active_token_hashes (
  granularity TEXT NOT NULL,
  bucket_start INTEGER NOT NULL,
  token_hash TEXT NOT NULL,
  PRIMARY KEY (granularity, bucket_start, token_hash)
);

CREATE TABLE IF NOT EXISTS concurrent_metrics (
  granularity TEXT NOT NULL,
  bucket_start INTEGER NOT NULL,
  unique_tokens INTEGER NOT NULL,
  PRIMARY KEY (granularity, bucket_start)
);
