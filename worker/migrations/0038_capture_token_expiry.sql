-- FEAT-084: optional expiry on capture tokens. NULL means "never expires", so
-- every token minted before this migration keeps working exactly as it did.
-- Stored in SQLite datetime() form (UTC, 'YYYY-MM-DD HH:MM:SS') like the
-- table's other timestamps, so it compares directly with datetime('now').
-- Mirrored byte-identically in the other backend's migration.
ALTER TABLE capture_tokens ADD COLUMN expires_at TEXT;
