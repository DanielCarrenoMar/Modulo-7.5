-- Ensure index exists for users table after external services integration schema update
CREATE INDEX IF NOT EXISTS idx_users_feed_token ON users (feed_token);
