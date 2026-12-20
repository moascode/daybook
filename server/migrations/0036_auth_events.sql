-- FEAT-077 auth_events audit log (design 3.8). One row per security-relevant
-- event: who, what, from which coarse device and country. Deliberately NO ip,
-- no user-agent, no session id and no token: a database read must not leak
-- credentials or a location trail. created_at is epoch milliseconds; a cron
-- purges rows older than 12 months.
-- Mirrored byte-identically in the other backend's auth_events migration.
CREATE TABLE auth_events (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type       TEXT NOT NULL,
  device     TEXT,
  country    TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_auth_events_user ON auth_events(user_id, created_at);
CREATE INDEX idx_auth_events_created ON auth_events(created_at);
