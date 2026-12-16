ALTER TABLE users ADD COLUMN encrypted_canvas_token TEXT;
ALTER TABLE users ADD COLUMN grades_seeded_at TEXT;
ALTER TABLE users ADD COLUMN files_seeded_at TEXT;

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
