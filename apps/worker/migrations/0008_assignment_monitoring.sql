ALTER TABLE users ADD COLUMN assignments_seeded_at TEXT;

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
