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
