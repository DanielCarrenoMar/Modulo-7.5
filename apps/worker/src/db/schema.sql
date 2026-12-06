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
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_users_feed_token ON users (feed_token);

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
