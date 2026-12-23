ALTER TABLE user_schedules ADD COLUMN custom_blocks_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE user_schedules ADD COLUMN customization_json TEXT NOT NULL DEFAULT '{}';
