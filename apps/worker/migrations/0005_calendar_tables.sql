CREATE TABLE IF NOT EXISTS calendar_events (
  user_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  course_id INTEGER,
  course_name TEXT,
  title TEXT NOT NULL,
  event_date TEXT NOT NULL,
  weight_percent REAL,
  description TEXT,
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

-- Backfill custom events from users.custom_events_json using users.updated_at as fallback.
INSERT OR IGNORE INTO calendar_events (
  user_id,
  event_id,
  course_id,
  course_name,
  title,
  event_date,
  weight_percent,
  description,
  updated_at,
  deleted_at
)
SELECT
  u.user_id,
  json_extract(e.value, '$.id'),
  json_extract(e.value, '$.courseId'),
  json_extract(e.value, '$.courseName'),
  COALESCE(json_extract(e.value, '$.title'), ''),
  COALESCE(json_extract(e.value, '$.date'), ''),
  json_extract(e.value, '$.weightPercent'),
  json_extract(e.value, '$.description'),
  COALESCE(json_extract(e.value, '$.updatedAt'), u.updated_at),
  json_extract(e.value, '$.deletedAt')
FROM users u,
  json_each(
    CASE
      WHEN json_valid(u.custom_events_json) AND json_type(u.custom_events_json) = 'array'
        THEN u.custom_events_json
      ELSE '[]'
    END
  ) e
WHERE typeof(json_extract(e.value, '$.id')) = 'text'
  AND length(trim(json_extract(e.value, '$.id'))) > 0;

-- Backfill deleted Canvas event UIDs from users.deleted_event_uids_json.
INSERT OR IGNORE INTO calendar_deleted_canvas_events (
  user_id,
  event_uid,
  deleted_at
)
SELECT
  u.user_id,
  d.value,
  u.updated_at
FROM users u,
  json_each(
    CASE
      WHEN json_valid(u.deleted_event_uids_json) AND json_type(u.deleted_event_uids_json) = 'array'
        THEN u.deleted_event_uids_json
      ELSE '[]'
    END
  ) d
WHERE typeof(d.value) = 'text'
  AND length(trim(d.value)) > 0
  AND d.value NOT LIKE 'custom-%';
