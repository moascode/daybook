-- FEAT-076 sessions v2 (design 3.3, 3.4). `sid` now holds SHA-256(session id),
-- never the id itself, so a database read is not a session hijack. Real
-- columns replace the JSON `sess` blob. Times are epoch milliseconds.
-- The legacy `sess` and `expire` columns stay (additive-only) and are written
-- as '{}' and the absolute expiry; nothing reads them.
-- Existing rows hold RAW ids, so they are deleted: both users sign in once.
-- Mirrored byte-identically in the other backend's sessions_v2 migration.
DELETE FROM sessions;
ALTER TABLE sessions ADD COLUMN user_id TEXT;
ALTER TABLE sessions ADD COLUMN created_at INTEGER;
ALTER TABLE sessions ADD COLUMN last_seen_at INTEGER;
ALTER TABLE sessions ADD COLUMN idle_expires_at INTEGER;
ALTER TABLE sessions ADD COLUMN absolute_expires_at INTEGER;
ALTER TABLE sessions ADD COLUMN auth_method TEXT;
ALTER TABLE sessions ADD COLUMN credential_id TEXT;
ALTER TABLE sessions ADD COLUMN step_up_at INTEGER;
ALTER TABLE sessions ADD COLUMN device TEXT;
ALTER TABLE sessions ADD COLUMN country TEXT;
CREATE INDEX idx_sessions_user ON sessions(user_id);
