CREATE TABLE IF NOT EXISTS user_schedules (
  user_id TEXT PRIMARY KEY,
  file_name TEXT NOT NULL DEFAULT '',
  imported_at TEXT NOT NULL DEFAULT '',
  total_blocks INTEGER NOT NULL DEFAULT 0,
  unique_nrcs INTEGER NOT NULL DEFAULT 0,
  page_count INTEGER NOT NULL DEFAULT 0,
  blocks_json TEXT NOT NULL DEFAULT '[]',
  course_credits_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
);
