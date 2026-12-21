-- FEAT-082 recovery codes (design 3.2, 4). Ten single-use codes per user, each
-- about 100 bits of entropy, so a bare SHA-256 is enough (no KDF): `code_hash`
-- is SHA-256 of the normalised code, UNIQUE, and the code itself is shown once
-- at generation and never stored. A code is spent by an atomic
-- UPDATE ... WHERE used_at IS NULL, so two concurrent redemptions cannot both
-- win. Regenerating deletes every row of the user and inserts ten new ones.
-- Times are epoch milliseconds.
-- `recovery_attempts` is the global daily cap on redemption attempts (one row
-- per Malaysian calendar day, 'YYYY-MM-DD'), so a spray across many IPs still
-- hits a ceiling that alerts both users.
-- Mirrored byte-identically in the other backend's recovery_codes migration.
CREATE TABLE recovery_codes (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash  TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  used_at    INTEGER
);
CREATE INDEX idx_recovery_codes_user ON recovery_codes(user_id);
CREATE TABLE recovery_attempts (
  day   TEXT PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 0
);
