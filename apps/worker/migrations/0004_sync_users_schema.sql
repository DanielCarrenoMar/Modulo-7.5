ALTER TABLE users RENAME COLUMN ai_evaluations_json TO custom_events_json;
ALTER TABLE users ADD COLUMN last_seen_at TEXT;
ALTER TABLE users ADD COLUMN last_seen_activity_at TEXT;
ALTER TABLE users DROP COLUMN encrypted_pat;
