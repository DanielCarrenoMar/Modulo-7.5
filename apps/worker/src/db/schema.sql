CREATE TABLE IF NOT EXISTS users (
  user_id TEXT PRIMARY KEY,
  encrypted_pat TEXT NOT NULL,
  subscription_json TEXT,
  preferences_json TEXT NOT NULL,
  feed_token TEXT UNIQUE,
  course_colors_json TEXT NOT NULL DEFAULT '{}',
  ai_evaluations_json TEXT NOT NULL DEFAULT '[]',
  deleted_event_uids_json TEXT NOT NULL DEFAULT '[]',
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
